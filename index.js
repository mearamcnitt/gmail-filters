'use strict';

require('dotenv').config();

const fs = require('fs');
const path = require('path');

const { pollForNewDocs, waitAndReadTranscript } = require('./driveWatcher');
const { analyzeTranscript } = require('./analyzer');
const { sendSummaryDm, sendErrorDm } = require('./slackNotifier');

const PROCESSED_FILE = path.join(__dirname, 'processed_files.json');
const POLL_INTERVAL_MS = 5 * 60_000; // 5 minutes

// ---------------------------------------------------------------------------
// Processed-files state
// ---------------------------------------------------------------------------

function loadProcessed() {
  if (!fs.existsSync(PROCESSED_FILE)) return new Set();
  try {
    const data = JSON.parse(fs.readFileSync(PROCESSED_FILE, 'utf8'));
    return new Set(Array.isArray(data) ? data : []);
  } catch {
    return new Set();
  }
}

function saveProcessed(set) {
  fs.writeFileSync(PROCESSED_FILE, JSON.stringify([...set], null, 2), 'utf8');
}

// ---------------------------------------------------------------------------
// Per-doc pipeline
// ---------------------------------------------------------------------------

async function processDoc(doc, processedIds) {
  const { id: docId, name: docName } = doc;
  console.log(`\n[index] Processing new doc: "${docName}" (${docId})`);

  let transcriptText;
  try {
    transcriptText = await waitAndReadTranscript(docId);
  } catch (err) {
    console.error(`[index] Drive/Docs error reading "${docName}": ${err.message}`);
    // Don't mark as processed — retry next cycle
    return;
  }

  if (!transcriptText) {
    console.warn(`[index] No Transcript tab content found in "${docName}" — skipping.`);
    // Mark as processed to avoid infinite retry loops on docs with no transcript
    processedIds.add(docId);
    saveProcessed(processedIds);
    return;
  }

  let analysis;
  try {
    analysis = await analyzeTranscript(docId, transcriptText);
  } catch (err) {
    console.error(`[index] Anthropic analysis failed for "${docName}":`, err.message);
    if (err.rawResponse) {
      console.error('[index] Raw Anthropic response:\n', err.rawResponse);
    }

    // Notify Meara so she can follow up manually
    try {
      await sendErrorDm(docName, err.message);
    } catch (slackErr) {
      console.error('[index] Could not send error DM:', slackErr.message);
    }

    // Don't mark as processed — retry next cycle
    return;
  }

  // Deliver Slack DM — only mark processed if delivery succeeds
  try {
    await sendSummaryDm(analysis);
    console.log(`[index] Summary delivered for "${docName}"`);
  } catch (err) {
    console.error(`[index] Slack delivery failed for "${docName}": ${err.message}`);
    // Don't mark as processed — retry next cycle
    return;
  }

  processedIds.add(docId);
  saveProcessed(processedIds);
}

// ---------------------------------------------------------------------------
// Polling loop
// ---------------------------------------------------------------------------

async function poll() {
  const processedIds = loadProcessed();

  let newDocs;
  try {
    newDocs = await pollForNewDocs(processedIds);
  } catch (err) {
    console.error('[index] Google Drive poll failed:', err.message);
    return; // Retry next cycle without crashing
  }

  if (newDocs.length === 0) {
    console.log('[index] No new docs found.');
    return;
  }

  console.log(`[index] Found ${newDocs.length} new doc(s).`);

  // Process sequentially to avoid hammering APIs
  for (const doc of newDocs) {
    await processDoc(doc, processedIds);
  }
}

async function main() {
  console.log('[index] Slack Transcript Analyzer Bot starting…');
  console.log(`[index] Polling every ${POLL_INTERVAL_MS / 60_000} minutes.`);

  // Run immediately on startup, then on interval
  await poll();
  setInterval(async () => {
    try {
      await poll();
    } catch (err) {
      console.error('[index] Unexpected error in poll cycle:', err);
    }
  }, POLL_INTERVAL_MS);
}

main().catch((err) => {
  console.error('[index] Fatal startup error:', err);
  process.exit(1);
});
