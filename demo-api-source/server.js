#!/usr/bin/env node
/**
 * Mini-serveur de démonstration (Node natif, sans dépendance) : sert en JSON
 * les fichiers CSV posés dans data/transactions.csv et data/reglements.csv,
 * avec filtrage optionnel par plage de dates (?from=YYYY-MM-DD&to=YYYY-MM-DD).
 *
 * Sert de source « API externe » pour la plateforme de réconciliation :
 * déclarer une DataSource de kind API pointant vers :
 *   http://<host>:8090/transactions   (côté LEFT)
 *   http://<host>:8090/reglements     (côté RIGHT)
 * avec dataPath = "data" et des paramètres de date pour la fenêtre glissante.
 *
 * Démarrage : node server.js  (ou npm start), port 8090 par défaut.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8090;
const DATA_DIR = path.join(__dirname, 'data');

const FILES = {
  transactions: {
    file: 'transactions.csv',
    dateField: 'date_operation',
  },
  reglements: {
    file: 'reglements.csv',
    dateField: 'date_reglement',
  },
};

/** Parse un CSV simple (séparateur ; ou ,, première ligne = en-têtes). */
function parseCsv(content) {
  const lines = content
    .replace(/^﻿/, '') // BOM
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

/** Charge un fichier CSV depuis data/, [] s'il est absent. */
function loadRows(key) {
  const cfg = FILES[key];
  const filePath = path.join(DATA_DIR, cfg.file);
  if (!fs.existsSync(filePath)) return [];
  const content = fs.readFileSync(filePath, 'utf-8');
  return parseCsv(content);
}

/** Compare une date de ligne (souple sur le format) à une borne YYYY-MM-DD. */
function parseLoose(dateStr) {
  if (!dateStr) return null;
  // Essaie ISO puis JJ/MM/AAAA.
  const iso = new Date(dateStr);
  if (!Number.isNaN(iso.getTime())) return iso;
  const m = dateStr.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return new Date(`${m[3]}-${m[2]}-${m[1]}`);
  return null;
}

function filterByDate(rows, dateField, from, to) {
  if (!from && !to) return rows;
  const fromDate = from ? new Date(from) : null;
  const toDate = to ? new Date(to) : null;
  return rows.filter((r) => {
    const d = parseLoose(r[dateField]);
    if (!d) return true; // date illisible : on ne filtre pas la ligne, on la laisse passer
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  });
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function handleDataset(key, req, res, url) {
  const cfg = FILES[key];
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const rows = loadRows(key);
  const filtered = filterByDate(rows, cfg.dateField, from, to);
  sendJson(res, 200, {
    dataset: key,
    from: from ?? null,
    to: to ?? null,
    count: filtered.length,
    data: filtered,
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/health') {
    return sendJson(res, 200, { status: 'ok', service: 'demo-api-source' });
  }
  if (url.pathname === '/transactions') {
    return handleDataset('transactions', req, res, url);
  }
  if (url.pathname === '/reglements') {
    return handleDataset('reglements', req, res, url);
  }
  sendJson(res, 404, { error: 'not found', routes: ['/health', '/transactions', '/reglements'] });
});

server.listen(PORT, () => {
  console.log(`demo-api-source à l'écoute sur http://localhost:${PORT}`);
  console.log(`  GET /transactions?from=YYYY-MM-DD&to=YYYY-MM-DD`);
  console.log(`  GET /reglements?from=YYYY-MM-DD&to=YYYY-MM-DD`);
  console.log(`Fichiers attendus : ${path.join(DATA_DIR, 'transactions.csv')} / reglements.csv`);
});
