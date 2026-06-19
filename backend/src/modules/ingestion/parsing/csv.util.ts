import { parse } from 'csv-parse/sync';
import { BadRequestException } from '@nestjs/common';

/**
 * Détecte le séparateur le plus probable sur la première ligne non vide.
 * Gère `,`, `;` et tabulation (formats partenaires hétérogènes).
 */
export function detectDelimiter(content: string): string {
  const firstLine = content.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  const candidates: Array<[string, number]> = [
    [';', (firstLine.match(/;/g) ?? []).length],
    [',', (firstLine.match(/,/g) ?? []).length],
    ['\t', (firstLine.match(/\t/g) ?? []).length],
  ];
  candidates.sort((a, b) => b[1] - a[1]);
  return candidates[0][1] > 0 ? candidates[0][0] : ',';
}

/**
 * Parse un buffer CSV en lignes objet (clé = en-tête normalisée).
 * En-têtes : trim + minuscules pour tolérer les variantes de casse.
 */
export function parseCsv(buffer: Buffer): Array<Record<string, string>> {
  const content = buffer.toString('utf-8').replace(/^﻿/, ''); // strip BOM
  const delimiter = detectDelimiter(content);

  try {
    const records = parse(content, {
      delimiter,
      columns: (header: string[]) =>
        header.map((h) => h.trim().toLowerCase()),
      skip_empty_lines: true,
      trim: true,
      relax_quotes: true,
      relax_column_count: true,
    }) as Array<Record<string, string>>;
    return records;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'erreur inconnue';
    throw new BadRequestException(`CSV illisible : ${message}`);
  }
}

/**
 * Parse un montant en FCFA (entier). Tolère : espaces, séparateurs de
 * milliers (espace, point ou virgule selon le format), partie décimale
 * éventuelle (arrondie — les XOF n'ont pas de décimales).
 * Retourne null si non parsable.
 */
export function parseAmountToFcfa(raw: string | undefined): bigint | null {
  if (raw === undefined || raw === null) return null;
  let s = raw.trim();
  if (s === '') return null;

  // Retire symboles monétaires et espaces (y compris insécables).
  s = s.replace(/[fF]?\s*cfa/gi, '').replace(/xof/gi, '').replace(/[\s ]/g, '');

  // Normalisation des séparateurs : on garde le dernier séparateur
  // décimal éventuel. Heuristique : si . et , présents, le dernier est décimal.
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let decimalSep: string | null = null;
  if (lastComma > -1 && lastDot > -1) {
    decimalSep = lastComma > lastDot ? ',' : '.';
  } else if (lastComma > -1) {
    // une virgule seule : décimale si suivie de 1-2 chiffres en fin
    if (/,\d{1,2}$/.test(s)) decimalSep = ',';
  } else if (lastDot > -1) {
    if (/\.\d{1,2}$/.test(s)) decimalSep = '.';
  }

  let intPart = s;
  if (decimalSep) {
    const idx = s.lastIndexOf(decimalSep);
    intPart = s.slice(0, idx);
  }
  // Retire tous les séparateurs de milliers restants.
  intPart = intPart.replace(/[.,]/g, '');

  if (!/^-?\d+$/.test(intPart)) return null;
  try {
    return BigInt(intPart);
  } catch {
    return null;
  }
}

/**
 * Parse une date multi-formats : ISO 8601, `DD/MM/YYYY`, `YYYY-MM-DD`,
 * `DD-MM-YYYY HH:mm:ss`, timestamps epoch (s ou ms). Retourne null si invalide.
 */
export function parseFlexibleDate(raw: string | undefined): Date | null {
  if (!raw) return null;
  const s = raw.trim();
  if (s === '') return null;

  // Epoch (10 chiffres = s, 13 = ms)
  if (/^\d{10}$/.test(s)) return new Date(Number(s) * 1000);
  if (/^\d{13}$/.test(s)) return new Date(Number(s));

  // DD/MM/YYYY ou DD-MM-YYYY (avec heure optionnelle)
  const dmy = s.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (dmy) {
    const [, d, m, y, hh = '0', mm = '0', ss = '0'] = dmy;
    const date = new Date(
      Date.UTC(+y, +m - 1, +d, +hh, +mm, +ss),
    );
    return isNaN(date.getTime()) ? null : date;
  }

  // ISO / YYYY-MM-DD et dérivés : on délègue au parseur natif.
  const native = new Date(s);
  return isNaN(native.getTime()) ? null : native;
}

/** Récupère une valeur de ligne en tolérant plusieurs alias d'en-tête. */
export function pick(
  row: Record<string, string>,
  aliases: string[],
): string | undefined {
  for (const alias of aliases) {
    const key = alias.toLowerCase();
    if (row[key] !== undefined && row[key] !== '') return row[key];
  }
  return undefined;
}
