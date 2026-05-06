'use strict';

const { google } = require('googleapis');

const FOLDER_NAME = 'Meet recordings';
const TRANSCRIPT_TAB_NAME = 'Transcript';
const POPULATE_WAIT_MS = 60_000;       // 1 minute for Google to finish populating
const TRANSCRIPT_RETRY_WAIT_MS = 30_000; // extra 30s if Transcript tab missing on first try

/**
 * Build an authenticated Google Drive + Docs client from env credentials.
 */
function buildGoogleClients() {
  const auth = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET
  );
  auth.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });

  const drive = google.drive({ version: 'v3', auth });
  const docs = google.docs({ version: 'v1', auth });
  return { drive, docs };
}

/**
 * Resolve the Drive folder ID for FOLDER_NAME. Throws if not found.
 */
async function getFolderId(drive) {
  const res = await drive.files.list({
    q: `name = '${FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: 'files(id, name)',
    pageSize: 1,
  });
  const folder = res.data.files?.[0];
  if (!folder) throw new Error(`Drive folder "${FOLDER_NAME}" not found.`);
  return folder.id;
}

/**
 * List all Google Docs in the Meet recordings folder.
 * Returns array of { id, name, createdTime } objects.
 */
async function listDocsInFolder(drive, folderId) {
  const files = [];
  let pageToken = null;

  do {
    const res = await drive.files.list({
      q: `'${folderId}' in parents and mimeType = 'application/vnd.google-apps.document' and trashed = false`,
      fields: 'nextPageToken, files(id, name, createdTime)',
      pageSize: 100,
      pageToken: pageToken || undefined,
    });
    files.push(...(res.data.files || []));
    pageToken = res.data.nextPageToken;
  } while (pageToken);

  return files;
}

/**
 * Extract the plain text from the "Transcript" tab of a Google Doc.
 * Google Docs with multiple tabs expose them via document.tabs[].
 * Falls back to the whole document body if tabs are unavailable.
 *
 * Returns null if the Transcript tab does not yet exist.
 */
function extractTranscriptTab(doc) {
  // Multi-tab documents
  if (doc.tabs && doc.tabs.length > 0) {
    const transcriptTab = doc.tabs.find(
      (t) => (t.documentTab?.sectionBreak || t.tabProperties?.title || '').toLowerCase().includes('transcript') ||
             (t.tabProperties?.title || '').toLowerCase().includes('transcript')
    );
    if (!transcriptTab) return null;
    const content = transcriptTab.documentTab?.body?.content || [];
    return extractTextFromContent(content);
  }

  // Single-tab / legacy document — use root body
  const content = doc.body?.content || [];
  return extractTextFromContent(content) || null;
}

function extractTextFromContent(content) {
  return content
    .flatMap((block) => {
      if (block.paragraph) {
        return block.paragraph.elements
          .map((el) => el.textRun?.content || '')
          .join('');
      }
      if (block.table) {
        return block.table.tableRows.flatMap((row) =>
          row.tableCells.flatMap((cell) =>
            (cell.content || []).flatMap((b) =>
              (b.paragraph?.elements || []).map((el) => el.textRun?.content || '')
            )
          )
        );
      }
      return [];
    })
    .join('')
    .trim();
}

/**
 * Fetch transcript text for a doc, retrying once after TRANSCRIPT_RETRY_WAIT_MS
 * if the Transcript tab isn't present yet.
 */
async function fetchTranscriptText(docs, docId) {
  async function attempt() {
    const res = await docs.documents.get({
      documentId: docId,
      includeTabsContent: true,
    });
    return extractTranscriptTab(res.data);
  }

  let text = await attempt();
  if (text === null) {
    console.log(`[driveWatcher] Transcript tab not found yet, waiting ${TRANSCRIPT_RETRY_WAIT_MS / 1000}s and retrying…`);
    await sleep(TRANSCRIPT_RETRY_WAIT_MS);
    text = await attempt();
  }
  return text; // may still be null if tab truly doesn't exist
}

/**
 * Wait the required populate delay then return transcript text for a new doc.
 */
async function waitAndReadTranscript(docId) {
  const { docs } = buildGoogleClients();
  console.log(`[driveWatcher] Waiting ${POPULATE_WAIT_MS / 1000}s for doc ${docId} to populate…`);
  await sleep(POPULATE_WAIT_MS);
  return fetchTranscriptText(docs, docId);
}

/**
 * Poll the Meet recordings folder and return any doc IDs not in processedIds.
 */
async function pollForNewDocs(processedIds) {
  const { drive } = buildGoogleClients();
  const folderId = await getFolderId(drive);
  const docs = await listDocsInFolder(drive, folderId);
  return docs.filter((d) => !processedIds.has(d.id));
}

/**
 * Read all docs in the folder (excluding excludeId) and return their raw text,
 * used during history bootstrap when no cached summary exists yet.
 */
async function readAllDocsExcept(excludeId) {
  const { drive, docs } = buildGoogleClients();
  const folderId = await getFolderId(drive);
  const allDocs = await listDocsInFolder(drive, folderId);
  const others = allDocs.filter((d) => d.id !== excludeId);

  const results = [];
  for (const doc of others) {
    try {
      const text = await fetchTranscriptText(docs, doc.id);
      if (text) results.push({ id: doc.id, name: doc.name, text });
    } catch (err) {
      console.warn(`[driveWatcher] Could not read doc ${doc.id} (${doc.name}): ${err.message}`);
    }
  }
  return results;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { pollForNewDocs, waitAndReadTranscript, readAllDocsExcept, buildGoogleClients };
