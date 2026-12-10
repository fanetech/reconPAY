import * as ExcelJS from 'exceljs';
import { SourceKind } from '@prisma/client';
import {
  parseCsv,
  parseAmountToFcfa,
  parseFlexibleDate,
} from '../parsing/csv.util';
import { ColumnMapping } from '../dto/source.dto';

export interface RawRow {
  [key: string]: string;
}

export interface NormalizedEntry {
  externalRef: string;
  amount: bigint;
  currency: string;
  valueDate: Date;
  category: string | null; // canal : support de paiement (mobile, web, TPE, guichet...)
  paymentMethod: string | null; // moyen de paiement (Orange, Moov, Sank...)
  counterparty: string | null;
  label: string | null;
  matchingKey: string;
  rawData: RawRow;
}

export interface NormalizationOutcome {
  headers: string[];
  valid: NormalizedEntry[];
  errors: Array<{ line: number; reason: string }>;
}

/** Parse un buffer selon le format de la source en lignes objet + en-têtes. */
export async function parseRows(
  buffer: Buffer,
  kind: SourceKind,
): Promise<{ headers: string[]; rows: RawRow[] }> {
  if (kind === SourceKind.EXCEL) {
    return parseExcel(buffer);
  }
  // CSV par défaut
  const rows = parseCsv(buffer);
  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
  return { headers, rows };
}

async function parseExcel(
  buffer: Buffer,
): Promise<{ headers: string[]; rows: RawRow[] }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return { headers: [], rows: [] };

  const headers: string[] = [];
  const rows: RawRow[] = [];

  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell, col) => {
    headers[col - 1] = String(cell.value ?? '').trim().toLowerCase();
  });

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const obj: RawRow = {};
    let hasValue = false;
    headers.forEach((h, i) => {
      const v = row.getCell(i + 1).value;
      const s = v === null || v === undefined ? '' : String(v).trim();
      if (s) hasValue = true;
      obj[h] = s;
    });
    if (hasValue) rows.push(obj);
  }
  return { headers: headers.filter(Boolean), rows };
}

/** Suggère un mapping par défaut à partir des en-têtes (heuristique simple). */
export function guessMapping(headers: string[]): ColumnMapping {
  const h = headers.map((x) => x.toLowerCase());
  const find = (cands: string[]) =>
    headers[h.findIndex((x) => cands.some((c) => x.includes(c)))];
  return {
    externalRef: find(['ref', 'reference', 'id_trans', 'transaction_id', 'settlement']),
    amount: find(['amount', 'montant', 'gross', 'brut']),
    currency: find(['currency', 'devise']),
    valueDate: find(['date', 'value_date', 'date_oper', 'date_regl']),
    counterparty: find(['partner', 'operateur', 'partenaire', 'merchant', 'marchand']),
    // Canal : support de paiement (mobile, web, TPE, guichet, USSD...).
    category: find([
      'channel',
      'canal',
      'category',
      'categorie',
      'platform_type',
      'support',
      'device',
      'ussd',
    ]),
    // Moyen de paiement (Orange, Moov, Sank...) — heuristique séparée pour
    // ne jamais deviner la même colonne source que le canal.
    paymentMethod: find([
      'payment_method',
      'paymentmethod',
      'moyen',
      'mode_paiement',
      'wallet',
      'third_party_module',
    ]),
    label: find(['label', 'libelle', 'statut', 'status']),
  };
}

/**
 * Normalise une ligne brute vers le canevas via le mapping de colonnes.
 * `keyColumns` : si fourni (règles → `matchingKeys.left`/`right`), remplace
 * `mapping.externalRef` comme SOURCE de la clé de rapprochement — utile
 * quand la colonne qui identifie la contrepartie (ex. `transfer_id`) diffère
 * de la référence affichée. Plusieurs colonnes sont concaténées (clé
 * composite). `externalRef` reste toujours affiché tel quel ; seule la
 * `matchingKey` calculée en dépend.
 */
export function normalizeRows(
  rows: RawRow[],
  mapping: ColumnMapping,
  stripPrefixes: string[] = [],
  keyColumns?: string[],
): NormalizationOutcome {
  const valid: NormalizedEntry[] = [];
  const errors: Array<{ line: number; reason: string }> = [];

  const get = (row: RawRow, col?: string): string | undefined => {
    if (!col) return undefined;
    return row[col.toLowerCase()] ?? row[col];
  };

  rows.forEach((row, i) => {
    const line = i + 2;
    const ref = get(row, mapping.externalRef);
    if (!ref) {
      errors.push({ line, reason: 'référence manquante' });
      return;
    }
    const amount = parseAmountToFcfa(get(row, mapping.amount));
    if (amount === null) {
      errors.push({ line, reason: `montant invalide: "${get(row, mapping.amount) ?? ''}"` });
      return;
    }
    const valueDate = parseFlexibleDate(get(row, mapping.valueDate));
    if (!valueDate) {
      errors.push({ line, reason: `date invalide: "${get(row, mapping.valueDate) ?? ''}"` });
      return;
    }

    // Source de la clé : colonne(s) dédiée(s) (matchingKeys) si fournie(s),
    // sinon externalRef. Colonnes manquantes/vides ignorées silencieusement.
    const fromKeyColumns = (keyColumns ?? [])
      .map((c) => get(row, c))
      .filter((v): v is string => Boolean(v))
      .join('');
    const keySource = fromKeyColumns || ref;

    // Clé de rapprochement normalisée : ref nettoyée (préfixes retirés, maj).
    let key = keySource.trim().toUpperCase();
    for (const p of stripPrefixes) {
      const pu = p.toUpperCase();
      if (key.startsWith(pu)) key = key.slice(pu.length);
    }
    key = key.replace(/-DUP$/, '');

    valid.push({
      externalRef: ref,
      amount,
      currency: get(row, mapping.currency) ?? 'XOF',
      valueDate,
      category: get(row, mapping.category) ?? null,
      paymentMethod: get(row, mapping.paymentMethod) ?? null,
      counterparty: get(row, mapping.counterparty) ?? null,
      label: get(row, mapping.label) ?? null,
      matchingKey: key,
      rawData: row,
    });
  });

  return { headers: [], valid, errors };
}
