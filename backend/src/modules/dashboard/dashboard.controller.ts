import { Controller, Get } from '@nestjs/common';
import { DashboardService } from './dashboard.service';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly service: DashboardService) {}

  // Tous les rôles authentifiés (§7) — données de la structure uniquement.
  @Get('summary')
  getSummary(@CurrentUser() user: AuthUser) {
    return this.service.getSummary(user.organizationId);
  }
}
