import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
  UseGuards,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Role } from '@prisma/client';
import { ImportService, ScheduleConfig } from './import.service';
import { CreateSourceDto, UpdateSourceDto, ColumnMapping } from './dto/source.dto';
import { PartnerSettlementService } from './partner-settlement.service';
import { CreateSettlementReceiptDto } from './dto/settlement-receipt.dto';
import { Roles } from '../../common/decorators/roles.decorator';
import { Audit } from '../../common/decorators/audit.decorator';
import { CampaignOwnershipGuard } from '../../common/guards/campaign-ownership.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';

@UseGuards(CampaignOwnershipGuard)
@Controller('campaigns/:campaignId')
export class ImportController {
  constructor(
    private readonly service: ImportService,
    private readonly settlements: PartnerSettlementService,
  ) {}

  @Get('sources')
  listSources(@Param('campaignId') campaignId: string) {
    return this.service.listSources(campaignId);
  }

  /** Solde (dû/versé/reste/retard) de tous les partenaires (sources RIGHT) de la campagne. */
  @Get('settlements/balances')
  listBalances(@Param('campaignId') campaignId: string) {
    return this.settlements.listBalances(campaignId);
  }

  /**
   * Résumé global des versements de la campagne : totaux (tous
   * partenaires/canaux confondus) + ventilation par canal.
   */
  @Get('settlements/summary')
  async settlementsSummary(@Param('campaignId') campaignId: string) {
    const [totals, byCategory] = await Promise.all([
      this.settlements.campaignTotals(campaignId),
      this.settlements.listByCategory(campaignId),
    ]);
    return { totals, byCategory };
  }

  /**
   * Suppression d'une source (et de tous ses lots/lignes/rapprochements).
   * Action destructrice réservée à l'ADMIN de la structure.
   */
  @Roles(Role.ADMIN)
  @Audit('CAMPAIGN_DELETE_SOURCE', 'DataSource')
  @Delete('sources/:sourceId')
  deleteSource(
    @Param('campaignId') campaignId: string,
    @Param('sourceId') sourceId: string,
  ) {
    return this.service.deleteSource(campaignId, sourceId);
  }

