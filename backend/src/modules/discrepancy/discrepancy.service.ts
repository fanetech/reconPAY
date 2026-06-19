import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DiscrepancyStatus, DiscrepancyType, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/decorators/current-user.decorator';

@Injectable()
export class DiscrepancyService {
  private readonly logger = new Logger(DiscrepancyService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Liste filtrée (par statut/type). ADMIN exclu du traitement mais peut lire. */
  async list(status?: DiscrepancyStatus, type?: DiscrepancyType) {
    return this.prisma.discrepancy.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(type ? { type } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        transaction: { select: { externalRef: true, amount: true } },
        settlement: { select: { partnerRef: true, amount: true } },
      },
    });
  }

  /** File des ajustements à valider par un superviseur (statut TO_ADJUST). */
  async listToValidate() {
    return this.prisma.discrepancy.findMany({
      where: { status: DiscrepancyStatus.TO_ADJUST },
      orderBy: { updatedAt: 'asc' },
      include: {
        transaction: { select: { externalRef: true, amount: true } },
        settlement: { select: { partnerRef: true, amount: true } },
        resolver: { select: { fullName: true, email: true } },
      },
    });
  }

  async get(id: string) {
    const d = await this.prisma.discrepancy.findUnique({ where: { id } });
    if (!d) throw new NotFoundException(`Écart ${id} introuvable.`);
    return d;
  }

  /** Qualification (CU-06) : prise en charge + type confirmé/ajusté. */
  async qualify(
    id: string,
    type: DiscrepancyType,
    comment: string | undefined,
    user: AuthUser,
  ) {
    const d = await this.get(id);
    if (
      d.status !== DiscrepancyStatus.OPEN &&
      d.status !== DiscrepancyStatus.IN_PROGRESS
    ) {
      throw new BadRequestException(
        `Impossible de qualifier un écart au statut ${d.status}.`,
      );
    }
    return this.prisma.discrepancy.update({
      where: { id },
      data: {
        type,
        status: DiscrepancyStatus.IN_PROGRESS,
        assignedTo: user.userId,
        comment: comment ?? d.comment,
      },
    });
  }

  /**
   * Résolution (CU-07). RESOLVED/DISCARDED clôturent ; TO_ADJUST route vers un
   * superviseur (RG-06). L'analyste qui résout est tracé dans resolvedBy.
   */
  async resolve(
    id: string,
    status: DiscrepancyStatus,
    comment: string | undefined,
    user: AuthUser,
  ) {
    const allowed: DiscrepancyStatus[] = [
      DiscrepancyStatus.RESOLVED,
      DiscrepancyStatus.TO_ADJUST,
      DiscrepancyStatus.DISCARDED,
    ];
    if (!allowed.includes(status)) {
      throw new BadRequestException(
        `Statut de résolution invalide: ${status}.`,
      );
    }
    const d = await this.get(id);
    if (d.status === DiscrepancyStatus.RESOLVED) {
      throw new BadRequestException('Écart déjà résolu.');
    }
    return this.prisma.discrepancy.update({
      where: { id },
      data: {
        status,
        resolvedBy: user.userId,
        comment: comment ?? d.comment,
      },
    });
  }

  /**
   * Validation d'un ajustement financier (RG-06) par un SUPERVISOR.
   * RG-07 : un utilisateur ne peut pas valider un ajustement qu'il a lui-même
   * résolu (séparation des tâches).
   */
  async validateAdjustment(id: string, approve: boolean, user: AuthUser) {
    const d = await this.get(id);
    if (d.status !== DiscrepancyStatus.TO_ADJUST) {
      throw new BadRequestException(
        "Cet écart n'est pas en attente de validation.",
      );
    }
    if (d.resolvedBy && d.resolvedBy === user.userId) {
      throw new ForbiddenException(
        'Séparation des tâches (RG-07) : vous ne pouvez pas valider votre propre ajustement.',
      );
    }
    return this.prisma.discrepancy.update({
      where: { id },
      data: {
        status: approve
          ? DiscrepancyStatus.RESOLVED
          : DiscrepancyStatus.IN_PROGRESS,
        validatedBy: approve ? user.userId : null,
      },
    });
  }

  /** Escalade manuelle (CU-08) vers le superviseur. */
  async escalate(id: string, comment: string | undefined, user: AuthUser) {
    const d = await this.get(id);
    if (
      d.status === DiscrepancyStatus.RESOLVED ||
      d.status === DiscrepancyStatus.DISCARDED
    ) {
      throw new BadRequestException('Écart déjà clôturé.');
    }
    return this.prisma.discrepancy.update({
      where: { id },
      data: {
        status: DiscrepancyStatus.ESCALATED,
        comment: comment ?? d.comment,
      },
    });
  }
}
