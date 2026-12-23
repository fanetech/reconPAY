import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  CampaignDiscrepancy,
  DiscrepancyStatus,
  DiscrepancyType,
  Prisma,
  Role,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toCsv, toExcel } from './export.util';
import {
  BatchActionDto,
  DiscardDto,
  EscalateDiscrepancyDto,
  ProposeAdjustmentDto,
  RejectAdjustmentDto,
} from './dto/discrepancy.dto';
import {
  DEFAULT_DISCREPANCY_ESCALATION_CONFIG,
  DISCREPANCY_ESCALATION_CONFIG_DESCRIPTION,
  DISCREPANCY_ESCALATION_CONFIG_KEY,
  DiscrepancyEscalationConfig,
} from './discrepancy-escalation.config';

/**
 * Workflow de traitement des écarts et de validation des ajustements
 * financiers.
 *
 * Un « ajustement financier » est la décision d'acter qu'un écart de montant
 * est justifié et de clôturer la ligne. C'est le point du système où de
 * l'argent peut être effacé d'un trait de plume, d'où deux garde-fous
 * réglementaires :
 *   - RG-06 : la validation revient à un superviseur ;
 *   - RG-07 : nul ne valide son propre ajustement (séparation des tâches).
 *
 * Parcours : OPEN → IN_PROGRESS → TO_ADJUST → RESOLVED, avec sortie possible
 * vers DISCARDED (faux écart) ou ESCALATED (cas à arbitrer).
 */
/** Auteur d'une action : le rôle décide de la reprise, l'id de l'attribution. */
export interface Actor {
  userId: string;
  role: Role;
}

/**
 * Un écart escaladé attend l'arbitrage d'un superviseur ; un écart en cours
 * appartient à celui qui l'a pris en charge. Un superviseur garde la main sur
 * les deux, faute de quoi l'écart d'un analyste absent resterait bloqué.
 */
export function mayTreat(d: CampaignDiscrepancy, actor: Actor): boolean {
  if (actor.role === Role.SUPERVISOR) return true;
  if (d.status === DiscrepancyStatus.ESCALATED) return false;
  return !(
    d.status === DiscrepancyStatus.IN_PROGRESS &&
    d.assignedTo &&
    d.assignedTo !== actor.userId
  );
}

