import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  ImportStatus,
  LedgerSide,
  LedgerStatus,
  Prisma,
  SourceKind,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateSourceDto, UpdateSourceDto, ColumnMapping } from './dto/source.dto';
import {
  guessMapping,
  normalizeRows,
  parseRows,
  NormalizedEntry,
  RawRow,
} from './import/normalize';
import {
  ApiConfig,
  computeCatchUpWindow,
  computeWindow,
  fetchApi,
  fetchSql,
  SqlConfig,
} from './import/connectors';
import { MatchingRules } from './rules/default-rules';

/**
 * Planification de l'auto-import d'une source SQL/API.
 *
 * Deux modes de fenêtrage pour une source API, exclusifs l'un de l'autre :
 * - **Glissant** (`windowMinutes`) : à chaque cycle, [maintenant -
 *   windowMinutes ; maintenant]. Ancré sur le présent, ne couvre que les
 *   données récentes.
 * - **Rattrapage progressif** (`catchUpFrom`) : une date de départ fixée une
 *   fois, un curseur (`cursorFrom`) qui avance à chaque cycle réussi jusqu'à
 *   rattraper le présent, puis continue d'avancer indéfiniment à mesure que
 *   le temps passe. Utile pour importer tout un historique sans le demander
 *   en un seul appel, puis basculer en veille temps réel une fois rattrapé.
 */
export interface ScheduleConfig {
  enabled?: boolean;
  intervalMinutes?: number; // fréquence de rappel automatique
  windowMinutes?: number; // mode glissant : taille de la fenêtre (API)
  catchUpFrom?: string; // mode rattrapage : date de départ (ISO), fixée une fois
  catchUpBlockMinutes?: number; // mode rattrapage : taille max d'un bloc par cycle
  cursorFrom?: string; // mode rattrapage : progression du curseur (géré par le backend)
  autoCommit?: boolean; // valider automatiquement si 0 erreur
}

/** Au-delà, on ne conserve plus les lignes brutes dans `report` (taille JSON). */
const MAX_RAWROWS_STORED = 20_000;

/**
 * Colonnes de clé de rapprochement déclarées dans les Règles pour un côté
 * (cf. RulesEditor : « Clé de rapprochement »). Lit `matchingKeys`, avec
 * repli sur l'ancien nom `manualKeys` pour les campagnes existantes.
 */
function matchingKeyColumnsFor(
  rules: MatchingRules | null | undefined,
  side: LedgerSide,
): string[] | undefined {
  if (!rules) return undefined;
  const store = rules.matchingKeys ?? rules.manualKeys;
  const cols = side === LedgerSide.LEFT ? store?.left : store?.right;
  return cols && cols.length > 0 ? cols : undefined;
}

/**
 * Mapping de colonnes proposé par défaut à l'upload : si les Règles déclarent
 * une clé de rapprochement pour ce côté et que la colonne existe dans le
 * fichier, elle prime sur "Référence" — y compris sur l'heuristique
 * `guessMapping`, qui peut deviner une mauvaise colonne (ex. `reference_number`
 * au lieu de `transfer_id`, la vraie clé partagée). Reste modifiable ensuite
 * par l'utilisateur dans le formulaire de mapping.
 */
function withDefaultKeyMapping(
  mapping: ColumnMapping,
  headers: string[],
  keyColumns: string[] | undefined,
): ColumnMapping {
  if (!keyColumns || keyColumns.length === 0) return mapping;
  const lowerHeaders = new Set(headers.map((h) => h.toLowerCase()));
  const firstKeyCol = keyColumns.find((c) => lowerHeaders.has(c.toLowerCase()));
  return firstKeyCol ? { ...mapping, externalRef: firstKeyCol } : mapping;
}

@Injectable()
export class ImportService {
  private readonly logger = new Logger(ImportService.name);

  constructor(private readonly prisma: PrismaService) {}

