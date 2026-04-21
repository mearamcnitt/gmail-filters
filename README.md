# Gmail Filter Generator

A Google Apps Script project that lives inside a Google Sheet and generates a personalized `mailFilters.xml` file for each employee to import into Gmail.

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
