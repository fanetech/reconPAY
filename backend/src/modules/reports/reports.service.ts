import { Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import PdfPrinter from 'pdfmake';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import { PrismaService } from '../../prisma/prisma.service';

// Polices standard intégrées (pas de fichier externe requis).
const fonts = {
  Helvetica: {
    normal: 'Helvetica',
    bold: 'Helvetica-Bold',
    italics: 'Helvetica-Oblique',
    bolditalics: 'Helvetica-BoldOblique',
  },
};

interface DailyReportData {
  date: string;
  totalTransactions: number;
  matched: number;
  discrepancy: number;
  matchRate: number;
  totalAmount: bigint;
  discrepancyByType: Array<{ type: string; count: number }>;
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Collecte les données du rapport quotidien de réconciliation. */
  private async collectDaily(
    organizationId: string,
    dateStr?: string,
  ): Promise<DailyReportData> {
    const day = dateStr ? new Date(dateStr) : new Date();
    const start = new Date(
      Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()),
    );
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    const range = { gte: start, lt: end };

    // Agrégation sur le canevas (LedgerEntry LEFT) par date de valeur.
    const baseWhere = {
      side: 'LEFT' as const,
      valueDate: range,
      campaign: { organizationId },
    };
    const [total, matched, discrepancy, agg, discByType] = await Promise.all([
      this.prisma.ledgerEntry.count({
        where: { ...baseWhere, status: { not: 'STAGED' } },
      }),
      this.prisma.ledgerEntry.count({
        where: { ...baseWhere, status: 'MATCHED' },
      }),
      this.prisma.ledgerEntry.count({
        where: { ...baseWhere, status: 'DISCREPANCY' },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: { ...baseWhere, status: { not: 'STAGED' } },
        _sum: { amount: true },
      }),
      this.prisma.campaignDiscrepancy.groupBy({
        by: ['type'],
        where: { campaign: { organizationId } },
        _count: true,
      }),
    ]);

    return {
      date: start.toISOString().slice(0, 10),
      totalTransactions: total,
      matched,
      discrepancy,
      matchRate: total > 0 ? matched / total : 0,
      totalAmount: agg._sum.amount ?? 0n,
      discrepancyByType: discByType.map((d) => ({
        type: d.type,
        count: d._count,
      })),
    };
  }

  /** Rapport quotidien au format Excel (exceljs). */
  async dailyExcel(organizationId: string, dateStr?: string): Promise<Buffer> {
    const data = await this.collectDaily(organizationId, dateStr);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Plateforme de réconciliation';
    const ws = wb.addWorksheet('Réconciliation');

    ws.addRow(['Rapport quotidien de réconciliation']);
    ws.addRow(['Date', data.date]);
    ws.addRow([]);
    ws.addRow(['Indicateur', 'Valeur']);
    ws.addRow(['Transactions', data.totalTransactions]);
    ws.addRow(['Rapprochées', data.matched]);
    ws.addRow(['Écarts', data.discrepancy]);
    ws.addRow(['Taux de matching', `${(data.matchRate * 100).toFixed(1)} %`]);
    ws.addRow(['Montant total (FCFA)', Number(data.totalAmount)]);
    ws.addRow([]);
    ws.addRow(['Écarts par type', '']);
    data.discrepancyByType.forEach((d) => ws.addRow([d.type, d.count]));

    ws.getRow(1).font = { bold: true, size: 14 };
    ws.getRow(4).font = { bold: true };
    ws.columns.forEach((c) => (c.width = 28));

    const buffer = await wb.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  /** Rapport quotidien au format PDF (pdfmake). */
  async dailyPdf(organizationId: string, dateStr?: string): Promise<Buffer> {
    const data = await this.collectDaily(organizationId, dateStr);
    const printer = new PdfPrinter(fonts);

    const docDef: TDocumentDefinitions = {
      defaultStyle: { font: 'Helvetica' },
      content: [
        { text: 'Rapport quotidien de réconciliation', style: 'header' },
        { text: `Date : ${data.date}`, margin: [0, 0, 0, 12] },
        {
          table: {
            widths: ['*', 'auto'],
            body: [
              [
                { text: 'Indicateur', bold: true },
                { text: 'Valeur', bold: true },
              ],
              ['Transactions', String(data.totalTransactions)],
              ['Rapprochées', String(data.matched)],
              ['Écarts', String(data.discrepancy)],
              ['Taux de matching', `${(data.matchRate * 100).toFixed(1)} %`],
              [
                'Montant total (FCFA)',
                Number(data.totalAmount).toLocaleString('fr-FR'),
              ],
            ],
          },
          margin: [0, 0, 0, 16],
        },
        { text: 'Écarts par type', style: 'subheader' },
        {
          ul: data.discrepancyByType.map((d) => `${d.type} : ${d.count}`),
        },
      ],
      styles: {
        header: { fontSize: 18, bold: true, margin: [0, 0, 0, 8] },
        subheader: { fontSize: 14, bold: true, margin: [0, 8, 0, 4] },
      },
    };

    return new Promise<Buffer>((resolve, reject) => {
      const doc = printer.createPdfKitDocument(docDef);
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.end();
    });
  }
}
