import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ChannelCode, PartnerType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { parseCsv } from './parsing/csv.util';
import { ConnectorRegistry } from './connectors/connector.registry';
import { IngestionReport } from './dto/ingest.dto';
import {
  NormalizedSettlement,
  NormalizedTransaction,
  RowError,
} from './connectors/connector.types';

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly connectors: ConnectorRegistry,
  ) {}

  // ───────────────────────── Transactions ─────────────────────────

  async ingestTransactions(
    file: Express.Multer.File,
    format: string,
  ): Promise<IngestionReport> {
    const rows = parseCsv(file.buffer);
    const connector = this.connectors.getTransactionConnector(format);
    const { valid, errors } = connector.normalize(rows);

    const channelMap = await this.loadChannelMap();
    const partnerMap = await this.loadPartnerMap();

    let inserted = 0;
    let skippedDuplicates = 0;
    const rowErrors: RowError[] = [...errors];

    for (let i = 0; i < valid.length; i++) {
      const tx = valid[i];
      const channelId = channelMap.get(tx.channelCode);
      if (!channelId) {
        rowErrors.push({
          line: i + 2,
          reason: `canal inconnu: "${tx.channelCode}"`,
        });
        continue;
      }
      const partnerId = tx.partnerCode
        ? partnerMap.get(tx.partnerCode.toUpperCase())
        : undefined;
      const merchantId = tx.merchantExternalId
        ? await this.resolveMerchant(tx.merchantExternalId, tx.channelCode)
        : undefined;

      // Idempotence (ENF-08) : clé naturelle (externalRef, channelId).
      const existing = await this.prisma.transaction.findUnique({
        where: {
          externalRef_channelId: {
            externalRef: tx.externalRef,
            channelId,
          },
        },
        select: { id: true },
      });
      if (existing) {
        skippedDuplicates++;
        continue;
      }

      await this.prisma.transaction.create({
        data: {
          externalRef: tx.externalRef,
          amount: tx.amount,
          currency: tx.currency,
          channelId,
          merchantId: merchantId ?? null,
          partnerId: partnerId ?? null,
          status: tx.status,
          transactionDate: tx.transactionDate,
        },
      });
      inserted++;
    }

    return this.buildReport(file, format, rows.length, inserted, skippedDuplicates, rowErrors);
  }

  // ───────────────────────── Settlements ─────────────────────────

  async ingestSettlements(
    file: Express.Multer.File,
    format: string,
  ): Promise<IngestionReport> {
    const rows = parseCsv(file.buffer);
    const connector = this.connectors.getSettlementConnector(format);
    const { valid, errors } = connector.normalize(rows);

    const channelMap = await this.loadChannelMap();
    const partnerMap = await this.loadPartnerMap();

    let inserted = 0;
    let skippedDuplicates = 0;
    const rowErrors: RowError[] = [...errors];

    for (let i = 0; i < valid.length; i++) {
      const st = valid[i];
      const channelId = channelMap.get(st.channelCode);
      const partnerId = partnerMap.get(st.partnerCode.toUpperCase());
      if (!channelId) {
        rowErrors.push({ line: i + 2, reason: `canal inconnu: "${st.channelCode}"` });
        continue;
      }
      if (!partnerId) {
        rowErrors.push({ line: i + 2, reason: `partenaire inconnu: "${st.partnerCode}"` });
        continue;
      }

      // Idempotence : clé naturelle (partnerRef, partnerId).
      const existing = await this.prisma.settlementRecord.findUnique({
        where: {
          partnerRef_partnerId: { partnerRef: st.partnerRef, partnerId },
        },
        select: { id: true },
      });
      if (existing) {
        skippedDuplicates++;
        continue;
      }

      await this.prisma.settlementRecord.create({
        data: {
          partnerRef: st.partnerRef,
          amount: st.amount,
          netAmount: st.netAmount,
          fees: st.fees,
          currency: st.currency,
          partnerId,
          channelId,
          settlementDate: st.settlementDate,
        },
      });
      inserted++;
    }

    return this.buildReport(file, format, rows.length, inserted, skippedDuplicates, rowErrors);
  }

  // ───────────────────────── Helpers ─────────────────────────

  private async loadChannelMap(): Promise<Map<string, string>> {
    const channels = await this.prisma.channel.findMany({
      select: { id: true, code: true },
    });
    return new Map(channels.map((c) => [c.code as string, c.id]));
  }

  private async loadPartnerMap(): Promise<Map<string, string>> {
    const partners = await this.prisma.partner.findMany({
      select: { id: true, code: true },
    });
    return new Map(partners.map((p) => [p.code.toUpperCase(), p.id]));
  }

  /**
   * Résout (ou crée) un marchand par son externalId. Les marchands non
   * référencés sont créés à la volée pour ne pas perdre de transactions.
   */
  private async resolveMerchant(
    externalId: string,
    channelCode: string,
  ): Promise<string> {
    const merchant = await this.prisma.merchant.upsert({
      where: { externalId },
      update: {},
      create: {
        externalId,
        name: externalId,
        channelIds: [channelCode],
      },
      select: { id: true },
    });
    return merchant.id;
  }

  private buildReport(
    file: Express.Multer.File,
    format: string,
    totalRows: number,
    inserted: number,
    skippedDuplicates: number,
    errors: RowError[],
  ): IngestionReport {
    this.logger.log(
      `Ingestion ${file.originalname} (${format}): ${inserted} insérés, ${skippedDuplicates} doublons, ${errors.length} erreurs`,
    );
    return {
      fileName: file.originalname,
      format,
      totalRows,
      inserted,
      skippedDuplicates,
      invalidRows: errors.length,
      // On limite la verbosité du rapport renvoyé.
      errors: errors.slice(0, 50).map((e) => ({ line: e.line, reason: e.reason })),
    };
  }
}
