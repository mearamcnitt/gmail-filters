'use strict';

const fs = require('fs');
const path = require('path');

const HISTORY_FILE = path.join(__dirname, 'transcript_history_summary.json');

function loadHistory() {
  if (!fs.existsSync(HISTORY_FILE)) {
    return { summaries: {}, lastUpdated: null };
  }
  try {
    return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
  } catch (err) {
    console.error('[historyManager] Failed to parse history file, starting fresh:', err.message);
    return { summaries: {}, lastUpdated: null };
  }
}

function saveHistory(history) {
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2), 'utf8');
}

/**
 * Returns a flat string summarising all prior transcripts, suitable for injection
 * into the Anthropic prompt. Keys are Google Doc IDs.
 */
function buildHistoricalContext(history) {
  const entries = Object.values(history.summaries);
  if (entries.length === 0) return 'No prior conversation history available.';

  return entries
    .map((entry) => {
      const lines = [
        `--- Meeting: ${entry.participant_name || 'Unknown'} (${entry.meeting_date || 'date unknown'}) ---`,
      ];
      if (entry.summary_for_meara) lines.push(`Summary: ${entry.summary_for_meara}`);
      if (entry.individual_trends) lines.push(`Individual trends: ${entry.individual_trends}`);
      if (entry.red_flags && entry.red_flags.length > 0) {
        lines.push(`Red flags: ${entry.red_flags.join('; ')}`);
      }
      return lines.join('\n');
    })
    .join('\n\n');
}

/**
 * Persists an analysis result to the history cache so future runs can reference it.
 */
function updateHistory(docId, analysisResult) {
  const history = loadHistory();
  history.summaries[docId] = {
    participant_name: analysisResult.participant_name,
    meeting_date: analysisResult.meeting_date,
    summary_for_meara: analysisResult.summary_for_meara,
    individual_trends: analysisResult.individual_trends,
    red_flags: analysisResult.red_flags || [],
  };
  history.lastUpdated = new Date().toISOString();
  saveHistory(history);
}

module.exports = { loadHistory, saveHistory, buildHistoricalContext, updateHistory };
