// ── Web App entry point ──────────────────────────────────────────────────────

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Gmail Filter Generator')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Called by the web app UI. Reads the Filters sheet from the spreadsheet whose
 * ID is stored in Script Properties under the key "SPREADSHEET_ID", then
 * generates personalised filter XML for the given name/email.
 */
function generateFilterXmlForWebApp(name, email) {
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!spreadsheetId) {
    throw new Error('SPREADSHEET_ID script property is not set. Ask the administrator to configure it.');
  }
  const ss = SpreadsheetApp.openById(spreadsheetId);
  const sheet = ss.getSheetByName('Filters');
  if (!sheet) throw new Error('No "Filters" tab found in the configured spreadsheet.');
  return _buildFilterXml(name, email, sheet);
}

// ── Sheets add-on entry point ────────────────────────────────────────────────

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Filter Tools')
    .addItem('Generate My Filter File', 'showGenerateDialog')
    .addSeparator()
    .addItem('Set Up Sheet', 'setupSheet')
    .addToUi();
}

function showGenerateDialog() {
  let prefillEmail = '';
  try {
    prefillEmail = Session.getActiveUser().getEmail();
  } catch (e) {}

  const template = HtmlService.createTemplateFromFile('Dialog');
  template.prefillEmail = prefillEmail;
  const html = template.evaluate()
    .setWidth(440)
    .setHeight(300)
    .setTitle('Generate My Filter File');
  SpreadsheetApp.getUi().showModalDialog(html, 'Generate My Filter File');
}

function generateFilterXml(name, email) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Filters');
  if (!sheet) throw new Error('No "Filters" tab found. Run Filter Tools → Set Up Sheet first.');
  return _buildFilterXml(name, email, sheet);
}

function _buildFilterXml(name, email, sheet) {
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) throw new Error('No filter rows found in the Filters tab.');

  const headers = data[0].map(function(h) { return h.toString().trim(); });
  const rows = data.slice(1);

  const col = {};
  headers.forEach(function(h, i) { col[h] = i; });

  const timestamp = new Date().toISOString();
  const entries = [];
  let filterId = 1;

  rows.forEach(function(row) {
    if (row.every(function(c) { return c === '' || c === null || c === undefined; })) return;

    function get(header) {
      const idx = col[header];
      return idx !== undefined ? row[idx].toString().trim() : '';
    }

    const from     = get('Condition: From');
    const to       = get('Condition: To');
    const subject  = get('Condition: Subject');
    const hasWords = get('Condition: Has Words').replace(/\{\{EMPLOYEE_NAME\}\}/g, name);
    const label    = get('Action: Apply Label');
    const neverSpam = get('Action: Never Spam').toLowerCase() === 'yes';
    const markRead  = get('Action: Mark Read').toLowerCase() === 'yes';
    const archive   = get('Action: Archive').toLowerCase() === 'yes';

    const props = [];
    if (from)      props.push(xmlProp('from',              from));
    if (to)        props.push(xmlProp('to',                to));
    if (subject)   props.push(xmlProp('subject',           subject));
    if (hasWords)  props.push(xmlProp('hasTheWord',        hasWords));
    if (label)     props.push(xmlProp('label',             label));
    if (neverSpam) props.push(xmlProp('shouldNeverSpam',   'true'));
    if (markRead)  props.push(xmlProp('shouldMarkAsRead',  'true'));
    if (archive)   props.push(xmlProp('shouldArchive',     'true'));

    if (props.length === 0) return;

    entries.push(
      '  <entry>\n' +
      '    <category term=\'filter\'></category>\n' +
      '    <title>Mail Filter</title>\n' +
      '    <id>tag:mail.google.com,2008:filter:' + (filterId++) + '</id>\n' +
      '    <updated>' + timestamp + '</updated>\n' +
      '    <content></content>\n' +
      props.join('\n') + '\n' +
      '  </entry>'
    );
  });

  return (
    '<?xml version=\'1.0\' encoding=\'UTF-8\'?>\n' +
    '<feed xmlns=\'http://www.w3.org/2005/Atom\' xmlns:apps=\'http://schemas.google.com/apps/2006\'>\n' +
    '  <title>Mail Filters</title>\n' +
    '  <id>tag:mail.google.com,2008:filters:z0000001</id>\n' +
    '  <updated>' + timestamp + '</updated>\n' +
    '  <author>\n' +
    '    <name>' + xmlEsc(name) + '</name>\n' +
    '    <email>' + xmlEsc(email) + '</email>\n' +
    '  </author>\n' +
    entries.join('\n') + '\n' +
    '</feed>'
  );
}

