import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { ReconciliationService } from './reconciliation.service';
import { TransactionQueryDto } from './dto/transaction-query.dto';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audit } from '../../common/decorators/audit.decorator';

@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly service: ReconciliationService) {}

  /** Lance une réconciliation déterministe sur les enregistrements PENDING. */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('RECONCILIATION_RUN', 'ReconciliationSession')
  @Post('run')
  run(@Body('triggeredBy') triggeredBy?: string) {
    return this.service.run(triggeredBy ?? 'system');
  }

  @Get('sessions')
  listSessions() {
    return this.service.listSessions();
  }

  @Get('sessions/:id')
  getSession(@Param('id') id: string) {
    return this.service.getSession(id);
  }

  @Get('transactions')
  listTransactions(@Query() query: TransactionQueryDto) {
    return this.service.listTransactions(query);
  }

  @Get('discrepancies')
  listDiscrepancies() {
    return this.service.listDiscrepancies();
  }

  @Get('stats')
  getStats() {
    return this.service.getStats();
  }

  @Get('reference-data')
  getReferenceData() {
    return this.service.getReferenceData();
  }
}
