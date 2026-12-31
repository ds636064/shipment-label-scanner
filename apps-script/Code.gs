function doPost(event) {
  try {
    const request = JSON.parse(event.postData.contents);
    const expectedToken = PropertiesService.getScriptProperties().getProperty('APP_TOKEN');
    if (!expectedToken || request.token !== expectedToken) {
      return respond({ error: 'unauthorized' });
    }

    const args = request.args || {};
    const spreadsheetId = String(args.spreadsheetId || '');
    if (!/^[\w-]{20,}$/.test(spreadsheetId)) {
      return respond({ error: 'invalid_spreadsheet_id' });
    }
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const sheet = spreadsheet.getSheets()[0];
    if (!sheet) return respond({ error: 'sheet_not_found' });

    if (request.operation === 'get_values') {
      const range = checkedRange(sheet, args.range);
      return respond({ range: range.getA1Notation(), values: range.getDisplayValues() });
    }

    if (request.operation === 'append_values') {
      if (!Array.isArray(args.values) || !args.values.length || args.values.some(row => !Array.isArray(row))) {
        return respond({ error: 'invalid_values' });
      }
      const start = sheet.getLastRow() + 1;
      const column = checkedColumn(args.range || 'A1');
      const width = args.values.reduce((max, row) => Math.max(max, row.length), 0);
      if (!width || args.values.some(row => row.length !== width)) return respond({ error: 'invalid_values' });
      sheet.getRange(start, column, args.values.length, width).setValues(args.values);
      return respond({ updatedRows: args.values.length });
    }

    if (request.operation === 'batch_clear_values') {
      if (!Array.isArray(args.ranges) || !args.ranges.length) return respond({ error: 'invalid_ranges' });
      args.ranges.forEach(range => checkedRange(sheet, range).clearContent());
      return respond({ clearedRanges: args.ranges.length });
    }
    return respond({ error: 'unsupported_operation' });
  } catch (error) {
    return respond({ error: String(error.message || error) });
  }
}

function checkedRange(sheet, value) {
  const notation = String(value || '');
  if (!/^[A-Z]{1,3}\d*:[A-Z]{1,3}\d*$|^[A-Z]{1,3}\d+$/.test(notation)) {
    throw new Error('invalid_range');
  }
  return sheet.getRange(notation);
}

function checkedColumn(value) {
  const match = /^([A-Z]{1,3})\d*$/i.exec(String(value || ''));
  if (!match) throw new Error('invalid_range');
  let column = 0;
  for (const letter of match[1].toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
  return column;
}

function respond(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
