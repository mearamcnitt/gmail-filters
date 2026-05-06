'use strict';

const { WebClient } = require('@slack/web-api');

const SCORE_EMOJI = (score) => {
  if (score >= 8) return '🟢';
  if (score >= 5) return '🟡';
  return '🔴';
};

const PRIORITY_LABEL = { High: '🔴 High', Medium: '🟡 Medium', Low: '⚪ Low' };

/**
 * Send an error DM to Meara when analysis fails.
 */
async function sendErrorDm(docName, errorMessage) {
  const client = new WebClient(process.env.SLACK_BOT_TOKEN);
  const channel = await openDm(client);

  await client.chat.postMessage({
    channel,
    text: `⚠️ Transcript analysis failed for *${docName}*. Please review manually.\n\nError: ${errorMessage}`,
    blocks: [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `⚠️ *Transcript analysis failed*\n\nDoc: *${docName}*\nError: \`${errorMessage}\`\n\nPlease review this transcript manually.`,
        },
      },
    ],
  });
}

/**
 * Send the full structured post-call summary DM to Meara.
 */
async function sendSummaryDm(analysis) {
  const client = new WebClient(process.env.SLACK_BOT_TOKEN);
  const channel = await openDm(client);

  const blocks = buildBlocks(analysis);

  // Slack caps blocks at 50 per message; split if needed
  const chunks = chunkBlocks(blocks, 50);
  for (let i = 0; i < chunks.length; i++) {
    const fallbackText = i === 0
      ? `Post-Call Summary — ${analysis.participant_name || 'Unknown'} · ${analysis.meeting_date || 'date unknown'}`
      : `(continued)`;
    await client.chat.postMessage({
      channel,
      text: fallbackText,
      blocks: chunks[i],
    });
  }
}

// ---------------------------------------------------------------------------
// Block Kit builder
// ---------------------------------------------------------------------------

function buildBlocks(a) {
  const blocks = [];

  // ── Header ────────────────────────────────────────────────────────────────
  blocks.push({
    type: 'header',
    text: {
      type: 'plain_text',
      text: `📋 Post-Call Summary — ${a.participant_name || 'Unknown'} · ${a.meeting_date || 'date unknown'}`,
      emoji: true,
    },
  });

  // ── Meeting Score ─────────────────────────────────────────────────────────
  const scoreEmoji = SCORE_EMOJI(a.meeting_score);
  blocks.push(
    divider(),
    section(`*Meeting Score:* ${scoreEmoji} *${a.meeting_score}/10*\n${a.score_rationale || ''}`)
  );

  // ── Red Flags (callout — only if present) ─────────────────────────────────
  if (a.red_flags && a.red_flags.length > 0) {
    blocks.push(
      divider(),
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `🚩 *Red Flags*\n${a.red_flags.map((f) => `• ${f}`).join('\n')}`,
        },
      }
    );
  }

  // ── Summary for Meara (private) ───────────────────────────────────────────
  blocks.push(
    divider(),
    section('*🔒 Summary for Meara (private)*'),
    section(a.summary_for_meara || '_No summary available._')
  );

  // ── Summary to Share ──────────────────────────────────────────────────────
  blocks.push(
    divider(),
    section('*📤 Summary to Share _(copy-ready)_*'),
    section(`\`\`\`${a.summary_to_share || ''}\`\`\``)
  );

  // ── Teamwork Tasks ────────────────────────────────────────────────────────
  if (a.teamwork_tasks && a.teamwork_tasks.length > 0) {
    blocks.push(divider(), section('*✅ Teamwork Tasks*'));

    for (const task of a.teamwork_tasks) {
      const priority = PRIORITY_LABEL[task.priority] || task.priority || '—';
      let taskText = `*${task.title}*\n${task.description || ''}`;
      taskText += `\n• Assigned to: ${task.assigned_to || 'Meara'}  |  Due: ${task.due_date_guidance || '—'}  |  Priority: ${priority}`;

      if (task.steps && task.steps.length > 0) {
        taskText += `\n*Steps:*\n${task.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`;
      }

      if (task.teamwork_formatted) {
        taskText += `\n*Import line:* \`${task.teamwork_formatted}\``;
      }

      blocks.push(section(taskText));
    }
  }

  // ── Escalations ───────────────────────────────────────────────────────────
  const escalationKeys = [
    ['manager', 'Manager'],
    ['jordan', 'Jordan (Revenue/BD/Client)'],
    ['sara', 'Sara (Ops/Admin)'],
    ['flynn', 'Flynn (CEO)'],
  ];
  const activeEscalations = escalationKeys.filter(([k]) => a.escalations?.[k]);

  if (activeEscalations.length > 0) {
    blocks.push(divider(), section('*⚡ Escalations*'));
    for (const [key, label] of activeEscalations) {
      blocks.push(section(`*${label}:* ${a.escalations[key]}`));
    }
  }

  // ── Trends ────────────────────────────────────────────────────────────────
  const hasTrends = a.individual_trends || a.team_trends;
  if (hasTrends) {
    blocks.push(divider(), section('*📈 Trends*'));
    if (a.individual_trends) {
      blocks.push(section(`*Individual (${a.participant_name || 'this person'}):* ${a.individual_trends}`));
    }
    if (a.team_trends) {
      blocks.push(section(`*Team-wide:* ${a.team_trends}`));
    }
  }

  return blocks;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function section(text) {
  return { type: 'section', text: { type: 'mrkdwn', text: text } };
}

function divider() {
  return { type: 'divider' };
}

function chunkBlocks(blocks, size) {
  const chunks = [];
  for (let i = 0; i < blocks.length; i += size) {
    chunks.push(blocks.slice(i, i + size));
  }
  return chunks;
}

async function openDm(client) {
  const userId = process.env.SLACK_USER_ID;
  if (!userId) throw new Error('SLACK_USER_ID is not set in environment');
  const res = await client.conversations.open({ users: userId });
  return res.channel.id;
}

module.exports = { sendSummaryDm, sendErrorDm };
