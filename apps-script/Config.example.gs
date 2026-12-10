/**
 * SPARC Ledger — organisation settings.
 * Copy this file to Config.gs (which is kept out of Git), fill in the values, and add it
 * as a second file named "Config" in the Apps Script project, next to Code.gs.
 */
function sparcConfig_() {
  return {
    // The owner (Level 1, full access). Every address listed is the same person; main one first.
    ownerEmails: ['owner@yourcompany.com', 'owner.personal@gmail.com'],
    // The Google Sheet ID: the part between /d/ and /edit in the Sheet's address.
    sheetId: 'PASTE-THE-SHEET-ID',
  };
}
