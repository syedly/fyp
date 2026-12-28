/**
 * The only Composio actions the admin AI assistant may run (run_composio_action), per connected app.
 * "read" actions run straight away; "write" actions need the admin's Confirm on the card first.
 * Nothing here deletes, trashes or shares anything. Sending email has its own tool (send_email).
 *
 * The admin's apps are connected on Admin → Connected Apps (one Composio account per admin user).
 */
const TOOLKITS = {
  gmail: 'Gmail',
  googlecalendar: 'Google Calendar',
  googledrive: 'Google Drive',
  googlesheets: 'Google Sheets',
  notion: 'Notion',
  slack: 'Slack',
};

const ACTIONS = {
  GMAIL_GET_PROFILE: { toolkit: 'gmail', kind: 'read', label: 'Read the connected Gmail profile' },
  GMAIL_FETCH_EMAILS: { toolkit: 'gmail', kind: 'read', label: 'List recent emails (use a Gmail search query)' },
  GMAIL_CREATE_EMAIL_DRAFT: { toolkit: 'gmail', kind: 'write', label: 'Create an email draft in Gmail (not sent)' },
  GOOGLECALENDAR_EVENTS_LIST: { toolkit: 'googlecalendar', kind: 'read', label: 'List calendar events' },
  GOOGLECALENDAR_FIND_FREE_SLOTS: { toolkit: 'googlecalendar', kind: 'read', label: 'Find free time slots' },
  GOOGLECALENDAR_CREATE_EVENT: { toolkit: 'googlecalendar', kind: 'write', label: 'Create a calendar event' },
  GOOGLEDRIVE_FIND_FILE: { toolkit: 'googledrive', kind: 'read', label: 'Find files in Google Drive' },
  GOOGLEDRIVE_CREATE_FILE_FROM_TEXT: { toolkit: 'googledrive', kind: 'write', label: 'Create a Google Drive file from text' },
  GOOGLESHEETS_BATCH_GET: { toolkit: 'googlesheets', kind: 'read', label: 'Read ranges from a spreadsheet' },
  GOOGLESHEETS_BATCH_UPDATE: { toolkit: 'googlesheets', kind: 'write', label: 'Write values into a spreadsheet' },
  NOTION_SEARCH_NOTION_PAGE: { toolkit: 'notion', kind: 'read', label: 'Search Notion pages' },
  NOTION_CREATE_NOTION_PAGE: { toolkit: 'notion', kind: 'write', label: 'Create a Notion page' },
  SLACK_FIND_CHANNELS: { toolkit: 'slack', kind: 'read', label: 'Find Slack channels' },
  SLACK_SEND_MESSAGE: { toolkit: 'slack', kind: 'write', label: 'Post a message to a Slack channel' },
};

/** A read-only action per app, used by the Test button on Connected Apps. */
const TEST_ACTIONS = {
  gmail: ['GMAIL_GET_PROFILE', {}],
  googlecalendar: ['GOOGLECALENDAR_EVENTS_LIST', { max_results: 1 }],
  googledrive: ['GOOGLEDRIVE_FIND_FILE', { page_size: 1 }],
  googlesheets: null, // needs a spreadsheet id: tested by connecting only
  notion: ['NOTION_SEARCH_NOTION_PAGE', { query: '' }],
  slack: ['SLACK_FIND_CHANNELS', { limit: 1 }],
};

module.exports = { TOOLKITS, ACTIONS, TEST_ACTIONS };
