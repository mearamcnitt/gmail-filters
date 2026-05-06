# Gmail Filter Generator

A Google Apps Script project that lives inside a Google Sheet and generates a personalized `mailFilters.xml` file for each employee to import into Gmail.

---

# Slack Transcript Analyzer Bot

Monitors the **"Meet recordings"** Google Drive folder for new meeting transcripts, analyzes them with Claude (Anthropic API), and delivers structured post-call summaries to Meara McNitt via Slack DM.

## How It Works

1. Every 5 minutes the bot polls the "Meet recordings" Drive folder for new Google Docs.
2. When a new doc is found it waits **1 minute** for Google to finish populating the transcript.
3. It reads the **"Transcript" tab** of the document (retries once after 30 s if the tab isn't ready yet).
4. It loads a cached `transcript_history_summary.json` of all prior meetings for trend analysis (bootstrapping from Drive on the first run).
5. It sends the transcript + historical context to **claude-sonnet-4-20250514** and receives a structured JSON summary.
6. The JSON is formatted into a **Block Kit** Slack message and sent as a DM to Meara.
7. The doc ID is added to `processed_files.json` only after successful Slack delivery.

## Prerequisites

- Node.js ≥ 18
- A **Google Cloud project** with the Drive API and Docs API enabled
- A **Slack app** with `chat:write` and `im:write` bot scopes, installed to your workspace
- An **Anthropic API key**

## Setup

### 1. Clone & Install

```bash
npm install
```

### 2. Environment Variables

Copy `.env.example` to `.env` and fill in each value:

```bash
cp .env.example .env
```

| Variable | Description |
|---|---|
| `GOOGLE_CLIENT_ID` | OAuth 2.0 client ID from Google Cloud Console |
| `GOOGLE_CLIENT_SECRET` | OAuth 2.0 client secret |
| `GOOGLE_REFRESH_TOKEN` | Long-lived refresh token (see below) |
| `ANTHROPIC_API_KEY` | Your Anthropic API key |
| `SLACK_BOT_TOKEN` | Bot token starting with `xoxb-` |
| `SLACK_USER_ID` | Meara's Slack member ID (e.g. `U0123ABCD`) |

### 3. Google OAuth Credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services** → **Credentials**.
2. Create an **OAuth 2.0 Client ID** (type: Desktop app).
3. Enable the **Google Drive API** and **Google Docs API** for the project.
4. Use the [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/) or the one-time helper script below to get a refresh token with these scopes:
   - `https://www.googleapis.com/auth/drive.readonly`
   - `https://www.googleapis.com/auth/documents.readonly`

#### One-time token helper script

```js
// get-token.js — run once, then delete
require('dotenv').config();
const { google } = require('googleapis');
const readline = require('readline');

const oauth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  'urn:ietf:wg:oauth:2.0:oob'
);

const url = oauth2Client.generateAuthUrl({
  access_type: 'offline',
  scope: [
    'https://www.googleapis.com/auth/drive.readonly',
    'https://www.googleapis.com/auth/documents.readonly',
  ],
});

console.log('Visit this URL and paste the code below:\n', url);
const rl = readline.createInterface({ input: process.stdin });
rl.question('\nCode: ', async (code) => {
  const { tokens } = await oauth2Client.getToken(code);
  console.log('\nRefresh token:', tokens.refresh_token);
  rl.close();
});
```

Run with: `node get-token.js`

### 4. Slack App Setup

1. Go to [api.slack.com/apps](https://api.slack.com/apps) and create a new app (**From scratch**).
2. Under **OAuth & Permissions** → **Bot Token Scopes**, add:
   - `chat:write`
   - `im:write`
3. Install the app to your workspace and copy the **Bot User OAuth Token** into `.env` as `SLACK_BOT_TOKEN`.
4. Find Meara's Slack member ID: open her Slack profile → **⋮** → **Copy member ID**. Set as `SLACK_USER_ID`.

### 5. Run

```bash
npm start
```

The bot logs to stdout and runs indefinitely, polling every 5 minutes.

## File Overview

| File | Purpose |
|---|---|
| `index.js` | Entry point, polling loop, per-doc orchestration |
| `driveWatcher.js` | Drive/Docs API calls — folder listing, transcript extraction |
| `analyzer.js` | Builds historical context, calls Anthropic API, parses response |
| `historyManager.js` | Reads/writes `transcript_history_summary.json` |
| `slackNotifier.js` | Block Kit formatting and Slack DM delivery |
| `processed_files.json` | Tracks processed doc IDs (auto-managed) |
| `transcript_history_summary.json` | History cache (auto-managed) |
| `.env.example` | Template for required environment variables |

## Error Handling

- **Anthropic returns malformed JSON** — logs raw response + sends Meara a failure DM; doc retried next cycle.
- **Google Drive API error** — logs and retries on the next 5-minute poll without crashing.
- **Slack delivery failure** — doc is NOT marked as processed; retried next cycle.
- **Transcript tab missing** — waits an extra 30 s and retries once; if still absent, marks doc as processed to avoid infinite loops.

---

---

## Prerequisites

- [Node.js](https://nodejs.org/) v14 or later
- clasp (Google's Apps Script CLI):
  ```bash
  npm install -g @google/clasp
  ```
- A Google account with access to the shared Sheet

---

## Setup

### 1. Log in to clasp

```bash
clasp login
```

This opens a browser window. Sign in with the Google account that owns (or has edit access to) the Sheet.

---

### 2. Link the script to your Sheet

You have two options depending on whether you want to create a new Sheet or use the existing one.

#### Option A — Use an existing Sheet (recommended)

1. Open the target Google Sheet.
2. Go to **Extensions → Apps Script**.
3. Copy the **Script ID** from the URL bar:
   `https://script.google.com/d/<SCRIPT_ID>/edit`
4. Paste it into `.clasp.json`:
   ```json
   {
     "scriptId": "YOUR_SCRIPT_ID_HERE",
     "rootDir": "."
   }
   ```

#### Option B — Create a brand-new Sheet

```bash
clasp create --type sheets --title "Gmail Filter Generator"
```

clasp will update `.clasp.json` with the new script ID automatically.

---

### 3. Push the code

```bash
clasp push
```

When prompted `Manifest file has been updated. Do you want to push and overwrite?`, enter `y`.

---

### 4. Initialize the Sheet tabs

1. Open the linked Google Sheet (follow the URL printed by clasp, or open it from Google Drive).
2. Reload the page — you should see a **Filter Tools** menu appear in the menu bar.
3. Click **Filter Tools → Set Up Sheet**.
4. Approve the permissions prompt (one-time, per user).
5. The script creates:
   - **Filters** tab — pre-populated with two example filter rows
   - **Instructions** tab — end-user documentation

---

## Usage (for employees)

1. Open the shared Google Sheet.
2. Click **Filter Tools → Generate My Filter File**.
3. Enter your full name and Gmail address. Your Google account email is pre-filled if available.
4. Click **Generate & Download** — `mailFilters.xml` will download to your computer.
5. Import into Gmail (desktop browser only):
   - **Settings gear → See all settings → Filters and Blocked Addresses → Import filters → Choose File → Open file → Create filters**

---

## Adding or editing filters

Edit rows in the **Filters** tab. New rows are picked up automatically — no code changes needed.

| Column | What it maps to in Gmail |
|---|---|
| Condition: From | Sender address or domain |
| Condition: To | Recipient address |
| Condition: Subject | Subject line contains |
| Condition: Has Words | Full-text search (supports `{{EMPLOYEE_NAME}}`) |
| Action: Apply Label | Label to apply (use `/` for nested labels, e.g. `Clients/Acme`) |
| Action: Never Spam | `Yes` → mark as not spam |
| Action: Mark Read | `Yes` → mark as read |
| Action: Archive | `Yes` → skip the inbox |
| Notes | Internal notes only — not written to the XML |

The placeholder `{{EMPLOYEE_NAME}}` in **Condition: Has Words** is replaced with each employee's entered name at generation time.

---

## Sharing with employees

Share the Google Sheet with staff at **Viewer** level. Viewers can still run the **Filter Tools** menu and generate their own file — they just cannot edit the filter definitions.

> **Note:** Each employee will see a one-time permissions prompt the first time they click **Generate My Filter File**. This grants the script read access to the Sheet and their email address.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "Filter Tools" menu not visible | Reload the page; menu loads via `onOpen` trigger |
| "No Filters tab found" error | Run **Filter Tools → Set Up Sheet** |
| Download doesn't start automatically | Click the **"Click here if download did not start"** link that appears in the dialog |
| Script authorization loop | Make sure you're signed into Chrome with the same Google account that has Sheet access |

---

## File structure

```
.
├── .clasp.json        # clasp project config (scriptId goes here)
├── appsscript.json    # Apps Script manifest (scopes, runtime)
├── Code.gs            # All server-side logic
├── Dialog.html        # Name/email input dialog + download trigger
└── README.md
```
