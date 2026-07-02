import { Injectable, NotFoundException } from '@nestjs/common';
import { CampaignType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCampaignDto } from './dto/campaign.dto';
import { defaultRulesFor } from './rules/default-rules';
import { AuthUser } from '../../common/decorators/current-user.decorator';

@Injectable()
export class CampaignService {
  constructor(private readonly prisma: PrismaService) {}

  /** Campagnes de la structure de l'utilisateur uniquement. */
  async list(organizationId: string) {
    return this.prisma.campaign.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { sources: true, entries: true, discrepancies: true } },
      },
    });
  }

  async get(id: string, organizationId: string) {
    const campaign = await this.prisma.campaign.findFirst({
      where: { id, organizationId },
      include: {
        sources: true,
        _count: {
          select: {
            entries: true,
            discrepancies: true,
            runs: true,
            importBatches: true,
          },
        },
      },
    });
    if (!campaign) throw new NotFoundException(`Campagne ${id} introuvable.`);
    return campaign;
  }

  async create(dto: CreateCampaignDto, user: AuthUser) {
    // Règles proposées par défaut selon le type (éditables ensuite).
    const rules = defaultRulesFor(dto.type);
    return this.prisma.campaign.create({
      data: {
        organizationId: user.organizationId,
        name: dto.name,
        type: dto.type,
        category: dto.category,
        periodStart: dto.periodStart ? new Date(dto.periodStart) : null,
        periodEnd: dto.periodEnd ? new Date(dto.periodEnd) : null,
        rules: rules as unknown as Prisma.InputJsonValue,
        createdBy: user.userId,
      },
    });
  }

  /** Mise à jour des règles (modifiables à tout moment, ENF-15). */
  async updateRules(
    id: string,
    organizationId: string,
    rules: Record<string, unknown>,
  ) {
    await this.get(id, organizationId);
    return this.prisma.campaign.update({
      where: { id },
      data: { rules: rules as Prisma.InputJsonValue },
    });
  }

  /** Règles par défaut d'un type (pour pré-remplir l'UI à la création). */
  defaultRules(type: CampaignType) {
    return defaultRulesFor(type);
  }
}
