import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { DiscrepancyStatus, DiscrepancyType, Role } from '@prisma/client';
import { DiscrepancyService } from './discrepancy.service';
import {
  CommentDto,
  QualifyDiscrepancyDto,
  ResolveDiscrepancyDto,
} from './dto/discrepancy.dto';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audit } from '../../common/decorators/audit.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

@Controller('discrepancies')
export class DiscrepancyController {
  constructor(private readonly service: DiscrepancyService) {}

  // Lecture : tous les rôles authentifiés (§7 — consulter résultats).
  @Get()
  list(
    @Query('status') status?: DiscrepancyStatus,
    @Query('type') type?: DiscrepancyType,
  ) {
    return this.service.list(status, type);
  }

  @Roles(Role.SUPERVISOR)
  @Get('to-validate')
  listToValidate() {
    return this.service.listToValidate();
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.service.get(id);
  }

  // Qualifier/traiter : ANALYST + SUPERVISOR (pas ADMIN, §7).
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('DISCREPANCY_QUALIFY', 'Discrepancy')
  @Patch(':id/qualify')
  qualify(
    @Param('id') id: string,
    @Body() dto: QualifyDiscrepancyDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.qualify(id, dto.type, dto.comment, user);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('DISCREPANCY_RESOLVE', 'Discrepancy')
  @Patch(':id/resolve')
  resolve(
    @Param('id') id: string,
    @Body() dto: ResolveDiscrepancyDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.resolve(id, dto.status, dto.comment, user);
  }

  // Valider un ajustement financier : SUPERVISOR uniquement (§7, RG-06/07).
  @Roles(Role.SUPERVISOR)
  @Audit('DISCREPANCY_VALIDATE', 'Discrepancy')
  @Post(':id/validate')
  validate(
    @Param('id') id: string,
    @Body('approve') approve: boolean,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.validateAdjustment(id, approve !== false, user);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('DISCREPANCY_ESCALATE', 'Discrepancy')
  @Post(':id/escalate')
  escalate(
    @Param('id') id: string,
    @Body() dto: CommentDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.escalate(id, dto.comment, user);
  }
}
