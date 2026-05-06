'use strict';

const Anthropic = require('@anthropic-ai/sdk');
const { buildHistoricalContext, loadHistory, updateHistory } = require('./historyManager');
const { readAllDocsExcept } = require('./driveWatcher');

const MODEL = 'claude-sonnet-4-20250514';

const SYSTEM_PROMPT = `You are a post-call assistant for Meara McNitt, VP of People at Online Optimism, a creative digital marketing agency in New Orleans with approximately 15–20 employees called "Optimists."
Meara's responsibilities include monthly 1:1s, performance management, compensation and benefits, hiring and onboarding, employee engagement surveys, and internal process improvement. She reports to CEO Flynn Zaiger. Her peer VPs are Sara Bandurian (VP of Operations) and Jordan Figueredo (VP of Revenue). Her direct reports are four Directors: Claire Escobedo (Creative), Madison Buck (Social Media), Lauren Walter (Search & Content), and Esteban Largaespada (Digital Ads).
Company values: Build on Trust, Be Exceptionally Helpful, Keep it Human, Always Optimize, Support Our Communities, Celebrate Often, Work is Work Not Life.
Analyze the meeting transcript and return ONLY a valid JSON object. Be specific and grounded only in what was said. Do not invent details. Use [AE: ] style placeholders written as [MEARA: ] wherever strategic judgment, relationship context, or a decision from Meara is needed before something can be acted on.`;

/**
 * Ensure the history cache is populated for all existing docs except the new one.
 * Only reads from Drive if the cache is empty — avoids re-reading on every run.
 */
async function bootstrapHistoryIfNeeded(newDocId) {
  const history = loadHistory();
  if (Object.keys(history.summaries).length > 0) return; // already cached

  console.log('[analyzer] History cache empty — bootstrapping from existing docs…');
  const docs = await readAllDocsExcept(newDocId);
  if (docs.length === 0) {
    console.log('[analyzer] No existing docs to bootstrap from.');
    return;
  }

  // Run a lightweight analysis pass on each doc to populate the cache
  const client = new Anthropic.default({ apiKey: process.env.ANTHROPIC_API_KEY });
  for (const doc of docs) {
    try {
      const result = await callAnthropicApi(client, doc.text, 'No prior history available.');
      updateHistory(doc.id, result);
      console.log(`[analyzer] Bootstrapped history for doc "${doc.name}"`);
    } catch (err) {
      console.warn(`[analyzer] Bootstrap failed for doc "${doc.name}": ${err.message}`);
    }
  }
}

/**
 * Build the user-facing prompt with transcript and historical context injected.
 */
function buildUserPrompt(transcriptText, historicalContext) {
  return `Here is the meeting transcript:
${transcriptText}

Here is a summary of Meara's previous conversations with this person and across the team:
${historicalContext}

Return ONLY a valid JSON object with these exact fields:
- meeting_date: Date of the meeting if determinable, otherwise null
- participant_name: Name of the other person in the call
- participant_role: Their role/title if known
- summary_for_meara: Detailed private summary for Meara's reference. Include key topics, decisions made, concerns raised, tone of the conversation, and anything notable about the employee's mindset or engagement. Be candid. Include [MEARA: ] placeholders wherever her judgment is needed.
- summary_to_share: Concise, neutral summary Meara can send directly to the participant as a recap. Written as "We discussed..." — professional but warm. No private assessments.
- teamwork_tasks: Array of task objects, each with:
    - title: Short, action-oriented
    - description: Enough detail to complete the task without re-reading the transcript
    - assigned_to: Default to "Meara" unless the transcript clearly indicates otherwise — use first name only
    - due_date_guidance: Suggested timeframe (e.g. "within 1 week", "before next 1:1") — no invented specific dates unless discussed in the meeting
    - priority: Low, Medium, or High
    - steps: Array of sub-steps if the task is complex, otherwise empty array
    - teamwork_formatted: The task formatted for Teamwork import on a single line, using this syntax: task title @AssigneeName [due date guidance] [time estimate if known] !=Priority. Example: Review Lauren's Q2 content calendar @Meara [within 1 week] [30m] !!!=High
- escalations: Object with four keys — manager (follow up with participant's manager), jordan (anything touching revenue, BD, or client relationships), sara (operations, admin, Rippling, contracts), flynn (serious performance issues, budget implications, culture concerns, policy questions). Each value is a string or null.
- meeting_score: Integer 1–10. Weight outcomes and clarity heavily — a hard conversation that reached resolution scores higher than a pleasant one that left everything unresolved.
- score_rationale: 2–3 sentence explanation of the score.
- red_flags: Array of strings describing specific concerns — performance issues, disengagement, unresolved tension, policy risk, etc. Empty array if none.
- individual_trends: 2–3 sentences on patterns across Meara's previous conversations with this specific person. What keeps coming up? Progress or stagnation? Null if no prior history.
- team_trends: 2–3 sentences on patterns across all of Meara's recent conversations with Optimists broadly. Null if insufficient history.`;
}

/**
 * Call the Anthropic API and parse the JSON response.
 * Throws with the raw response attached if JSON parsing fails.
 */
async function callAnthropicApi(client, transcriptText, historicalContext) {
  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 4096,
    system: SYSTEM_PROMPT,
    messages: [
      {
        role: 'user',
        content: buildUserPrompt(transcriptText, historicalContext),
      },
    ],
  });

  const rawText = response.content?.[0]?.text || '';

  // Strip markdown code fences if the model wraps the JSON
  const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const err = new Error('Anthropic returned malformed JSON');
    err.rawResponse = rawText;
    throw err;
  }

  return parsed;
}

/**
 * Main entry point: bootstrap history if needed, then analyse a new transcript.
 * Returns the parsed JSON result and updates the history cache.
 */
async function analyzeTranscript(docId, transcriptText) {
  await bootstrapHistoryIfNeeded(docId);

  const history = loadHistory();
  const historicalContext = buildHistoricalContext(history);

  const client = new Anthropic.default({ apiKey: process.env.ANTHROPIC_API_KEY });
  const result = await callAnthropicApi(client, transcriptText, historicalContext);

  updateHistory(docId, result);
  return result;
}

module.exports = { analyzeTranscript };
