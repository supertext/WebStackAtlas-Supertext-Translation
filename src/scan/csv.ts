/**
 * CSV for spreadsheets. Values come from scanned websites (titles, generator tags), so a
 * cell starting with = + - @ (or a tab/CR) gets a leading apostrophe: Excel and Google
 * Sheets would otherwise run it as a formula (CSV injection).
 */
export function csvCell(value: string): string {
  let v = value ?? '';
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function csvLine(values: string[]): string {
  return `${values.map(csvCell).join(',')}\r\n`;
}
