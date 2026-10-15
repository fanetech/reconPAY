import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CampaignType, Role } from '@prisma/client';
import { CampaignService } from './campaign.service';
import {
  CreateCampaignDto,
  UpdateCampaignDto,
  UpdateRulesDto,
} from './dto/campaign.dto';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audit } from '../../common/decorators/audit.decorator';
import {
  AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';

@Controller('campaigns')
export class CampaignController {
  constructor(private readonly service: CampaignService) {}

  // Lecture : tous les rôles authentifiés, campagnes de la structure seule.
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.service.list(user.organizationId);
  }

  // Règles par défaut d'un type (pour la création côté front).
  @Get('default-rules')
  defaultRules(@Query('type') type: CampaignType) {
    return this.service.defaultRules(type);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.service.get(id, user.organizationId);
  }

  // Création/édition : opérateurs (analyste/superviseur), pas l'admin (§7).
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_CREATE', 'Campaign')
  @Post()
  create(@Body() dto: CreateCampaignDto, @CurrentUser() user: AuthUser) {
    return this.service.create(dto, user);
  }

  // Édition des informations de base (nom, catégorie, période) — le type
  // reste fixe après création.
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_UPDATE', 'Campaign')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateCampaignDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.update(id, user.organizationId, dto);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_UPDATE_RULES', 'Campaign')
  @Patch(':id/rules')
  updateRules(
    @Param('id') id: string,
    @Body() dto: UpdateRulesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.service.updateRules(id, user.organizationId, dto.rules);
  }
}