function xmlProp(name, value) {
  return '    <apps:property name=\'' + name + '\' value=\'' + xmlEsc(value) + '\'/>';
}

function xmlEsc(str) {
  return str
    .replace(/&/g,  '&amp;')
    .replace(/</g,  '&lt;')
    .replace(/>/g,  '&gt;')
    .replace(/"/g,  '&quot;')
    .replace(/'/g,  '&apos;');
}

function setupSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();

  // ── Filters tab ──────────────────────────────────────────────────────────────
  let filtersSheet = ss.getSheetByName('Filters');
  if (!filtersSheet) {
    filtersSheet = ss.insertSheet('Filters', 0);
  } else {
    filtersSheet.clearContents();
    filtersSheet.clearFormats();
  }

  const headers = [
    'Filter #',
    'Condition: From',
    'Condition: To',
    'Condition: Subject',
    'Condition: Has Words',
    'Action: Apply Label',
    'Action: Never Spam',
    'Action: Mark Read',
    'Action: Archive',
    'Notes'
  ];

  const headerRange = filtersSheet.getRange(1, 1, 1, headers.length);
  headerRange.setValues([headers]);
  headerRange.setFontWeight('bold').setBackground('#4a86e8').setFontColor('#ffffff');

  const seedRows = [
    [1, '', 'southerntowers@onlineoptimism.com', '', '', 'Past Clients/STO', 'Yes', '', '', ''],
    [2, '', '', '', '{{EMPLOYEE_NAME}}', '', 'Yes', '', '', 'Employee name filter — do not skip inbox']
  ];
  filtersSheet.getRange(2, 1, seedRows.length, headers.length).setValues(seedRows);
  filtersSheet.setFrozenRows(1);
  filtersSheet.autoResizeColumns(1, headers.length);

  // ── Instructions tab ─────────────────────────────────────────────────────────
  let instrSheet = ss.getSheetByName('Instructions');
  if (!instrSheet) {
    instrSheet = ss.insertSheet('Instructions');
  } else {
    instrSheet.clearContents();
    instrSheet.clearFormats();
  }

  const lines = [
    ['Gmail Filter Generator — Instructions'],
    [''],
    ['HOW TO GENERATE YOUR FILTER FILE'],
    ['1. Open this Google Sheet.'],
    ['2. In the top menu, click "Filter Tools" → "Generate My Filter File".'],
    ['3. Enter your full name and Gmail address in the dialog that appears.'],
    ['4. Click "Generate & Download". Your browser will download a file called mailFilters.xml.'],
    [''],
    ['HOW TO IMPORT INTO GMAIL (desktop browser only — not mobile)'],
    ['1. Open Gmail on a desktop computer.'],
    ['2. Click the Settings gear icon (top right) → "See all settings".'],
    ['3. Click the "Filters and Blocked Addresses" tab.'],
    ['4. Scroll to the bottom and click "Import filters".'],
    ['5. Click "Choose File" and select the mailFilters.xml file you downloaded.'],
    ['6. Click "Open file".'],
    ['7. Review the filters listed and click "Create filters".'],
    [''],
    ['NOTES'],
    ['• The filter file is personalized — your name is embedded as a search term in one filter.'],
    ['• You must import from a desktop browser. Gmail\'s mobile app does not support filter import.'],
    ['• If a conflicting filter already exists, Gmail may skip that entry — this is normal.'],
    ['• To add new filters for everyone, edit the "Filters" tab and regenerate your file.'],
    [''],
    ['NEED HELP?'],
    ['Contact: [Insert your name/email here]']
  ];
  instrSheet.getRange(1, 1, lines.length, 1).setValues(lines);
  instrSheet.getRange(1, 1).setFontSize(14).setFontWeight('bold');
  instrSheet.getRange(3, 1).setFontWeight('bold');
  instrSheet.getRange(9, 1).setFontWeight('bold');
  instrSheet.getRange(18, 1).setFontWeight('bold');
  instrSheet.getRange(24, 1).setFontWeight('bold');
  instrSheet.setColumnWidth(1, 700);

  ui.alert('Sheet ready! Check the "Filters" and "Instructions" tabs.');
}
