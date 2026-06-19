import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuditService } from './audit.service';
import { Roles } from '../../common/decorators/roles.decorator';

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  /** Consultation de la piste d'audit (SUPERVISOR/ADMIN uniquement, §7). */
  @Roles(Role.SUPERVISOR, Role.ADMIN)
  @Get()
  list(@Query('limit') limit?: string) {
    return this.audit.list(limit ? Number(limit) : 100);
  }
}
