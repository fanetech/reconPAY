#!/usr/bin/env node
/**
 * Mini-serveur de démonstration : sert en JSON les transactions/règlements
 * lus depuis une vraie base PostgreSQL (réutilise le Postgres de la
 * plateforme, base dédiée `demo_source` — cf. seed.js pour charger les
 * données depuis data/*.csv), avec filtrage par plage de dates
 * (?from=YYYY-MM-DD&to=YYYY-MM-DD) fait en SQL.
 *
 * Sert de source « API externe » pour la plateforme de réconciliation :
 * déclarer une DataSource de kind API pointant vers :
 *   http://<host>:8090/transactions   (côté LEFT)
 *   http://<host>:8090/reglements     (côté RIGHT)
 * avec dataPath = "data" et des paramètres de date pour la fenêtre glissante.
 *
 * Démarrage : node server.js  (ou npm start), port 8090 par défaut.
 * Connexion Postgres : variable DATABASE_URL, ou valeur par défaut ci-dessous.
 */
const http = require('http');
const { URL } = require('url');
const { Pool } = require('pg');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8090;
const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://demo_source:demo_source_pwd@localhost:5432/demo_source';

const pool = new Pool({ connectionString: DATABASE_URL });

const DATASETS = {
  transactions: {
    table: 'transactions',
    dateColumn: 'date_operation',
    columns: ['ref', 'montant', 'date_operation', 'canal', 'marchand'],
  },
  reglements: {
    table: 'reglements',
    dateColumn: 'date_reglement',
    columns: ['reference', 'montant', 'date_reglement', 'canal'],
  },
};

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function handleDataset(key, res, url) {
  const cfg = DATASETS[key];
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');

  const conditions = [];
  const params = [];
  // Accepte une date simple (YYYY-MM-DD) ou un timestamp ISO complet
  // (YYYY-MM-DDTHH:mm:ss.sssZ) — l'auto-import planifié envoie désormais des
  // timestamps précis pour une fenêtre glissante fidèle à windowMinutes.
  const isDateOnly = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  if (from) {
    params.push(from);
    conditions.push(`${cfg.dateColumn} >= $${params.length}`);
  }
  if (to) {
    // borne haute inclusive jusqu'à la fin du jour si seule la date est
    // fournie ; sinon le timestamp est déjà une borne précise.
    params.push(isDateOnly(to) ? `${to} 23:59:59` : to);
    conditions.push(`${cfg.dateColumn} <= $${params.length}`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `SELECT ${cfg.columns.join(', ')} FROM ${cfg.table} ${where} ORDER BY ${cfg.dateColumn}`;

  try {
    const result = await pool.query(sql, params);
    sendJson(res, 200, {
      dataset: key,
      from: from ?? null,
      to: to ?? null,
      count: result.rows.length,
      data: result.rows,
    });
  } catch (e) {
    sendJson(res, 500, { error: `Requête échouée : ${e.message}` });
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/health') {
    return sendJson(res, 200, { status: 'ok', service: 'demo-api-source', db: 'postgres' });
  }
  if (url.pathname === '/transactions') {
    return void handleDataset('transactions', res, url);
  }
  if (url.pathname === '/reglements') {
    return void handleDataset('reglements', res, url);
  }
  sendJson(res, 404, { error: 'not found', routes: ['/health', '/transactions', '/reglements'] });
});

server.listen(PORT, () => {
  console.log(`demo-api-source (Postgres) à l'écoute sur http://localhost:${PORT}`);
  console.log(`  GET /transactions?from=YYYY-MM-DD&to=YYYY-MM-DD`);
  console.log(`  GET /reglements?from=YYYY-MM-DD&to=YYYY-MM-DD`);
  console.log(`  DB  : ${DATABASE_URL.replace(/:[^:@]*@/, ':***@')}`);
});

process.on('SIGINT', async () => {
  await pool.end();
  process.exit(0);
});
