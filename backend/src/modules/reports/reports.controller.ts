import { Controller, Get, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { Role } from '@prisma/client';
import { ReportsService } from './reports.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audit } from '../../common/decorators/audit.decorator';

@Controller('reports')
export class ReportsController {
  constructor(private readonly service: ReportsService) {}

  /** Rapport quotidien Excel — rapport standard (tous les rôles, §7). */
  @Audit('REPORT_DAILY_EXCEL', 'Report')
  @Get('daily.xlsx')
  async dailyExcel(@Query('date') date: string, @Res() res: Response) {
    const buffer = await this.service.dailyExcel(date);
    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="reconciliation-quotidien.xlsx"',
    });
    res.send(buffer);
  }

  /**
   * Rapport quotidien PDF. Marqué "réglementaire" → restriction SUPERVISOR/ADMIN
   * (§7 — rapports réglementaires).
   */
  @Roles(Role.SUPERVISOR, Role.ADMIN)
  @Audit('REPORT_DAILY_PDF', 'Report')
  @Get('daily.pdf')
  async dailyPdf(@Query('date') date: string, @Res() res: Response) {
    const buffer = await this.service.dailyPdf(date);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="reconciliation-quotidien.pdf"',
    });
    res.send(buffer);
  }
}
