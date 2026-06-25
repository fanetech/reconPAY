import { Injectable, NotFoundException } from '@nestjs/common';
import { CampaignType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCampaignDto } from './dto/campaign.dto';
import { defaultRulesFor } from './rules/default-rules';

@Injectable()
export class CampaignService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    return this.prisma.campaign.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { sources: true, entries: true, discrepancies: true } },
      },
    });
  }

  async get(id: string) {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id },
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

  async create(dto: CreateCampaignDto, userId?: string) {
    // Règles proposées par défaut selon le type (éditables ensuite).
    const rules = defaultRulesFor(dto.type);
    return this.prisma.campaign.create({
      data: {
        name: dto.name,
        type: dto.type,
        category: dto.category,
        periodStart: dto.periodStart ? new Date(dto.periodStart) : null,
        periodEnd: dto.periodEnd ? new Date(dto.periodEnd) : null,
        rules: rules as unknown as Prisma.InputJsonValue,
        createdBy: userId ?? null,
      },
    });
  }

  /** Mise à jour des règles (modifiables à tout moment, ENF-15). */
  async updateRules(id: string, rules: Record<string, unknown>) {
    await this.get(id);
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
