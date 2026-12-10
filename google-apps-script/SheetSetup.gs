// Run from the Apps Script editor of the owner's private CRM spreadsheet.
const CRM_COLUMNS = {
  Employees: ['id','name','phone','email','designation','accessRole','active','loginName'],
  Leads: ['id','name','phone','location','source','product','stage','employeeId','notes','followUp','date','updatedAt']
};

function initializeCrmSheets_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    if (!book) throw new Error('Open the script from the CRM spreadsheet.');
    for (const [name, columns] of Object.entries(CRM_COLUMNS)) {
      const sheet = book.getSheetByName(name);
      if (sheet && sheet.getLastRow() > 0) {
        const header = sheet.getRange(1,1,1,columns.length).getDisplayValues()[0];
        if (header.some((value,i) => value !== columns[i])) {
          throw new Error('Existing columns differ on ' + name + '. Review them before migration.');
        }
      }
    }
    for (const [name, columns] of Object.entries(CRM_COLUMNS)) {
      const sheet = book.getSheetByName(name) || book.insertSheet(name);
      if (!sheet.getLastRow()) {
        sheet.getRange(1,1,sheet.getMaxRows(),columns.length).setNumberFormat('@');
        sheet.getRange(1,1,1,columns.length).setValues([columns])
          .setBackground('#191713').setFontColor('#FFD66B').setFontWeight('bold');
        sheet.setFrozenRows(1);
      }
    }
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}
