import * as ExcelJS from 'exceljs';

type Cell = string | number;

/** Sérialise un tableau (en-têtes + lignes) en CSV (séparateur virgule). */
export function toCsv(header: string[], rows: Cell[][]): string {
  const esc = (v: Cell): string => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.map(esc).join(',')];
  for (const r of rows) lines.push(r.map(esc).join(','));
  return lines.join('\n');
}

/** Sérialise un tableau en classeur Excel (.xlsx) → Buffer. */
export async function toExcel(
  sheetName: string,
  header: string[],
  rows: Cell[][],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Plateforme de réconciliation';
  const ws = wb.addWorksheet(sheetName.slice(0, 31)); // limite Excel

  ws.addRow(header);
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow(r);

  // Largeur auto approximative par colonne.
  ws.columns.forEach((col, i) => {
    let max = header[i] ? header[i].length : 10;
    for (const r of rows) {
      const v = r[i];
      const len = v === null || v === undefined ? 0 : String(v).length;
      if (len > max) max = len;
    }
    col.width = Math.min(Math.max(max + 2, 10), 50);
  });

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
