import { Controller, Get } from '@nestjs/common';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly service: DashboardService) {}

  // Tous les rôles authentifiés (§7 — consulter tableau de bord).
  @Get('summary')
  getSummary() {
    return this.service.getSummary();
  }
}
