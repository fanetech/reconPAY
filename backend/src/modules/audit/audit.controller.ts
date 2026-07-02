import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuditService } from './audit.service';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  /** Piste d'audit de la structure (SUPERVISOR/ADMIN uniquement, §7). */
  @Roles(Role.SUPERVISOR, Role.ADMIN)
  @Get()
  list(@CurrentUser() user: AuthUser, @Query('limit') limit?: string) {
    return this.audit.list(user.organizationId, limit ? Number(limit) : 100);
  }
}
