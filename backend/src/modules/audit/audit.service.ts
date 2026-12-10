import { Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface AuditEntry {
  userId?: string | null;
  organizationId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}

export interface AuditQuery {
  role?: Role;
  userId?: string;
  action?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Écriture append-only dans la piste d'audit (RG-08, RG-13). */
  async record(entry: AuditEntry): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        userId: entry.userId ?? null,
        organizationId: entry.organizationId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        details: (entry.details ?? undefined) as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * Consultation filtrable, cloisonnée à la structure (SUPERVISOR/ADMIN, cf.
   * contrôleur). Le filtre de rôle porte sur le rôle actuel de l'auteur de
   * l'action ; les entrées sans auteur (système) n'y apparaissent pas.
   */
  async list(organizationId: string, query: AuditQuery = {}) {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(Math.max(1, query.pageSize ?? 30), 200);

    const timestamp: Prisma.DateTimeFilter = {};
    if (query.from) timestamp.gte = query.from;
    if (query.to) timestamp.lte = query.to;

    const where: Prisma.AuditLogWhereInput = {
      organizationId,
      ...(query.userId ? { userId: query.userId } : {}),
      ...(query.role ? { user: { is: { role: query.role } } } : {}),
      ...(query.action ? { action: query.action } : {}),
      ...(query.from || query.to ? { timestamp } : {}),
    };

    const [total, items] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: { timestamp: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          user: { select: { email: true, fullName: true, role: true } },
        },
      }),
    ]);
    return { items, total, page, pageSize };
  }

  /** Valeurs proposées par les filtres : utilisateurs et actions réellement présents. */
  async filterOptions(organizationId: string) {
    const [users, actions] = await Promise.all([
      this.prisma.user.findMany({
        where: { organizationId },
        select: { id: true, fullName: true, email: true, role: true },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.auditLog.findMany({
        where: { organizationId },
        select: { action: true },
        distinct: ['action'],
        orderBy: { action: 'asc' },
      }),
    ]);
    return { users, actions: actions.map((a) => a.action) };
  }
}
