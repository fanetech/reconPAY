import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AlertStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/decorators/current-user.decorator';

/**
 * Lecture et workflow de qualification des alertes. Les alertes sont générées
 * par le moteur de règles/seuils (AlertEvaluatorService) — système déterministe
 * et explicable. RG-10 : le système alerte, l'humain décide.
 */
@Injectable()
export class AlertingService {
  constructor(private readonly prisma: PrismaService) {}

  /** Liste des alertes d'une campagne, triées par criticité puis date (RG-11). */
  async list(campaignId: string, status?: AlertStatus) {
    const severityRank = { CRITICAL: 0, WARNING: 1, INFO: 2 };
    const alerts = await this.prisma.alert.findMany({
      where: { campaignId, ...(status ? { status } : {}) },
      orderBy: { detectedAt: 'desc' },
      take: 200,
    });
    return alerts.sort(
      (a, b) =>
        severityRank[a.severity] - severityRank[b.severity] ||
        b.detectedAt.getTime() - a.detectedAt.getTime(),
    );
  }

  /** Campagnes de la structure avec le nombre d'alertes ouvertes (badges). */
  async campaignsWithAlerts(organizationId: string) {
    const campaigns = await this.prisma.campaign.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, type: true, status: true },
    });
    const counts = await this.prisma.alert.groupBy({
      by: ['campaignId', 'severity'],
      where: { status: 'OPEN', campaign: { organizationId } },
      _count: true,
    });
    return campaigns.map((c) => {
      const mine = counts.filter((x) => x.campaignId === c.id);
      const open = mine.reduce((s, x) => s + x._count, 0);
      const critical = mine
        .filter((x) => x.severity === 'CRITICAL')
        .reduce((s, x) => s + x._count, 0);
      return { ...c, openAlerts: open, criticalAlerts: critical };
    });
  }

  /**
   * Charge une alerte en vérifiant qu'elle appartient à la structure de
   * l'utilisateur (une alerte étrangère est un 404, pas de fuite).
   */
  async get(id: string, organizationId?: string) {
    const alert = await this.prisma.alert.findFirst({
      where: {
        id,
        ...(organizationId ? { campaign: { organizationId } } : {}),
      },
    });
    if (!alert) throw new NotFoundException(`Alerte ${id} introuvable.`);
    return alert;
  }

  /** Qualification d'une alerte (CU-11) : confirmée / faux positif / à surveiller. */
  async qualify(id: string, status: AlertStatus, user: AuthUser) {
    await this.get(id, user.organizationId);
    return this.prisma.alert.update({
      where: { id },
      data: { status, qualifiedBy: user.userId },
    });
  }

  /**
   * Escalade d'une alerte confirmée vers un superviseur, avec note
   * d'investigation. RG-10 : ouvre un suivi humain, aucune action automatique
   * sur les transactions.
   */
  async escalate(id: string, note: string | undefined, user: AuthUser) {
    const alert = await this.get(id, user.organizationId);
    if (alert.status === AlertStatus.RESOLVED) {
      throw new BadRequestException('Alerte déjà clôturée.');
    }
    return this.prisma.alert.update({
      where: { id },
      data: {
        status: AlertStatus.ESCALATED,
        escalatedTo: null, // file commune des superviseurs
        note: note ?? alert.note,
        qualifiedBy: alert.qualifiedBy ?? user.userId,
      },
    });
  }

  /** Clôture d'une alerte escaladée (investigation terminée) — superviseur. */
  async resolveAlert(id: string, note: string | undefined, user: AuthUser) {
    const alert = await this.get(id, user.organizationId);
    return this.prisma.alert.update({
      where: { id },
      data: {
        status: AlertStatus.RESOLVED,
        resolvedBy: user.userId,
        note: note ?? alert.note,
      },
    });
  }
}