@Injectable()
export class DiscrepancyService {
  private readonly logger = new Logger(DiscrepancyService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Charge un écart en vérifiant qu'il appartient bien à la campagne : une
   * référence étrangère est un 404, jamais une fuite d'information.
   */
  private async get(
    campaignId: string,
    id: string,
  ): Promise<CampaignDiscrepancy> {
    const found = await this.prisma.campaignDiscrepancy.findFirst({
      where: { id, campaignId },
    });
    if (!found) throw new NotFoundException('Écart introuvable.');
    return found;
  }

  /**
   * Écarts de la campagne, les plus récemment modifiés d'abord, paginés
   * (page 1-indexée). Un `take: 500` fixe chargeait toute la page d'un coup
   * à chaque filtre — lent dès que la campagne accumule des écarts, et sans
   * moyen de voir au-delà de la 500e ligne.
   *
   * `ref` cherche une transaction précise parmi les écarts : « cette
   * référence, est-elle en attente de traitement ? ». `CampaignDiscrepancy`
   * ne porte pas de relation Prisma vers `LedgerEntry` (juste des id bruts
   * `leftEntryId`/`rightEntryId`), donc pas de filtre imbriqué possible —
   * on résout d'abord les id des lignes dont la référence correspond, puis
   * on filtre les écarts sur ces id des deux côtés.
   */
  /**
   * Construit le `where` commun à `list()` et aux exports filtrés : mêmes
   * critères, pour que l'export « ce que j'ai sous les yeux » corresponde
   * réellement à ce que l'écran affichait. `null` signale un critère résolu
   * sur `LedgerEntry` (référence/catégorie) qui n'a trouvé aucune ligne —
   * distinct d'un `where` vide, qui renverrait tout.
   */
  private async buildWhere(
    campaignId: string,
    status?: DiscrepancyStatus,
    ref?: string,
    type?: DiscrepancyType,
    category?: string,
    paymentMethod?: string,
    refunded?: boolean,
  ): Promise<Prisma.CampaignDiscrepancyWhereInput | null> {
    const where: Prisma.CampaignDiscrepancyWhereInput = {
      campaignId,
      ...(status ? { status } : {}),
      ...(type ? { type } : {}),
      // « Remboursé » = remboursement confirmé par la validation du superviseur.
      ...(refunded
        ? { status: DiscrepancyStatus.RESOLVED, refundMethod: { not: null } }
        : {}),
    };
    // Chaque critère résolu sur `LedgerEntry` (référence, catégorie) produit
    // son propre OR gauche/droite ; les combiner directement écraserait le
    // premier, d'où une liste d'AND plutôt qu'un unique champ `OR`.
    const and: Prisma.CampaignDiscrepancyWhereInput[] = [];

    const trimmedRef = ref?.trim();
    if (trimmedRef) {
      const entries = await this.prisma.ledgerEntry.findMany({
        where: { campaignId, externalRef: { contains: trimmedRef, mode: 'insensitive' } },
        select: { id: true },
      });
      const ids = entries.map((e) => e.id);
      if (ids.length === 0) return null;
      and.push({ OR: [{ leftEntryId: { in: ids } }, { rightEntryId: { in: ids } }] });
    }

    if (category) {
      const entries = await this.prisma.ledgerEntry.findMany({
        where: { campaignId, category },
        select: { id: true },
      });
      const ids = entries.map((e) => e.id);
      if (ids.length === 0) return null;
      and.push({ OR: [{ leftEntryId: { in: ids } }, { rightEntryId: { in: ids } }] });
    }

    if (paymentMethod) {
      const entries = await this.prisma.ledgerEntry.findMany({
        where: { campaignId, paymentMethod },
        select: { id: true },
      });
      const ids = entries.map((e) => e.id);
      if (ids.length === 0) return null;
      and.push({ OR: [{ leftEntryId: { in: ids } }, { rightEntryId: { in: ids } }] });
    }

    if (and.length > 0) where.AND = and;
    return where;
  }

  async list(
    campaignId: string,
    status?: DiscrepancyStatus,
    page = 1,
    pageSize = 30,
    ref?: string,
    type?: DiscrepancyType,
    category?: string,
    paymentMethod?: string,
    refunded?: boolean,
  ) {
    const where = await this.buildWhere(campaignId, status, ref, type, category, paymentMethod, refunded);
    if (where === null) {
      return { items: [], total: 0, page: Math.max(page, 1), pageSize };
    }

    const take = Math.min(Math.max(pageSize, 1), 200);
    const skip = (Math.max(page, 1) - 1) * take;

    const [discrepancies, total] = await Promise.all([
      this.prisma.campaignDiscrepancy.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.campaignDiscrepancy.count({ where }),
    ]);

    return {
      items: await this.enrichDiscrepancies(discrepancies),
      total,
      page: Math.max(page, 1),
      pageSize: take,
    };
  }

  /**
   * Export CSV/Excel scopé au filtre courant de l'écran (statut, type,
   * canal, référence) — distinct de l'export non filtré de « Écarts
   * détectés » (`MatchService.exportDiscrepancies`, toute la campagne).
   * Ici l'intérêt est le workflow : qui a pris en charge, proposé, validé.
   */
  private async filteredTable(
    campaignId: string,
    status?: DiscrepancyStatus,
    ref?: string,
    type?: DiscrepancyType,
    category?: string,
    paymentMethod?: string,
    refunded?: boolean,
  ): Promise<{ header: string[]; rows: (string | number)[][] }> {
    const where = await this.buildWhere(campaignId, status, ref, type, category, paymentMethod, refunded);
    const discrepancies = where === null
      ? []
      : await this.prisma.campaignDiscrepancy.findMany({
          where,
          orderBy: { updatedAt: 'desc' },
        });
    const data = await this.enrichDiscrepancies(discrepancies);

    const header = [
      'TYPE',
      'STATUT',
      'REF_GAUCHE',
      'MONTANT_GAUCHE',
      'DATE_GAUCHE',
      'REF_DROITE',
      'MONTANT_DROITE',
      'DATE_DROITE',
      'ECART_MONTANT',
      'CATEGORIE',
      'CONTREPARTIE',
      'JUSTIFICATION',
      'PRIS_EN_CHARGE_PAR',
      'PROPOSE_PAR',
      'VALIDE_PAR',
      'MODE_REMBOURSEMENT',
      'MONTANT_REMBOURSE',
      'REF_REMBOURSEMENT',
      'MISE_A_JOUR',
    ];
    const rows = data.map((d) => [
      d.type,
      d.status,
      d.left?.externalRef ?? '',
      d.left ? Number(d.left.amount) : '',
      d.left ? d.left.valueDate.toISOString() : '',
      d.right?.externalRef ?? '',
      d.right ? Number(d.right.amount) : '',
      d.right ? d.right.valueDate.toISOString() : '',
      d.amountGap !== null && d.amountGap !== undefined ? Number(d.amountGap) : '',
      d.left?.category ?? d.right?.category ?? '',
      d.left?.counterparty ?? d.right?.counterparty ?? '',
      d.comment ?? '',
      d.assignedToName ?? '',
      d.resolvedBy ?? '',
      d.validatedBy ?? '',
      d.refundMethod ?? '',
      d.refundAmount !== null && d.refundAmount !== undefined ? Number(d.refundAmount) : '',
      d.refundReference ?? '',
      d.updatedAt.toISOString(),
    ]);
    return { header, rows };
  }

  async exportFilteredCsv(
    campaignId: string,
    status?: DiscrepancyStatus,
    ref?: string,
    type?: DiscrepancyType,
    category?: string,
    paymentMethod?: string,
    refunded?: boolean,
  ): Promise<string> {
    const { header, rows } = await this.filteredTable(campaignId, status, ref, type, category, paymentMethod, refunded);
    return toCsv(header, rows);
  }

  async exportFilteredExcel(
    campaignId: string,
    status?: DiscrepancyStatus,
    ref?: string,
    type?: DiscrepancyType,
    category?: string,
    paymentMethod?: string,
    refunded?: boolean,
  ): Promise<Buffer> {
    const { header, rows } = await this.filteredTable(campaignId, status, ref, type, category, paymentMethod, refunded);
    return toExcel('Traitement des écarts', header, rows);
  }

  /**
   * Charge en une fois les entrées gauche/droite référencées par des
   * écarts — même motif que `MatchService.enrichDiscrepancies` (Écarts
   * détectés) : sans la référence de la transaction, l'analyste ne peut pas
   * savoir laquelle il traite.
   */
  private async enrichDiscrepancies<
    T extends {
      leftEntryId: string | null;
      rightEntryId: string | null;
      assignedTo: string | null;
    },
  >(discrepancies: T[]) {
    const ids = discrepancies
      .flatMap((d) => [d.leftEntryId, d.rightEntryId])
      .filter((x): x is string => Boolean(x));
    const entries = ids.length
      ? await this.prisma.ledgerEntry.findMany({
          where: { id: { in: ids } },
          select: {
            id: true,
            externalRef: true,
            amount: true,
            valueDate: true,
            category: true,
            counterparty: true,
          },
        })
      : [];
    const byId = new Map(entries.map((e) => [e.id, e]));

    // Le nom de l'attributaire évite d'afficher « un autre utilisateur ».
    const userIds = [
      ...new Set(
        discrepancies.map((d) => d.assignedTo).filter((x): x is string => Boolean(x)),
      ),
    ];
    const users = userIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, fullName: true },
        })
      : [];
    const nameById = new Map(users.map((u) => [u.id, u.fullName]));

    return discrepancies.map((d) => ({
      ...d,
      assignedToName: d.assignedTo ? (nameById.get(d.assignedTo) ?? null) : null,
      left: d.leftEntryId ? (byId.get(d.leftEntryId) ?? null) : null,
      right: d.rightEntryId ? (byId.get(d.rightEntryId) ?? null) : null,
    }));
  }

  /** Compteurs par statut, pour les filtres et les badges de l'écran. */
  async counts(campaignId: string): Promise<Record<string, number>> {
    const rows = await this.prisma.campaignDiscrepancy.groupBy({
      by: ['status'],
      where: { campaignId },
      _count: true,
    });
    const out: Record<string, number> = {};
    for (const r of rows) out[r.status] = r._count;
    out.REFUNDED = await this.prisma.campaignDiscrepancy.count({
      where: {
        campaignId,
        status: DiscrepancyStatus.RESOLVED,
        refundMethod: { not: null },
      },
    });
    return out;
  }

  /**
   * Compteurs par type, sur les seuls écarts encore à traiter (OPEN/
   * IN_PROGRESS) — un incident récurrent (ex. 40 TIMING du même partenaire)
   * se repère d'un coup d'œil plutôt qu'en parcourant les pages, et sert de
   * raccourci pour sélectionner un groupe homogène à traiter en lot.
   */
  async countsByType(campaignId: string): Promise<Record<string, number>> {
    const rows = await this.prisma.campaignDiscrepancy.groupBy({
      by: ['type'],
      where: {
        campaignId,
        status: { in: [DiscrepancyStatus.OPEN, DiscrepancyStatus.IN_PROGRESS] },
      },
      _count: true,
    });
    const out: Record<string, number> = {};
    for (const r of rows) out[r.type] = r._count;
    return out;
  }

  /**
   * Mini tableau de bord du traitement des écarts : de quoi juger l'état de
   * la file sans ouvrir chaque onglet. `avgAgeDays` porte sur les écarts
   * encore actifs (OPEN/IN_PROGRESS) — un écart clôturé n'a plus d'âge qui
   * compte pour la charge de travail restante. `staleToAdjust` compte les
   * propositions en attente de validation depuis plus de `staleDays` (7 par
   * défaut) : un ajustement qui traîne en validation est un signal différent
   * d'un écart qui traîne en instruction, d'où un seuil dédié plutôt que de
   * réutiliser `discrepancy.escalation.afterHours`.
   */
  async summary(
    campaignId: string,
    staleDays = 7,
  ): Promise<{
    open: number;
    avgAgeDays: number | null;
    staleToAdjust: number;
  }> {
    const active = await this.prisma.campaignDiscrepancy.findMany({
      where: {
        campaignId,
        status: { in: [DiscrepancyStatus.OPEN, DiscrepancyStatus.IN_PROGRESS] },
      },
      select: { updatedAt: true },
    });
    const avgAgeDays =
      active.length === 0
        ? null
        : active.reduce((sum, d) => sum + (Date.now() - d.updatedAt.getTime()), 0) /
          active.length /
          86_400_000;

    const staleThreshold = new Date(Date.now() - staleDays * 86_400_000);
    const staleToAdjust = await this.prisma.campaignDiscrepancy.count({
      where: {
        campaignId,
        status: DiscrepancyStatus.TO_ADJUST,
        updatedAt: { lt: staleThreshold },
      },
    });

    return {
      open: active.length,
      avgAgeDays: avgAgeDays === null ? null : Math.round(avgAgeDays * 10) / 10,
      staleToAdjust,
    };
  }

  /**
   * Suggestion d'ajustement pour un écart FEES, à partir des ajustements
   * FEES déjà résolus sur la même source côté droit (le partenaire porte le
   * barème de frais, pas la campagne entière). Une suggestion n'est
   * proposée que si l'écart de montant observé est proche (±5 %, ou ±1 FCFA
   * pour un tout petit montant) d'un cas déjà tranché — un barème de frais
   * réel est stable, un écart franchement différent n'est probablement pas
   * le même motif. RG-10 : c'est une aide au remplissage, jamais appliqué
   * automatiquement — l'instructeur voit la suggestion et la confirme ou
   * l'ignore.
   */
  async suggestFeeAdjustment(
    campaignId: string,
    id: string,
  ): Promise<{
    comment: string;
    amountGap: string | null;
    occurrences: number;
  } | null> {
    const d = await this.get(campaignId, id);
    if (d.type !== DiscrepancyType.FEES || d.amountGap === null || !d.rightEntryId) {
      return null;
    }
    const rightEntry = await this.prisma.ledgerEntry.findUnique({
      where: { id: d.rightEntryId },
      select: { sourceId: true },
    });
    if (!rightEntry) return null;

    const gap = d.amountGap;
    const tolerance = gap === 0n ? 1n : (gap < 0n ? -gap : gap) / 20n + 1n; // ~5%
    const min = gap - tolerance;
    const max = gap + tolerance;

    const past = await this.prisma.campaignDiscrepancy.findMany({
      where: {
        campaignId,
        id: { not: id },
        type: DiscrepancyType.FEES,
        status: DiscrepancyStatus.RESOLVED,
        amountGap: { gte: min, lte: max },
        comment: { not: null },
      },
      select: { comment: true, amountGap: true, rightEntryId: true },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    if (past.length === 0) return null;

    // Ne retenir que les cas du même partenaire (source droite).
    const rightIds = past.map((p) => p.rightEntryId).filter((x): x is string => Boolean(x));
    const rightEntries = rightIds.length
      ? await this.prisma.ledgerEntry.findMany({
          where: { id: { in: rightIds } },
          select: { id: true, sourceId: true },
        })
      : [];
    const sourceById = new Map(rightEntries.map((e) => [e.id, e.sourceId]));
    const samePartner = past.filter(
      (p) => p.rightEntryId && sourceById.get(p.rightEntryId) === rightEntry.sourceId,
    );
    if (samePartner.length === 0) return null;

    // Justification la plus fréquente parmi les cas retenus.
    const tally = new Map<string, number>();
    for (const p of samePartner) {
      const c = p.comment as string;
      tally.set(c, (tally.get(c) ?? 0) + 1);
    }
    const [bestComment] = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];

    return {
      comment: bestComment,
      amountGap: samePartner[0].amountGap?.toString() ?? null,
      occurrences: samePartner.length,
    };
  }

  /** Prise en charge : l'écart est attribué à celui qui l'instruit. */
  async take(campaignId: string, id: string, userId: string) {
    const d = await this.get(campaignId, id);
    if (d.status !== DiscrepancyStatus.OPEN) {
      throw new BadRequestException(
        'Seul un écart ouvert peut être pris en charge.',
      );
    }
    return this.prisma.campaignDiscrepancy.update({
      where: { id },
      data: { status: DiscrepancyStatus.IN_PROGRESS, assignedTo: userId },
    });
  }

  private assertMayTreat(d: CampaignDiscrepancy, actor: Actor): void {
    if (mayTreat(d, actor)) return;
    throw new ForbiddenException(
      d.status === DiscrepancyStatus.ESCALATED
        ? "Écart escaladé : seul un superviseur peut l'arbitrer."
        : 'Cet écart est pris en charge par un autre utilisateur.',
    );
  }

  /**
   * Proposition d'ajustement financier : l'instructeur consigne le montant et
   * sa justification, puis la ligne part en validation. Il ne clôture pas
   * lui-même — c'est le sens de RG-06.
   */
  async proposeAdjustment(
    campaignId: string,
    id: string,
    dto: ProposeAdjustmentDto,
    actor: Actor,
  ) {
    const d = await this.get(campaignId, id);
    if (
      d.status !== DiscrepancyStatus.OPEN &&
      d.status !== DiscrepancyStatus.IN_PROGRESS
    ) {
      throw new BadRequestException(
        "Cet écart n'est plus au stade de l'instruction.",
      );
    }
    this.assertMayTreat(d, actor);
    const refund = this.parseRefund(d.type, dto);
    const data: Prisma.CampaignDiscrepancyUpdateInput = {
      status: DiscrepancyStatus.TO_ADJUST,
      ...refund,
      resolvedBy: actor.userId,
      // Proposer sans prise en charge préalable attribue l'écart : un refus
      // le renverra à son proposant et à lui seul.
      assignedTo: d.assignedTo ?? actor.userId,
      comment: dto.comment,
    };
    // Le montant reste facultatif : tous les écarts ne portent pas un gap
    // chiffré (une ligne manquante chez le partenaire, par exemple).
    if (dto.amountGap !== undefined) data.amountGap = BigInt(dto.amountGap);

    return this.prisma.campaignDiscrepancy.update({ where: { id }, data });
  }

  /**
   * Champs de remboursement d'une proposition. Seuls DUPLICATE (le client a
   * payé deux fois) et MISSING_PARTNER (débité sans règlement du partenaire)
   * ouvrent droit à un remboursement ; mode et montant vont ensemble, une
   * demi-saisie n'aurait aucune valeur de preuve.
   */
  private parseRefund(
    type: DiscrepancyType,
    dto: ProposeAdjustmentDto,
  ): Pick<
    Prisma.CampaignDiscrepancyUpdateInput,
    'refundMethod' | 'refundAmount' | 'refundReference'
  > {
    const { refundMethod, refundAmount, refundReference } = dto;
    if (!refundMethod && !refundAmount && !refundReference) return {};
    if (type !== DiscrepancyType.DUPLICATE && type !== DiscrepancyType.MISSING_PARTNER) {
      throw new BadRequestException(
        'Un remboursement ne concerne que les écarts Doublon et Manquant (partenaire).',
      );
    }
    if (!refundMethod || !refundAmount) {
      throw new BadRequestException(
        'Un remboursement exige le mode utilisé et le montant remboursé.',
      );
    }
    return {
      refundMethod,
      refundAmount: BigInt(refundAmount),
      refundReference: refundReference?.trim() || null,
    };
  }

  /**
   * Validation de l'ajustement par un superviseur (RG-06), refusée si
   * l'auteur de la proposition tente de la valider lui-même (RG-07).
   */
  async validateAdjustment(campaignId: string, id: string, userId: string) {
    const d = await this.get(campaignId, id);
    if (d.status !== DiscrepancyStatus.TO_ADJUST) {
      throw new BadRequestException(
        "Seul un ajustement en attente de validation peut être validé.",
      );
    }
    if (d.resolvedBy === userId) {
      throw new BadRequestException(
        'Séparation des tâches : vous avez proposé cet ajustement, un autre ' +
          'superviseur doit le valider.',
      );
    }
    return this.prisma.campaignDiscrepancy.update({
      where: { id },
      data: {
        status: DiscrepancyStatus.RESOLVED,
        validatedBy: userId,
        // Le remboursement n'est « confirmé » qu'ici, par un second regard.
        ...(d.refundMethod ? { refundedAt: new Date() } : {}),
      },
    });
  }

  /**
   * Refus de l'ajustement : la main revient à l'instructeur. `resolvedBy` est
   * effacé pour que la reprise soit une nouvelle proposition à part entière,
   * et le motif du refus est conservé dans le commentaire.
   */
  async rejectAdjustment(
    campaignId: string,
    id: string,
    dto: RejectAdjustmentDto,
    userId: string,
  ) {
    const d = await this.get(campaignId, id);
    if (d.status !== DiscrepancyStatus.TO_ADJUST) {
      throw new BadRequestException(
        "Seul un ajustement en attente de validation peut être refusé.",
      );
    }
    if (d.resolvedBy === userId) {
      throw new BadRequestException(
        'Séparation des tâches : vous avez proposé cet ajustement, un autre ' +
          'superviseur doit statuer.',
      );
    }
    return this.prisma.campaignDiscrepancy.update({
      where: { id },
      data: {
        status: DiscrepancyStatus.IN_PROGRESS,
        resolvedBy: null,
        assignedTo: d.resolvedBy ?? d.assignedTo,
        comment: `Ajustement refusé : ${dto.comment}`,
        // La reprise est une nouvelle proposition : un remboursement refusé ne reste pas affiché.
        refundMethod: null,
        refundAmount: null,
        refundReference: null,
      },
    });
  }

  /** Écart jugé non fondé : classé sans incidence financière. */
  async discard(
    campaignId: string,
    id: string,
    dto: DiscardDto,
    actor: Actor,
  ) {
    const d = await this.get(campaignId, id);
    if (
      d.status === DiscrepancyStatus.RESOLVED ||
      d.status === DiscrepancyStatus.DISCARDED
    ) {
      throw new BadRequestException('Cet écart est déjà clôturé.');
    }
    this.assertMayTreat(d, actor);
    return this.prisma.campaignDiscrepancy.update({
      where: { id },
      data: {
        status: DiscrepancyStatus.DISCARDED,
        resolvedBy: actor.userId,
        comment: dto.comment,
      },
    });
  }

  /** Escalade vers un superviseur pour arbitrage. */
  async escalate(
    campaignId: string,
    id: string,
    dto: EscalateDiscrepancyDto,
    actor: Actor,
  ) {
    const d = await this.get(campaignId, id);
    if (d.status === DiscrepancyStatus.RESOLVED) {
      throw new BadRequestException('Cet écart est déjà clôturé.');
    }
    this.assertMayTreat(d, actor);
    return this.prisma.campaignDiscrepancy.update({
      where: { id },
      data: {
        status: DiscrepancyStatus.ESCALATED,
        assignedTo: d.assignedTo ?? actor.userId,
        comment: dto.comment ?? d.comment,
      },
    });
  }

  /**
   * Reprise d'un écart escaladé par un superviseur : sans cette étape,
   * ESCALATED serait une impasse. L'écart repasse en instruction et suit
   * ensuite le parcours normal (RG-06/07 inchangés).
   */
  async reopenEscalated(campaignId: string, id: string, userId: string) {
    const d = await this.get(campaignId, id);
    if (d.status !== DiscrepancyStatus.ESCALATED) {
      throw new BadRequestException('Seul un écart escaladé peut être repris.');
    }
    return this.prisma.campaignDiscrepancy.update({
      where: { id },
      data: { status: DiscrepancyStatus.IN_PROGRESS, assignedTo: userId },
    });
  }

  /**
   * Action en lot : `take` (prise en charge), `discard` (écarté) ou
   * `validate-timing` (résolution directe d'un TIMING, même geste qu'un clic
   * individuel sur « Valider le délai » — justification = commentaire déjà
   * écrit par le moteur, pas de resaisie).
   *
   * Restreint à ces trois gestes mécaniques : `propose`/`validate` d'un
   * ajustement FEES reste toujours individuel (RG-06/07 exigent un jugement
   * par ligne, qu'un lot contournerait). Chaque écart est filtré par son
   * statut/type éligible — une ligne qui ne l'est pas est comptée en
   * `skipped`, jamais forcée.
   */
  async batchAction(
    campaignId: string,
    dto: BatchActionDto,
    actor: Actor,
  ): Promise<{ updated: number; skipped: number }> {
    const unique = [...new Set(dto.ids)];
    if (unique.length === 0) return { updated: 0, skipped: 0 };
    const userId = actor.userId;

    if (dto.action === 'take') {
      const { count } = await this.prisma.campaignDiscrepancy.updateMany({
        where: { id: { in: unique }, campaignId, status: DiscrepancyStatus.OPEN },
        data: { status: DiscrepancyStatus.IN_PROGRESS, assignedTo: userId },
      });
      return { updated: count, skipped: unique.length - count };
    }

    if (dto.action === 'discard') {
      if (!dto.comment) {
        throw new BadRequestException(
          'Une justification est requise pour écarter en lot.',
        );
      }
      const open = await this.prisma.campaignDiscrepancy.findMany({
        where: {
          id: { in: unique },
          campaignId,
          status: { notIn: [DiscrepancyStatus.RESOLVED, DiscrepancyStatus.DISCARDED] },
        },
      });
      const allowed = open.filter((d) => mayTreat(d, actor)).map((d) => d.id);
      const { count } = await this.prisma.campaignDiscrepancy.updateMany({
        where: { id: { in: allowed } },
        data: {
          status: DiscrepancyStatus.DISCARDED,
          resolvedBy: userId,
          comment: dto.comment,
        },
      });
      return { updated: count, skipped: unique.length - count };
    }

    // validate-timing : même geste que le bouton individuel « Valider le
    // délai » (propose directement, avec le commentaire déjà écrit par le
    // moteur) — passe en TO_ADJUST, pas RESOLVED : un superviseur valide
    // toujours l'ajustement (RG-06), le lot ne raccourcit pas ce contrôle.
    // Ligne par ligne car le commentaire est propre à chaque écart.
    const candidates = await this.prisma.campaignDiscrepancy.findMany({
      where: {
        id: { in: unique },
        campaignId,
        type: DiscrepancyType.TIMING,
        status: { in: [DiscrepancyStatus.OPEN, DiscrepancyStatus.IN_PROGRESS] },
      },
    });
    let updated = 0;
    for (const d of candidates.filter((c) => mayTreat(c, actor))) {
      await this.prisma.campaignDiscrepancy.update({
        where: { id: d.id },
        data: {
          status: DiscrepancyStatus.TO_ADJUST,
          resolvedBy: userId,
          comment: d.comment ?? 'Délai hors fenêtre, sans incidence financière.',
        },
      });
      updated++;
    }
    return { updated, skipped: unique.length - updated };
  }

  /** Config d'escalade auto de la structure ; crée l'entrée par défaut si absente. */
  async loadEscalationConfig(
    organizationId: string,
  ): Promise<DiscrepancyEscalationConfig> {
    const row = await this.prisma.ruleConfig.findUnique({
      where: {
        organizationId_key: {
          organizationId,
          key: DISCREPANCY_ESCALATION_CONFIG_KEY,
        },
      },
    });
    if (row) return row.value as unknown as DiscrepancyEscalationConfig;
    const created = await this.prisma.ruleConfig.create({
      data: {
        organizationId,
        key: DISCREPANCY_ESCALATION_CONFIG_KEY,
        value: DEFAULT_DISCREPANCY_ESCALATION_CONFIG as unknown as Prisma.InputJsonValue,
        description: DISCREPANCY_ESCALATION_CONFIG_DESCRIPTION,
      },
    });
    return created.value as unknown as DiscrepancyEscalationConfig;
  }

  /**
   * Escalade automatique (RG-09) : un écart encore OPEN/IN_PROGRESS depuis
   * plus de `afterHours` passe ESCALATED, sans intervention humaine pour le
   * déclenchement — mais sans action corrective non plus (RG-10) : on
   * signale au superviseur, on ne modifie rien de financier. `updatedAt` est
   * la référence d'ancienneté : une prise en charge (`take`) la rafraîchit,
   * donc un écart activement travaillé n'est pas escaladé à tort.
   */
  async escalateOverdue(campaignId: string): Promise<number> {
    const campaign = await this.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { organizationId: true },
    });
    if (!campaign) return 0;

    const config = await this.loadEscalationConfig(campaign.organizationId);
    if (!config.enabled) return 0;

    const threshold = new Date(Date.now() - config.afterHours * 3600_000);
    const { count } = await this.prisma.campaignDiscrepancy.updateMany({
      where: {
        campaignId,
        status: { in: [DiscrepancyStatus.OPEN, DiscrepancyStatus.IN_PROGRESS] },
        updatedAt: { lt: threshold },
      },
      data: {
        status: DiscrepancyStatus.ESCALATED,
        comment: `Escaladé automatiquement : non traité depuis plus de ${config.afterHours} h (RG-09).`,
      },
    });
    return count;
  }

  /**
   * Parcourt les campagnes ayant des écarts en cours et escalade celles
   * dont le délai est dépassé. Granularité horaire : un délai en heures n'a
   * pas besoin d'une vérification plus fréquente, et ça reste léger sur une
   * base avec de nombreuses campagnes.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async scheduledEscalation(): Promise<void> {
    try {
      const campaigns = await this.prisma.campaign.findMany({
        where: {
          discrepancies: {
            some: { status: { in: [DiscrepancyStatus.OPEN, DiscrepancyStatus.IN_PROGRESS] } },
          },
        },
        select: { id: true },
      });
      let total = 0;
      for (const c of campaigns) {
        total += await this.escalateOverdue(c.id);
      }
      if (total > 0) {
        this.logger.log(`Escalade automatique (RG-09) : ${total} écart(s) escaladé(s).`);
      }
    } catch (e) {
      this.logger.error(
        `Échec de l'escalade automatique planifiée: ${e instanceof Error ? e.message : e}`,
      );
    }
  }
}
