import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuditService } from './audit.service';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

function parseDate(value: string | undefined, endOfDay: boolean): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value);
  if (Number.isNaN(d.getTime())) {
    throw new BadRequestException(`Date invalide : ${value}`);
  }
  if (endOfDay && value.length === 10) d.setUTCHours(23, 59, 59, 999);
  return d;
}

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  /**
   * Piste d'audit de la structure (SUPERVISOR/ADMIN uniquement, §7),
   * filtrable par rôle, utilisateur, action et période.
   */
  @Roles(Role.SUPERVISOR, Role.ADMIN)
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('role') role?: string,
    @Query('userId') userId?: string,
    @Query('action') action?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    if (role && !(Object.values(Role) as string[]).includes(role)) {
      throw new BadRequestException(`Rôle inconnu : ${role}`);
    }
    return this.audit.list(user.organizationId, {
      role: role as Role | undefined,
      userId: userId || undefined,
      action: action || undefined,
      from: parseDate(from, false),
      to: parseDate(to, true),
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  /** Utilisateurs et actions disponibles pour alimenter les filtres. */
  @Roles(Role.SUPERVISOR, Role.ADMIN)
  @Get('filters')
  filters(@CurrentUser() user: AuthUser) {
    return this.audit.filterOptions(user.organizationId);
  }
}
