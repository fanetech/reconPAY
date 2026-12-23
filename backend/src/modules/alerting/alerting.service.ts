import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AlertScope, AlertStatus, LedgerStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/decorators/current-user.decorator';

/** Ligne du registre à l'origine d'une alerte (vue de détail). */
export interface AlertEntry {
  id: string;
  side: string;
  externalRef: string;
  matchingKey: string;
  amount: string;
  valueDate: string;
  status: LedgerStatus;
  category: string | null;
  counterparty: string | null;
}

const ENTRIES_PAGE_SIZE = 100;

/** Statuts applicables en lot : les qualifications, pas les décisions engageantes. */
const BATCH_QUALIFIABLE: AlertStatus[] = [
  AlertStatus.CONFIRMED,
  AlertStatus.FALSE_POSITIVE,
  AlertStatus.WATCHING,
];

/**
 * Statuts escaladables en lot : une alerte doit avoir été examinée avant
 * d'être transmise à un superviseur. Une alerte encore OUVERTE n'a fait
 * l'objet d'aucune analyse, un faux positif n'a rien à escalader.
 */
const BATCH_ESCALATABLE: AlertStatus[] = [
  AlertStatus.CONFIRMED,
  AlertStatus.WATCHING,
];

/** Garde-fou : un lot trop large relèverait d'une purge, pas d'une qualification. */
const BATCH_MAX = 500;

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

  /**
   * Campagnes de la structure avec le nombre d'alertes en attente (badges).
   * Le superviseur ne traite que ce qui lui est escaladé : pour lui, le badge
   * compte les alertes escaladées plutôt que les ouvertes.
   */
  async campaignsWithAlerts(organizationId: string, role?: string) {
    const pending: AlertStatus = role === 'SUPERVISOR' ? 'ESCALATED' : 'OPEN';
    const campaigns = await this.prisma.campaign.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, type: true, status: true },
    });
    const counts = await this.prisma.alert.groupBy({
      by: ['campaignId', 'severity'],
      where: { status: pending, campaign: { organizationId } },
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

  /**
   * Lignes du registre à l'origine d'une alerte. Une alerte porte un agrégat
   * (un canal, un partenaire), jamais une transaction : on redescend donc au
   * périmètre que la règle a évalué, en priorisant les lignes en écart — ce
   * sont elles qui expliquent le dépassement de seuil.
   *
   * `ref` filtre sur la référence ou la clé de rapprochement (recherche
   * partielle, insensible à la casse) pour retrouver une ligne précise.
   */
  async entries(
    id: string,
    organizationId: string,
    ref?: string,
  ): Promise<{ total: number; entries: AlertEntry[] }> {
    const alert = await this.get(id, organizationId);
    // Alerte hors campagne : aucun registre à rattacher.
    if (!alert.campaignId) return { total: 0, entries: [] };

    const where: Prisma.LedgerEntryWhereInput = { campaignId: alert.campaignId };
    // Portée CAMPAIGN : tout le registre, aucun filtre supplémentaire.
    if (alert.scope === AlertScope.PAYMENT_METHOD) {
      // targetId porte le moyen de paiement (Orange Money, Moov Money…).
      where.paymentMethod = alert.targetId;
    } else if (alert.scope === AlertScope.CHANNEL) {
      // Alertes historiques : targetId porte le canal (catégorie du registre).
      where.category = alert.targetId;
    } else if (alert.scope === AlertScope.SOURCE) {
      // targetId porte l'id de la source partenaire (côté droit).
      where.sourceId = alert.targetId;
    }

    const search = ref?.trim();
    if (search) {
      where.OR = [
        { externalRef: { contains: search, mode: 'insensitive' } },
        { matchingKey: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [total, rows] = await Promise.all([
      this.prisma.ledgerEntry.count({ where }),
      this.prisma.ledgerEntry.findMany({
        where,
        // Les écarts d'abord, puis les plus récents : l'analyste voit
        // d'emblée ce qui pose problème. PostgreSQL trie un enum par ordre
        // de DÉCLARATION (STAGED, LOADED, MATCHED, UNMATCHED, DISCREPANCY),
        // pas alphabétiquement — d'où le tri décroissant qui place
        // DISCREPANCY en tête.
        orderBy: [{ status: 'desc' }, { valueDate: 'desc' }],
        take: ENTRIES_PAGE_SIZE,
        select: {
          id: true,
          side: true,
          externalRef: true,
          matchingKey: true,
          amount: true,
          valueDate: true,
          status: true,
          category: true,
          counterparty: true,
        },
      }),
    ]);

    return {
      total,
      entries: rows.map((r) => ({
        id: r.id,
        side: r.side,
        externalRef: r.externalRef,
        matchingKey: r.matchingKey,
        amount: r.amount.toString(),
        valueDate: r.valueDate.toISOString(),
        status: r.status,
        category: r.category,
        counterparty: r.counterparty,
      })),
    };
  }

  /**
   * Bilan de qualification par règle (RG-12 : « la qualification d'une alerte
   * guide l'ajustement des seuils »).
   *
   * Sans ce retour, qualifier une alerte en faux positif n'a aucun effet : on
   * enregistre un jugement que personne ne relit. Ici on agrège, par métrique
   * et par cible, ce que les humains ont réellement décidé — un taux de faux
   * positifs élevé signale un seuil trop sensible, un taux nul avec beaucoup
   * d'escalades signale l'inverse.
   *
   * Le système ne modifie aucun seuil de lui-même : il donne à l'ADMIN la
   * mesure sur laquelle fonder sa décision.
   */
  async qualificationReport(organizationId: string) {
    const alerts = await this.prisma.alert.findMany({
      where: { campaign: { organizationId } },
      select: {
        metric: true,
        scope: true,
        targetId: true,
        severity: true,
        status: true,
        context: true,
      },
    });

    interface Bucket {
      metric: string;
      scope: string;
      targetId: string;
      label: string | null;
      total: number;
      open: number;
      confirmed: number;
      falsePositive: number;
      watching: number;
      escalated: number;
      resolved: number;
      thresholds: number[];
    }

    const byKey = new Map<string, Bucket>();
    for (const a of alerts) {
      const key = `${a.metric}:${a.scope}:${a.targetId}`;
      const ctx = (a.context ?? {}) as {
        category?: string | null;
        sourceLabel?: string | null;
        threshold?: number;
      };
      const bucket = byKey.get(key) ?? {
        metric: a.metric,
        scope: a.scope,
        targetId: a.targetId,
        label: ctx.sourceLabel ?? ctx.category ?? null,
        total: 0,
        open: 0,
        confirmed: 0,
        falsePositive: 0,
        watching: 0,
        escalated: 0,
        resolved: 0,
        thresholds: [],
      };
      bucket.total++;
      if (a.status === 'OPEN') bucket.open++;
      else if (a.status === 'CONFIRMED') bucket.confirmed++;
      else if (a.status === 'FALSE_POSITIVE') bucket.falsePositive++;
      else if (a.status === 'WATCHING') bucket.watching++;
      else if (a.status === 'ESCALATED') bucket.escalated++;
      else if (a.status === 'RESOLVED') bucket.resolved++;
      if (typeof ctx.threshold === 'number') bucket.thresholds.push(ctx.threshold);
      byKey.set(key, bucket);
    }

    return [...byKey.values()]
      .map((b) => {
        // Le taux se calcule sur les seules alertes tranchées : une alerte
        // encore ouverte n'est ni un succès ni un faux positif.
        const judged = b.confirmed + b.falsePositive;
        const falsePositiveRate = judged > 0 ? b.falsePositive / judged : null;
        return {
          metric: b.metric,
          scope: b.scope,
          targetId: b.targetId,
          label: b.label,
          total: b.total,
          open: b.open,
          confirmed: b.confirmed,
          falsePositive: b.falsePositive,
          watching: b.watching,
          escalated: b.escalated,
          resolved: b.resolved,
          judged,
          falsePositiveRate,
          lastThreshold:
            b.thresholds.length > 0 ? b.thresholds[b.thresholds.length - 1] : null,
          recommendation: this.recommend(falsePositiveRate, judged, b.escalated),
        };
      })
      .sort((a, b) => (b.falsePositiveRate ?? -1) - (a.falsePositiveRate ?? -1));
  }

  /**
   * Recommandation textuelle — volontairement prudente : en deçà de quelques
   * qualifications, aucun taux n'est significatif, et le système se garde de
   * suggérer un ajustement sur un échantillon trop mince.
   */
  private recommend(
    falsePositiveRate: number | null,
    judged: number,
    escalated: number,
  ): string {
    if (judged < 3) {
      return "Trop peu de qualifications pour conclure : l'échantillon n'est pas significatif.";
    }
    if (falsePositiveRate === null) return 'Aucune alerte tranchée.';
    if (falsePositiveRate >= 0.5) {
      return 'Plus d’une alerte sur deux est un faux positif : le seuil est probablement trop sensible.';
    }
    if (falsePositiveRate >= 0.25) {
      return 'Faux positifs fréquents : envisager de resserrer le seuil.';
    }
    if (falsePositiveRate === 0 && escalated > 0) {
      return 'Aucun faux positif et des escalades : le seuil pourrait être assoupli pour détecter plus tôt.';
    }
    return 'Seuil cohérent avec les qualifications observées.';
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
   * Qualification en lot (CU-11).
   *
   * Sur un incident large — un canal en panne génère une alerte par campagne
   * —, qualifier une à une est un travail mécanique sans valeur ajoutée. Le
   * lot ne porte donc que sur les **qualifications** (confirmée, faux
   * positif, à surveiller) : l'escalade et la clôture engagent une décision
   * nominative avec séparation des tâches, elles restent individuelles.
   *
   * Cloisonnement : une alerte d'une autre structure est ignorée plutôt que
   * de faire échouer tout le lot — l'appelant ne doit rien apprendre de son
   * existence. Le décompte renvoyé dit ce qui a réellement été appliqué.
   */
  async qualifyBatch(
    ids: string[],
    status: AlertStatus,
    user: AuthUser,
  ): Promise<{ updated: number; skipped: number }> {
    if (!BATCH_QUALIFIABLE.includes(status)) {
      throw new BadRequestException(
        "Seules les qualifications (confirmée, faux positif, à surveiller) " +
          'peuvent être appliquées en lot.',
      );
    }
    const unique = [...new Set(ids)];
    if (unique.length === 0) return { updated: 0, skipped: 0 };
    if (unique.length > BATCH_MAX) {
      throw new BadRequestException(
        `Maximum ${BATCH_MAX} alertes par lot (${unique.length} demandées).`,
      );
    }

    // Ne qualifier que les alertes de la structure, et seulement celles
    // encore ouvertes : re-qualifier une décision déjà prise effacerait le
    // jugement de quelqu'un d'autre sans qu'il l'ait demandé.
    const { count } = await this.prisma.alert.updateMany({
      where: {
        id: { in: unique },
        status: AlertStatus.OPEN,
        campaign: { organizationId: user.organizationId },
      },
      data: { status, qualifiedBy: user.userId },
    });

    return { updated: count, skipped: unique.length - count };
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
        // Tracé pour la séparation des tâches : l'auteur de l'escalade ne
        // clôturera pas lui-même l'investigation qu'il a déclenchée.
        escalatedBy: user.userId,
        note: note ?? alert.note,
        qualifiedBy: alert.qualifiedBy ?? user.userId,
      },
    });
  }

  /**
   * Escalade en lot : une seule note d'investigation pour un groupe d'alertes
   * qui relèvent du même incident.
   *
   * L'escalade reste nominative — `escalatedBy` est renseigné pour chacune,
   * donc la séparation des tâches à la clôture s'applique comme pour une
   * escalade individuelle. Ce qui est mutualisé, c'est le geste et la note,
   * pas la responsabilité.
   *
   * Seules les alertes **déjà qualifiées** (confirmées ou sous surveillance)
   * peuvent partir : escalader une alerte non examinée reviendrait à
   * transmettre au superviseur un travail d'analyse non fait.
   */
  async escalateBatch(
    ids: string[],
    note: string,
    user: AuthUser,
  ): Promise<{ escalated: number; skipped: number }> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return { escalated: 0, skipped: 0 };
    if (unique.length > BATCH_MAX) {
      throw new BadRequestException(
        `Maximum ${BATCH_MAX} alertes par lot (${unique.length} demandées).`,
      );
    }

    const { count } = await this.prisma.alert.updateMany({
      where: {
        id: { in: unique },
        status: { in: BATCH_ESCALATABLE },
        campaign: { organizationId: user.organizationId },
      },
      data: {
        status: AlertStatus.ESCALATED,
        escalatedTo: null, // file commune des superviseurs
        escalatedBy: user.userId,
        note,
      },
    });

    return { escalated: count, skipped: unique.length - count };
  }

  /**
   * Clôture d'une alerte escaladée (investigation terminée) — superviseur.
   *
   * Séparation des tâches, sur le modèle de RG-07 appliquée aux ajustements :
   * celui qui escalade déclenche un examen, il ne le conclut pas lui-même.
   * Un jugement sans contradicteur n'est pas un contrôle.
   */
  async resolveAlert(id: string, note: string | undefined, user: AuthUser) {
    const alert = await this.get(id, user.organizationId);
    if (alert.escalatedBy && alert.escalatedBy === user.userId) {
      throw new BadRequestException(
        'Séparation des tâches : vous avez escaladé cette alerte, un autre ' +
          'superviseur doit clôturer l’investigation.',
      );
    }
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
