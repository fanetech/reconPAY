import { Controller, Get, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { NotificationLogService } from './notification-log.service';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

/** Historique des notifications envoyées (SUPERVISOR/ADMIN uniquement). */
@Roles(Role.SUPERVISOR, Role.ADMIN)
@Controller('notifications')
export class NotificationLogController {
  constructor(private readonly service: NotificationLogService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('campaignId') campaignId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.list(
      user.organizationId,
      campaignId || undefined,
      limit ? Number(limit) : 100,
    );
  }

  /** Campagnes ayant un historique, pour le filtre de l'écran. */
  @Get('campaigns')
  campaigns(@CurrentUser() user: AuthUser) {
    return this.service.listCampaigns(user.organizationId);
  }
}
