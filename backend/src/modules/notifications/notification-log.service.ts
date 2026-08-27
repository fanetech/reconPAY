import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** Historique des notifications envoyées, cloisonné par structure. */
@Injectable()
export class NotificationLogService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Journal d'envoi de la structure, du plus récent au plus ancien.
   * `campaignId` filtre sur une campagne précise (facultatif).
   */
  async list(organizationId: string, campaignId?: string, limit = 100) {
    return this.prisma.notificationLog.findMany({
      where: {
        organizationId,
        ...(campaignId ? { campaignId } : {}),
      },
      orderBy: { sentAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 500),
    });
  }

  /**
   * Campagnes ayant au moins une notification, pour alimenter le filtre de
   * l'écran (évite de proposer des campagnes sans historique).
   */
  async listCampaigns(organizationId: string) {
    const rows = await this.prisma.notificationLog.groupBy({
      by: ['campaignId', 'campaignName'],
      where: { organizationId, campaignId: { not: null } },
      _count: { _all: true },
    });
    return rows
      .map((r) => ({
        campaignId: r.campaignId as string,
        campaignName: r.campaignName ?? '(campagne supprimée)',
        count: r._count._all,
      }))
      .sort((a, b) => a.campaignName.localeCompare(b.campaignName, 'fr'));
  }
}
