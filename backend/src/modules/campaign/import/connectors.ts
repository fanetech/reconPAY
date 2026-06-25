import { Client } from 'pg';
import { BadRequestException } from '@nestjs/common';
import { RawRow } from './normalize';

/**
 * Connecteur SQL : exécute une requête SELECT en lecture seule sur une base
 * externe et renvoie les lignes brutes. Sécurité : seul SELECT est autorisé,
 * session en lecture seule, timeout court.
 */
export interface SqlConfig {
  host: string;
  port?: number;
  database: string;
  user: string;
  password: string;
  query: string;
  ssl?: boolean;
}

export async function fetchSql(
  config: SqlConfig,
): Promise<{ headers: string[]; rows: RawRow[] }> {
  const query = (config.query ?? '').trim();
  if (!/^select\s/i.test(query)) {
    throw new BadRequestException('Seules les requêtes SELECT sont autorisées.');
  }
  if (/;\s*\S/.test(query)) {
    throw new BadRequestException('Requête multiple interdite (un seul SELECT).');
  }

  const client = new Client({
    host: config.host,
    port: config.port ?? 5432,
    database: config.database,
    user: config.user,
    password: config.password,
    ssl: config.ssl ? { rejectUnauthorized: false } : undefined,
    statement_timeout: 10000,
    connectionTimeoutMillis: 5000,
  });

  try {
    await client.connect();
    // Session en lecture seule (défense supplémentaire).
    await client.query('SET default_transaction_read_only = on');
    const res = await client.query(query);
    const headers = res.fields.map((f) => f.name.toLowerCase());
    const rows: RawRow[] = res.rows.map((r: Record<string, unknown>) => {
      const obj: RawRow = {};
      for (const h of headers) {
        const v = r[h];
        obj[h] = v === null || v === undefined ? '' : String(v);
      }
      return obj;
    });
    return { headers, rows };
  } catch (e) {
    throw new BadRequestException(
      `Connexion/requête SQL échouée : ${e instanceof Error ? e.message : e}`,
    );
  } finally {
    await client.end().catch(() => undefined);
  }
}

/**
 * Connecteur API générique : GET une URL, extrait le tableau de lignes via un
 * chemin JSON (dot-path, ex. "data.items"), renvoie les lignes brutes.
 */
export interface ApiConfig {
  url: string;
  method?: string;
  apiKeyHeader?: string;
  apiKey?: string;
  dataPath?: string; // chemin vers le tableau dans la réponse JSON
}

export async function fetchApi(
  config: ApiConfig,
): Promise<{ headers: string[]; rows: RawRow[] }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (config.apiKeyHeader && config.apiKey) {
    headers[config.apiKeyHeader] = config.apiKey;
  }

  let res: Response;
  try {
    res = await fetch(config.url, {
      method: config.method ?? 'GET',
      headers,
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    throw new BadRequestException(
      `Appel API échoué : ${e instanceof Error ? e.message : e}`,
    );
  }
  if (!res.ok) {
    throw new BadRequestException(`API a répondu ${res.status}.`);
  }

  const json = (await res.json()) as unknown;
  let data: unknown = json;
  if (config.dataPath) {
    for (const seg of config.dataPath.split('.')) {
      data = (data as Record<string, unknown>)?.[seg];
    }
  }
  if (!Array.isArray(data)) {
    throw new BadRequestException(
      "La réponse API n'est pas un tableau de lignes (vérifiez le chemin JSON).",
    );
  }

  const rows: RawRow[] = data.map((item) => {
    const obj: RawRow = {};
    const rec = (item ?? {}) as Record<string, unknown>;
    for (const k of Object.keys(rec)) {
      const v = rec[k];
      obj[k.toLowerCase()] =
        v === null || v === undefined ? '' : String(v);
    }
    return obj;
  });
  const hdrs = rows.length > 0 ? Object.keys(rows[0]) : [];
  return { headers: hdrs, rows };
}
