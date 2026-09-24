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
 * Un seul appel HTTP par import — aucune pagination automatique.
 */
export interface ApiConfig {
  url: string;
  method?: string;
  apiKeyHeader?: string;
  apiKey?: string;
  dataPath?: string; // chemin vers le tableau dans la réponse JSON
  // Fenêtre de dates glissante (optionnelle) : si dateFromParam/dateToParam
  // sont renseignés, fetchApi ajoute ces paramètres de requête avec les
  // bornes calculées par le service appelant (cf. computeWindow ci-dessous).
  dateFromParam?: string; // nom du paramètre de requête pour la borne basse (ex. "from")
  dateToParam?: string; // nom du paramètre de requête pour la borne haute (ex. "to")
}

/** Fenêtre de dates ISO 8601 complète (date + heure), à injecter dans l'appel. */
export interface DateWindow {
  from: string;
  to: string;
}

/**
 * Calcule une fenêtre glissante [maintenant - windowMinutes ; maintenant],
 * en timestamp ISO 8601 complet (ex. 2026-07-21T09:00:00.000Z) — précis à la
 * minute, pas seulement au jour : un cycle à 10h avec une fenêtre de 60 min
 * couvre exactement [9h ; 10h], pas "toute la journée en cours".
 */
export function computeWindow(windowMinutes: number): DateWindow {
  const to = new Date();
  const from = new Date(to.getTime() - windowMinutes * 60_000);
  return { from: from.toISOString(), to: to.toISOString() };
}

/**
 * Calcule la fenêtre du prochain cycle en mode « rattrapage progressif » :
 * contrairement à la fenêtre glissante (toujours ancrée sur "maintenant"),
 * ce mode part d'une date de départ fixée une fois puis avance par blocs
 * jusqu'à rattraper le présent — et continue d'avancer à chaque cycle
 * suivant, sans jamais reculer.
 *
 * - `cursor` : borne basse du prochain bloc — la date de départ au tout
 *   premier cycle, puis la borne haute utilisée au cycle précédent
 *   (`DataSource.schedule.cursorFrom`, avancé par l'appelant après import).
 * - `maxBlockMinutes` : taille max d'un bloc, pour ne pas demander en un
 *   seul appel un rattrapage de plusieurs mois si le curseur a pris du
 *   retard (source arrêtée longtemps, première mise en route...).
 *
 * Renvoie `null` quand le curseur a déjà rattrapé le présent (rien à faire
 * ce cycle-ci) — distinct d'une fenêtre vide mais valide.
 */
export function computeCatchUpWindow(
  cursor: Date,
  maxBlockMinutes?: number,
): DateWindow | null {
  const now = new Date();
  if (cursor.getTime() >= now.getTime()) return null;

  const maxTo = maxBlockMinutes
    ? new Date(cursor.getTime() + maxBlockMinutes * 60_000)
    : now;
  const to = maxTo.getTime() < now.getTime() ? maxTo : now;
  return { from: cursor.toISOString(), to: to.toISOString() };
}

export async function fetchApi(
  config: ApiConfig,
  window?: DateWindow,
): Promise<{ headers: string[]; rows: RawRow[] }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (config.apiKeyHeader && config.apiKey) {
    headers[config.apiKeyHeader] = config.apiKey;
  }

  let url = config.url;
  if (window && (config.dateFromParam || config.dateToParam)) {
    const u = new URL(url);
    if (config.dateFromParam) u.searchParams.set(config.dateFromParam, window.from);
    if (config.dateToParam) u.searchParams.set(config.dateToParam, window.to);
    url = u.toString();
  }

  let res: Response;
  try {
    res = await fetch(url, {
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
