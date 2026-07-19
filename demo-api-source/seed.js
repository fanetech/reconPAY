#!/usr/bin/env node
/**
 * Charge data/transactions.csv et data/reglements.csv dans les tables
 * Postgres `transactions` / `reglements` (base demo_source, réutilise le
 * PostgreSQL de la plateforme). Idempotent : upsert par clé naturelle
 * (ref / reference), ré-exécutable sans dupliquer.
 *
 * Usage : node seed.js
 * Variable d'env DATABASE_URL pour surcharger la connexion par défaut.
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://demo_source:demo_source_pwd@localhost:5432/demo_source';

function parseCsv(content) {
  const lines = content
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const delimiter = lines[0].includes(';') ? ';' : ',';
  const headers = lines[0].split(delimiter).map((h) => h.trim().toLowerCase());
  return lines.slice(1).map((line) => {
    const cells = line.split(delimiter);
    const row = {};
    headers.forEach((h, i) => {
      row[h] = (cells[i] ?? '').trim();
    });
    return row;
  });
}

async function seedTransactions(client) {
  const filePath = path.join(__dirname, 'data', 'transactions.csv');
  const rows = parseCsv(fs.readFileSync(filePath, 'utf-8'));
  for (const r of rows) {
    await client.query(
      `INSERT INTO transactions (ref, montant, date_operation, canal, marchand)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (ref) DO UPDATE
         SET montant = EXCLUDED.montant,
             date_operation = EXCLUDED.date_operation,
             canal = EXCLUDED.canal,
             marchand = EXCLUDED.marchand`,
      [r.ref, Number(r.montant), r.date_operation, r.canal || null, r.marchand || null],
    );
  }
  return rows.length;
}

async function seedReglements(client) {
  const filePath = path.join(__dirname, 'data', 'reglements.csv');
  const rows = parseCsv(fs.readFileSync(filePath, 'utf-8'));
  for (const r of rows) {
    await client.query(
      `INSERT INTO reglements (reference, montant, date_reglement, canal)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (reference) DO UPDATE
         SET montant = EXCLUDED.montant,
             date_reglement = EXCLUDED.date_reglement,
             canal = EXCLUDED.canal`,
      [r.reference, Number(r.montant), r.date_reglement, r.canal || null],
    );
  }
  return rows.length;
}

async function main() {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    const nTx = await seedTransactions(client);
    const nReg = await seedReglements(client);
    console.log(`Seed terminé : ${nTx} transactions, ${nReg} règlements chargés dans demo_source.`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error('Échec du seed :', e.message);
  process.exit(1);
});