  async createSource(campaignId: string, dto: CreateSourceDto) {
    await this.getCampaign(campaignId);
    return this.prisma.dataSource.create({
      data: {
        campaignId,
        kind: dto.kind,
        side: dto.side,
        label: dto.label,
        columnMapping: (dto.columnMapping ?? {}) as Prisma.InputJsonValue,
        config: (dto.config ?? {}) as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * Modifie une source existante : libellé, config de connexion (URL API,
   * requête SQL, credentials...) et mapping toujours autorisés — ils ne
   * s'appliquent qu'au PROCHAIN import, les lignes déjà chargées ne changent
   * pas rétroactivement. `side`/`kind` (structurants) ne sont acceptés que si
   * la source n'a encore AUCUNE ligne en base : les changer après coup
   * laisserait des LedgerEntry avec un side/kind qui ne correspond plus à la
   * source, une incohérence pour le rapprochement.
   */
  async updateSource(campaignId: string, sourceId: string, dto: UpdateSourceDto) {
    const source = await this.prisma.dataSource.findFirst({
      where: { id: sourceId, campaignId },
    });
    if (!source) throw new NotFoundException('Source introuvable.');

    if (dto.side !== undefined || dto.kind !== undefined) {
      const hasEntries = await this.prisma.ledgerEntry.count({
        where: { sourceId },
      });
      if (hasEntries > 0) {
        throw new BadRequestException(
          'Le côté et le type ne sont modifiables que sur une source sans données chargées. Supprimez les lignes existantes (ou créez une nouvelle source) pour changer ce paramètre.',
        );
      }
    }

    return this.prisma.dataSource.update({
      where: { id: sourceId },
      data: {
        ...(dto.label !== undefined ? { label: dto.label } : {}),
        ...(dto.kind !== undefined ? { kind: dto.kind } : {}),
        ...(dto.side !== undefined ? { side: dto.side } : {}),
        ...(dto.columnMapping !== undefined
          ? { columnMapping: dto.columnMapping as Prisma.InputJsonValue }
          : {}),
        ...(dto.config !== undefined
          ? { config: dto.config as Prisma.InputJsonValue }
          : {}),
      },
    });
  }

  async listSources(campaignId: string) {
    return this.prisma.dataSource.findMany({
      where: { campaignId },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Supprime une source et TOUT ce qui en dépend : lots d'import et lignes de
   * registre (cascade Prisma), résultats de rapprochement et écarts qui
   * référencaient ces lignes (purgés explicitement), et les contreparties
   * d'autres sources qui leur étaient appariées (remises en LOADED, à
   * re-rapprocher). Action destructrice — réservée à l'ADMIN (contrôleur).
   */
  async deleteSource(campaignId: string, sourceId: string) {
    const source = await this.prisma.dataSource.findFirst({
      where: { id: sourceId, campaignId },
    });
    if (!source) throw new NotFoundException('Source introuvable.');

    const entries = await this.prisma.ledgerEntry.findMany({
      where: { sourceId },
      select: { id: true },
    });
    const ids = entries.map((e) => e.id);

    // Contreparties (autres sources) appariées à des lignes de cette source.
    const idSet = new Set(ids);
    const counterpartIds = new Set<string>();
    if (ids.length > 0) {
      const linked = await this.prisma.matchResult.findMany({
        where: {
          campaignId,
          OR: [{ leftEntryId: { in: ids } }, { rightEntryId: { in: ids } }],
        },
        select: { leftEntryId: true, rightEntryId: true },
      });
      for (const r of linked) {
        for (const id of [r.leftEntryId, r.rightEntryId]) {
          if (id && !idSet.has(id)) counterpartIds.add(id);
        }
      }
    }

    await this.prisma.$transaction([
      ...(ids.length > 0
        ? [
            this.prisma.matchResult.deleteMany({
              where: {
                campaignId,
                OR: [{ leftEntryId: { in: ids } }, { rightEntryId: { in: ids } }],
              },
            }),
            this.prisma.campaignDiscrepancy.deleteMany({
              where: {
                campaignId,
                OR: [{ leftEntryId: { in: ids } }, { rightEntryId: { in: ids } }],
              },
            }),
            this.prisma.ledgerEntry.updateMany({
              where: { id: { in: [...counterpartIds] } },
              data: { status: LedgerStatus.LOADED },
            }),
          ]
        : []),
      // Cascade Prisma : batches + entries de la source suivent.
      this.prisma.dataSource.delete({ where: { id: sourceId } }),
    ]);

    return { deleted: true, removedEntries: ids.length };
  }

  /**
   * Historique des chargements d'une source : tous les lots (STAGED ou
   * COMMITTED), du plus récent au plus ancien. Rien n'est jamais supprimé —
   * permet de voir ce qui a déjà été chargé (date, statut, volumes, erreurs).
   */
  async listBatches(campaignId: string, sourceId: string) {
    const source = await this.prisma.dataSource.findFirst({
      where: { id: sourceId, campaignId },
    });
    if (!source) throw new NotFoundException('Source introuvable.');
    const batches = await this.prisma.importBatch.findMany({
      where: { sourceId, campaignId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        rowCount: true,
        errorCount: true,
        createdAt: true,
        report: true,
      },
    });
    // N'expose pas rawRows (volumineux, usage interne au remap) ; expose le
    // mapping et les en-têtes pour pouvoir rouvrir/modifier le mapping d'un lot.
    return batches.map((b) => {
      const report = (b.report ?? {}) as {
        mapping?: unknown;
        inserted?: number;
        skippedDuplicates?: number;
        headers?: string[];
      };
      return {
        id: b.id,
        status: b.status,
        rowCount: b.rowCount,
        errorCount: b.errorCount,
        inserted: report.inserted ?? b.rowCount - b.errorCount,
        skippedDuplicates: report.skippedDuplicates ?? 0,
        createdAt: b.createdAt,
        mapping: report.mapping ?? {},
        headers: report.headers ?? [],
      };
    });
  }

  /**
   * Upload d'un fichier vers une source : parse + normalise vers le canevas en
   * STAGING (ImportBatch + LedgerEntry STAGED). Ne charge pas définitivement.
   */
  async upload(
    campaignId: string,
    sourceId: string,
    file: Express.Multer.File,
    overrideMapping?: ColumnMapping,
  ) {
    const campaign = await this.getCampaign(campaignId);
    const source = await this.prisma.dataSource.findFirst({
      where: { id: sourceId, campaignId },
    });
    if (!source) throw new NotFoundException('Source introuvable.');
    if (!file) throw new BadRequestException('Fichier manquant.');

    const { headers, rows } = await parseRows(
      file.buffer,
      source.kind as SourceKind,
    );
    return this.stage(campaign, source, headers, rows, overrideMapping);
  }

  /**
   * Import depuis une source SQL ou API : fetch les lignes via le connecteur
   * (config de la source) puis staging vers le canevas. Pour l'API, si la
   * source a une planification avec fenêtre de dates, elle est calculée et
   * injectée dans l'appel (un seul appel HTTP, pas de pagination).
   *
   * En mode rattrapage progressif (`catchUpFrom` défini), quand le curseur a
   * déjà rejoint le présent, il n'y a rien à importer ce cycle-ci —
   * `caughtUp: true` le signale à l'appelant plutôt que de renvoyer un
   * import vide (qui aurait l'air d'un échec).
   */
  async importFromConnector(
    campaignId: string,
    sourceId: string,
  ): Promise<
    | (Awaited<ReturnType<ImportService['stage']>> & {
        windowUsed?: { from: string; to: string };
        caughtUp?: false;
      })
    | { caughtUp: true; windowUsed?: undefined }
  > {
    const campaign = await this.getCampaign(campaignId);
    const source = await this.prisma.dataSource.findFirst({
      where: { id: sourceId, campaignId },
    });
    if (!source) throw new NotFoundException('Source introuvable.');

    const config = (source.config ?? {}) as Record<string, unknown>;
    let result: { headers: string[]; rows: RawRow[] };
    let windowUsed: { from: string; to: string } | undefined;

    if (source.kind === SourceKind.SQL) {
      result = await fetchSql(config as unknown as SqlConfig);
    } else if (source.kind === SourceKind.API) {
      const schedule = (source.schedule ?? {}) as ScheduleConfig;
      const window = this.resolveApiWindow(schedule);
      if (window === 'caught-up') {
        return { caughtUp: true };
      }
      windowUsed = window;
      result = await fetchApi(config as unknown as ApiConfig, window);
    } else {
      throw new BadRequestException(
        'Cette source nécessite un upload de fichier (utilisez /upload).',
      );
    }
    const staged = await this.stage(campaign, source, result.headers, result.rows);
    return { ...staged, windowUsed, caughtUp: false };
  }

  /**
   * Détermine la fenêtre de dates à injecter dans l'appel API, selon le mode
   * configuré. `catchUpFrom` (rattrapage progressif) prime sur `windowMinutes`
   * (glissant) si les deux sont renseignés — un choix de configuration
   * incohérent, mais on ne bloque pas l'import pour autant.
   */
  private resolveApiWindow(
    schedule: ScheduleConfig,
  ): { from: string; to: string } | 'caught-up' | undefined {
    if (schedule.catchUpFrom) {
      const cursor = new Date(schedule.cursorFrom ?? schedule.catchUpFrom);
      const window = computeCatchUpWindow(cursor, schedule.catchUpBlockMinutes);
      return window ?? 'caught-up';
    }
    if (schedule.windowMinutes) {
      return computeWindow(schedule.windowMinutes);
    }
    return undefined;
  }

  /** Planification de l'auto-import d'une source SQL/API (ADMIN/ANALYST/SUPERVISOR). */
  async updateSchedule(
    campaignId: string,
    sourceId: string,
    schedule: ScheduleConfig,
  ) {
    const source = await this.prisma.dataSource.findFirst({
      where: { id: sourceId, campaignId },
    });
    if (!source) throw new NotFoundException('Source introuvable.');
    if (source.kind !== SourceKind.SQL && source.kind !== SourceKind.API) {
      throw new BadRequestException(
        'La planification ne concerne que les sources SQL/API.',
      );
    }
    return this.prisma.dataSource.update({
      where: { id: sourceId },
      data: { schedule: schedule as unknown as Prisma.InputJsonValue },
    });
  }

  /**
   * Auto-import planifié : parcourt les sources SQL/API dont la planification
   * est active et l'échéance dépassée (lastSyncAt + intervalMinutes), importe
   * chacune, et committe automatiquement si `autoCommit` et 0 erreur. Sinon
   * le lot reste en STAGED, à valider manuellement.
   */
  async runScheduledImports(
    campaignId?: string,
    force = false,
  ): Promise<{ processed: number; committed: number }> {
    const sources = await this.prisma.dataSource.findMany({
      where: {
        kind: { in: [SourceKind.SQL, SourceKind.API] },
        ...(campaignId ? { campaignId } : {}),
      },
    });
    let processed = 0;
    let committed = 0;
    const now = Date.now();

    for (const source of sources) {
      const schedule = (source.schedule ?? {}) as ScheduleConfig;
      if (!schedule.enabled || !schedule.intervalMinutes) continue;
      const due =
        force ||
        !source.lastSyncAt ||
        now - source.lastSyncAt.getTime() >= schedule.intervalMinutes * 60_000;
      if (!due) continue;

      try {
        const result = await this.importFromConnector(
          source.campaignId,
          source.id,
        );

        // Rattrapage déjà à jour : rien importé, mais ce n'est pas un échec
        // — le prochain cycle réévaluera si du temps a passé entre-temps.
        if (result.caughtUp) continue;

        processed++;
        const data: Prisma.DataSourceUpdateInput = { lastSyncAt: new Date() };
        // Le curseur n'avance que si l'import a réussi : en cas d'échec au
        // cycle suivant, on repartira du même point plutôt que de sauter la
        // période qui vient d'échouer.
        if (result.windowUsed && schedule.catchUpFrom) {
          data.schedule = {
            ...schedule,
            cursorFrom: result.windowUsed.to,
          } as unknown as Prisma.InputJsonValue;
        }
        await this.prisma.dataSource.update({
          where: { id: source.id },
          data,
        });
        if (schedule.autoCommit && result.errorCount === 0 && result.staged > 0) {
          await this.commit(source.campaignId, result.batchId);
          committed++;
        }
      } catch (e) {
        this.logger.warn(
          `Auto-import échoué pour la source ${source.id}: ${e instanceof Error ? e.message : e}`,
        );
      }
    }
    return { processed, committed };
  }

  /**
   * Vérifie toutes les minutes quelles sources planifiées sont dues (la
   * granularité minimale d'intervalle est donc la minute). Chaque source gère
   * sa propre échéance via lastSyncAt + intervalMinutes.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async scheduledImportsCron(): Promise<void> {
    try {
      const { processed, committed } = await this.runScheduledImports();
      if (processed > 0) {
        this.logger.log(
          `Auto-import planifié : ${processed} source(s) traitée(s), ${committed} validée(s) automatiquement.`,
        );
      }
    } catch (e) {
      this.logger.error(
        `Échec du cycle d'auto-import: ${e instanceof Error ? e.message : e}`,
      );
    }
  }

  /** Normalise + persiste en staging (commun upload/connecteur). */
  private async stage(
    campaign: { id: string; rules: unknown },
    source: { id: string; side: LedgerSide; columnMapping: unknown },
    headers: string[],
    rows: RawRow[],
    overrideMapping?: ColumnMapping,
  ) {
    const rules = campaign.rules as unknown as MatchingRules;
    const keyColumns = matchingKeyColumnsFor(rules, source.side);

    const stored = source.columnMapping as ColumnMapping | null;
    const explicitMapping =
      overrideMapping && Object.keys(overrideMapping).length > 0
        ? overrideMapping
        : stored && Object.keys(stored).length > 0
          ? stored
          : undefined;
    // La clé déclarée en Règles prime sur l'heuristique automatique
    // (guessMapping peut deviner une mauvaise colonne), mais jamais sur un
    // mapping déjà choisi explicitement par l'utilisateur (stocké ou fourni).
    const mapping =
      explicitMapping ??
      withDefaultKeyMapping(guessMapping(headers), headers, keyColumns);

    const stripPrefixes = rules?.stripPrefixes ?? [];
    const { valid: normalized, errors } = normalizeRows(rows, mapping, stripPrefixes, keyColumns);

    // Idempotence (RG-08/ENF-08) : une référence déjà chargée pour cette
    // source (tout lot confondu, quel que soit son statut) n'est pas
    // réinsérée — sinon un ré-upload ou un cycle d'auto-import qui revoit les
    // mêmes lignes (fenêtre glissante chevauchante) les dupliquerait dans le
    // registre à chaque passage.
    const existingRefs = new Set(
      (
        await this.prisma.ledgerEntry.findMany({
          where: { sourceId: source.id },
          select: { externalRef: true },
        })
      ).map((e) => e.externalRef),
    );
    const seenInBatch = new Set<string>();
    const valid: NormalizedEntry[] = [];
    let skippedDuplicates = 0;
    for (const e of normalized) {
      if (existingRefs.has(e.externalRef) || seenInBatch.has(e.externalRef)) {
        skippedDuplicates++;
        continue;
      }
      seenInBatch.add(e.externalRef);
      valid.push(e);
    }

    await this.prisma.dataSource.update({
      where: { id: source.id },
      data: { columnMapping: mapping as Prisma.InputJsonValue },
    });

    const batch = await this.prisma.importBatch.create({
      data: {
        campaignId: campaign.id,
        sourceId: source.id,
        status: ImportStatus.STAGED,
        rowCount: rows.length,
        errorCount: errors.length,
        report: {
          headers,
          mapping: mapping as unknown as Prisma.InputJsonValue,
          inserted: valid.length,
          skippedDuplicates,
          errors: errors.slice(0, 50),
          // Lignes brutes conservées pour permettre de corriger le mapping
          // (remap) même si le mapping deviné n'a validé aucune ligne. Bornée
          // pour éviter un JSON démesuré sur de très gros fichiers.
          rawRows: rows.length <= MAX_RAWROWS_STORED ? rows : undefined,
        } as Prisma.InputJsonValue,
      },
    });

    if (valid.length > 0) {
      await this.prisma.ledgerEntry.createMany({
        data: valid.map((e) => ({
          campaignId: campaign.id,
          sourceId: source.id,
          importBatchId: batch.id,
          side: source.side,
          externalRef: e.externalRef,
          matchingKey: e.matchingKey,
          amount: e.amount,
          currency: e.currency,
          valueDate: e.valueDate,
          category: e.category,
          paymentMethod: e.paymentMethod,
          counterparty: e.counterparty,
          label: e.label,
          status: LedgerStatus.STAGED,
          rawData: e.rawData as Prisma.InputJsonValue,
        })),
      });
    }

    await this.prisma.campaign.update({
      where: { id: campaign.id },
      data: { status: 'IMPORTING' },
    });

    return {
      batchId: batch.id,
      headers,
      mapping,
      totalRows: rows.length,
      staged: valid.length,
      skippedDuplicates,
      errorCount: errors.length,
      errors: errors.slice(0, 50),
    };
  }

  /**
   * Ré-applique un mapping de colonnes différent sur un lot, sans réupload :
   * on repart des `rawData` bruts conservés, on renormalise, puis on remplace
   * les lignes du lot (qui repassent en STAGED, à re-valider). Fonctionne aussi
   * sur un lot déjà chargé (COMMITTED) : ses anciennes lignes — même
   * rapprochées — sont supprimées, les résultats de rapprochement qui les
   * concernaient sont purgés et leurs contreparties d'autres lots remises en
   * LOADED (le rapprochement est alors à relancer).
   */
  async remap(campaignId: string, batchId: string, mapping: ColumnMapping) {
    const campaign = await this.getCampaign(campaignId);
    const batch = await this.prisma.importBatch.findFirst({
      where: { id: batchId, campaignId },
    });
    if (!batch) throw new NotFoundException('Lot introuvable.');
    const source = await this.prisma.dataSource.findFirst({
      where: { id: batch.sourceId, campaignId },
    });
    if (!source) throw new NotFoundException('Source introuvable.');

    const report = (batch.report ?? {}) as {
      headers?: string[];
      rawRows?: RawRow[];
    };
    const headers = report.headers ?? [];

    // Repart des lignes brutes conservées à l'upload (couvre le cas où le
    // mapping initial n'avait validé AUCUNE ligne, donc rien en LedgerEntry).
    // Fallback sur les rawData des lignes du lot (tout statut) pour les très
    // gros fichiers (rawRows non conservées au-delà de MAX_RAWROWS_STORED).
    let rows: RawRow[];
    if (report.rawRows) {
      rows = report.rawRows;
    } else {
      const existing = await this.prisma.ledgerEntry.findMany({
        where: { importBatchId: batchId },
        select: { rawData: true },
      });
      rows = existing.map((e) => e.rawData as RawRow);
    }

    const rules = campaign.rules as unknown as MatchingRules;
    const stripPrefixes = rules?.stripPrefixes ?? [];
    const keyColumns = matchingKeyColumnsFor(rules, source.side);
    const { valid: normalized, errors } = normalizeRows(rows, mapping, stripPrefixes, keyColumns);

    // Idempotence (RG-08/ENF-08) : exclut les références déjà présentes pour
    // cette source DANS UN AUTRE LOT (le lot courant est de toute façon
    // remplacé plus bas — ses propres lignes ne comptent pas comme doublon).
    const existingRefs = new Set(
      (
        await this.prisma.ledgerEntry.findMany({
          where: { sourceId: source.id, importBatchId: { not: batchId } },
          select: { externalRef: true },
        })
      ).map((e) => e.externalRef),
    );
    const seenInBatch = new Set<string>();
    const valid: NormalizedEntry[] = [];
    let skippedDuplicates = 0;
    for (const e of normalized) {
      if (existingRefs.has(e.externalRef) || seenInBatch.has(e.externalRef)) {
        skippedDuplicates++;
        continue;
      }
      seenInBatch.add(e.externalRef);
      valid.push(e);
    }

    // Lignes actuelles du lot (à remplacer) + leurs contreparties appariées
    // dans d'autres lots : ces contreparties doivent être « dé-rapprochées »
    // (repassées en LOADED) puisque leur match va disparaître.
    const oldEntries = await this.prisma.ledgerEntry.findMany({
      where: { importBatchId: batchId },
      select: { id: true },
    });
    const oldIds = oldEntries.map((e) => e.id);

    const linkedResults = oldIds.length
      ? await this.prisma.matchResult.findMany({
          where: {
            campaignId,
            OR: [
              { leftEntryId: { in: oldIds } },
              { rightEntryId: { in: oldIds } },
            ],
          },
          select: { id: true, leftEntryId: true, rightEntryId: true },
        })
      : [];
    // Contreparties (hors lot courant) à remettre en LOADED.
    const oldIdSet = new Set(oldIds);
    const counterpartIds = new Set<string>();
    for (const r of linkedResults) {
      for (const id of [r.leftEntryId, r.rightEntryId]) {
        if (id && !oldIdSet.has(id)) counterpartIds.add(id);
      }
    }

    await this.prisma.$transaction([
      // Purge les résultats de rapprochement et écarts touchant le lot.
      this.prisma.matchResult.deleteMany({
        where: {
          campaignId,
          OR: [
            { leftEntryId: { in: oldIds } },
            { rightEntryId: { in: oldIds } },
          ],
        },
      }),
      this.prisma.campaignDiscrepancy.deleteMany({
        where: {
          campaignId,
          OR: [
            { leftEntryId: { in: oldIds } },
            { rightEntryId: { in: oldIds } },
          ],
        },
      }),
      // Contreparties d'autres lots : retour en LOADED (à re-rapprocher).
      this.prisma.ledgerEntry.updateMany({
        where: { id: { in: [...counterpartIds] } },
        data: { status: LedgerStatus.LOADED },
      }),
      // Remplace les lignes du lot.
      this.prisma.ledgerEntry.deleteMany({
        where: { importBatchId: batchId },
      }),
      this.prisma.dataSource.update({
        where: { id: source.id },
        data: { columnMapping: mapping as Prisma.InputJsonValue },
      }),
      this.prisma.importBatch.update({
        where: { id: batchId },
        data: {
          status: ImportStatus.STAGED,
          rowCount: rows.length,
          errorCount: errors.length,
          report: {
            headers,
            mapping: mapping as unknown as Prisma.InputJsonValue,
            inserted: valid.length,
            skippedDuplicates,
            errors: errors.slice(0, 50),
            rawRows: rows.length <= MAX_RAWROWS_STORED ? rows : undefined,
          } as Prisma.InputJsonValue,
        },
      }),
      ...(valid.length > 0
        ? [
            this.prisma.ledgerEntry.createMany({
              data: valid.map((e) => ({
                campaignId: campaign.id,
                sourceId: source.id,
                importBatchId: batchId,
                side: source.side,
                externalRef: e.externalRef,
                matchingKey: e.matchingKey,
                amount: e.amount,
                currency: e.currency,
                valueDate: e.valueDate,
                category: e.category,
                paymentMethod: e.paymentMethod,
                counterparty: e.counterparty,
                label: e.label,
                status: LedgerStatus.STAGED,
                rawData: e.rawData as Prisma.InputJsonValue,
              })),
            }),
          ]
        : []),
    ]);

    return {
      batchId,
      headers,
      mapping,
      totalRows: rows.length,
      staged: valid.length,
      skippedDuplicates,
      errorCount: errors.length,
      errors: errors.slice(0, 50),
    };
  }

  /** Aperçu des lignes en staging d'un lot. */
  async preview(campaignId: string, batchId: string, limit = 50) {
    const batch = await this.prisma.importBatch.findFirst({
      where: { id: batchId, campaignId },
    });
    if (!batch) throw new NotFoundException('Lot introuvable.');
    const entries = await this.prisma.ledgerEntry.findMany({
      where: { importBatchId: batchId, status: LedgerStatus.STAGED },
      take: Math.min(limit, 200),
      orderBy: { valueDate: 'asc' },
    });
    return { batch, entries };
  }

  /** Chargement définitif : STAGED -> LOADED. */
  async commit(campaignId: string, batchId: string) {
    const batch = await this.prisma.importBatch.findFirst({
      where: { id: batchId, campaignId },
    });
    if (!batch) throw new NotFoundException('Lot introuvable.');
    if (batch.status === ImportStatus.COMMITTED) {
      throw new BadRequestException('Lot déjà chargé.');
    }

    const updated = await this.prisma.ledgerEntry.updateMany({
      where: { importBatchId: batchId, status: LedgerStatus.STAGED },
      data: { status: LedgerStatus.LOADED },
    });
    await this.prisma.importBatch.update({
      where: { id: batchId },
      data: { status: ImportStatus.COMMITTED },
    });
    await this.prisma.campaign.update({
      where: { id: campaignId },
      data: { status: 'READY' },
    });

    return { committed: updated.count };
  }

  /** Lignes du registre chargées (LOADED+), par côté. */
  async listEntries(campaignId: string) {
    const [left, right] = await Promise.all([
      this.prisma.ledgerEntry.count({
        where: { campaignId, side: 'LEFT', status: { not: LedgerStatus.STAGED } },
      }),
      this.prisma.ledgerEntry.count({
        where: { campaignId, side: 'RIGHT', status: { not: LedgerStatus.STAGED } },
      }),
    ]);
    return { left, right };
  }

  private async getCampaign(id: string) {
    const c = await this.prisma.campaign.findUnique({ where: { id } });
    if (!c) throw new NotFoundException(`Campagne ${id} introuvable.`);
    return c;
  }
}
