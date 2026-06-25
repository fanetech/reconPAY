import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ImportStatus,
  LedgerSide,
  LedgerStatus,
  Prisma,
  SourceKind,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateSourceDto, ColumnMapping } from './dto/source.dto';
import {
  guessMapping,
  normalizeRows,
  parseRows,
  RawRow,
} from './import/normalize';
import {
  ApiConfig,
  fetchApi,
  fetchSql,
  SqlConfig,
} from './import/connectors';
import { MatchingRules } from './rules/default-rules';

@Injectable()
export class ImportService {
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

  async listSources(campaignId: string) {
    return this.prisma.dataSource.findMany({
      where: { campaignId },
      orderBy: { createdAt: 'asc' },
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
   * (config de la source) puis staging vers le canevas.
   */
  async importFromConnector(campaignId: string, sourceId: string) {
    const campaign = await this.getCampaign(campaignId);
    const source = await this.prisma.dataSource.findFirst({
      where: { id: sourceId, campaignId },
    });
    if (!source) throw new NotFoundException('Source introuvable.');

    const config = (source.config ?? {}) as Record<string, unknown>;
    let result: { headers: string[]; rows: RawRow[] };
    if (source.kind === SourceKind.SQL) {
      result = await fetchSql(config as unknown as SqlConfig);
    } else if (source.kind === SourceKind.API) {
      result = await fetchApi(config as unknown as ApiConfig);
    } else {
      throw new BadRequestException(
        'Cette source nécessite un upload de fichier (utilisez /upload).',
      );
    }
    return this.stage(campaign, source, result.headers, result.rows);
  }

  /** Normalise + persiste en staging (commun upload/connecteur). */
  private async stage(
    campaign: { id: string; rules: unknown },
    source: { id: string; side: LedgerSide; columnMapping: unknown },
    headers: string[],
    rows: RawRow[],
    overrideMapping?: ColumnMapping,
  ) {
    const stored = source.columnMapping as ColumnMapping | null;
    const mapping: ColumnMapping =
      overrideMapping && Object.keys(overrideMapping).length > 0
        ? overrideMapping
        : stored && Object.keys(stored).length > 0
          ? stored
          : guessMapping(headers);

    const rules = campaign.rules as unknown as MatchingRules;
    const stripPrefixes = rules?.stripPrefixes ?? [];
    const { valid, errors } = normalizeRows(rows, mapping, stripPrefixes);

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
          errors: errors.slice(0, 50),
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