  /** Historique des chargements (lots) d'une source, du plus récent au plus ancien. */
  @Get('sources/:sourceId/batches')
  listBatches(
    @Param('campaignId') campaignId: string,
    @Param('sourceId') sourceId: string,
  ) {
    return this.service.listBatches(campaignId, sourceId);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_ADD_SOURCE', 'DataSource')
  @Post('sources')
  createSource(
    @Param('campaignId') campaignId: string,
    @Body() dto: CreateSourceDto,
  ) {
    return this.service.createSource(campaignId, dto);
  }

  /**
   * Modification d'une source existante (libellé, config de connexion,
   * mapping). Côté/type modifiables uniquement si aucune ligne n'est encore
   * chargée (garde appliquée dans ImportService.updateSource).
   */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_UPDATE_SOURCE', 'DataSource')
  @Patch('sources/:sourceId')
  updateSource(
    @Param('campaignId') campaignId: string,
    @Param('sourceId') sourceId: string,
    @Body() dto: UpdateSourceDto,
  ) {
    return this.service.updateSource(campaignId, sourceId, dto);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_UPLOAD', 'ImportBatch')
  @Post('sources/:sourceId/upload')
  @UseInterceptors(FileInterceptor('file'))
  upload(
    @Param('campaignId') campaignId: string,
    @Param('sourceId') sourceId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('mapping') mappingRaw?: string,
  ) {
    if (!file) throw new BadRequestException('Fichier CSV/Excel manquant.');
    let mapping: ColumnMapping | undefined;
    if (mappingRaw) {
      try {
        mapping = JSON.parse(mappingRaw);
      } catch {
        throw new BadRequestException('mapping JSON invalide.');
      }
    }
    return this.service.upload(campaignId, sourceId, file, mapping);
  }

  // Import depuis une source SQL/API (pas de fichier).
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_IMPORT_CONNECTOR', 'ImportBatch')
  @Post('sources/:sourceId/import')
  importConnector(
    @Param('campaignId') campaignId: string,
    @Param('sourceId') sourceId: string,
  ) {
    return this.service.importFromConnector(campaignId, sourceId);
  }

  /**
   * Planification de l'auto-import (SQL/API) : intervalle de rappel, fenêtre
   * de dates glissante à injecter dans l'appel, auto-validation.
   */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_SCHEDULE_SOURCE', 'DataSource')
  @Patch('sources/:sourceId/schedule')
  updateSchedule(
    @Param('campaignId') campaignId: string,
    @Param('sourceId') sourceId: string,
    @Body() schedule: ScheduleConfig,
  ) {
    return this.service.updateSchedule(campaignId, sourceId, schedule);
  }

  /**
   * Force un cycle d'auto-import immédiat pour les sources planifiées de
   * cette campagne (sans attendre l'échéance) — pratique pour tester une
   * planification ou synchroniser à la demande.
   */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_RUN_SCHEDULE', 'DataSource')
  @Post('sources/run-scheduled')
  runScheduled(@Param('campaignId') campaignId: string) {
    return this.service.runScheduledImports(campaignId, true);
  }

  // Corrige le mapping colonne→champ d'un lot déjà en staging, sans réupload
  // (renormalise à partir des rawData conservés). Aide au diagnostic du
  // mauvais matching quand l'heuristique automatique s'est trompée de champ.
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_REMAP_BATCH', 'ImportBatch')
  @Patch('batches/:batchId/mapping')
  remap(
    @Param('campaignId') campaignId: string,
    @Param('batchId') batchId: string,
    @Body('mapping') mapping: ColumnMapping,
  ) {
    if (!mapping || typeof mapping !== 'object') {
      throw new BadRequestException('mapping requis.');
    }
    return this.service.remap(campaignId, batchId, mapping);
  }

  @Get('batches/:batchId/preview')
  preview(
    @Param('campaignId') campaignId: string,
    @Param('batchId') batchId: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.preview(campaignId, batchId, limit ? Number(limit) : 50);
  }

  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_COMMIT_BATCH', 'ImportBatch')
  @Post('batches/:batchId/commit')
  commit(
    @Param('campaignId') campaignId: string,
    @Param('batchId') batchId: string,
  ) {
    return this.service.commit(campaignId, batchId);
  }

  @Get('entries/summary')
  entriesSummary(@Param('campaignId') campaignId: string) {
    return this.service.listEntries(campaignId);
  }

  /** Historique des versements reçus pour un partenaire (source RIGHT). */
  @Get('sources/:sourceId/settlements')
  listReceipts(
    @Param('campaignId') campaignId: string,
    @Param('sourceId') sourceId: string,
  ) {
    return this.settlements.listReceipts(campaignId, sourceId);
  }

  /** Canaux présents dans les lignes de cette source (peuple le formulaire de saisie). */
  @Get('sources/:sourceId/settlements/categories')
  listSourceCategories(
    @Param('campaignId') campaignId: string,
    @Param('sourceId') sourceId: string,
  ) {
    return this.settlements.listSourceCategories(campaignId, sourceId);
  }

  /** Saisie manuelle d'un versement reçu (RG-10 : simple constat). */
  @Roles(Role.ANALYST, Role.SUPERVISOR)
  @Audit('CAMPAIGN_RECORD_SETTLEMENT_RECEIPT', 'PartnerSettlementReceipt')
  @Post('sources/:sourceId/settlements')
  recordReceipt(
    @Param('campaignId') campaignId: string,
    @Param('sourceId') sourceId: string,
    @Body() dto: CreateSettlementReceiptDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.settlements.recordReceipt(campaignId, sourceId, dto, user.userId);
  }
}
