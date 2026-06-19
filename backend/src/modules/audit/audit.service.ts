import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface AuditEntry {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Écriture append-only dans la piste d'audit (RG-08, RG-13). */
  async record(entry: AuditEntry): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        userId: entry.userId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        details: (entry.details ?? undefined) as Prisma.InputJsonValue,
      },
    });
  }

  /** Consultation (SUPERVISOR/ADMIN uniquement, cf. contrôleur). */
  async list(limit = 100) {
    return this.prisma.auditLog.findMany({
      orderBy: { timestamp: 'desc' },
      take: Math.min(limit, 500),
      include: {
        user: { select: { email: true, fullName: true, role: true } },
      },
    });
  }
}
