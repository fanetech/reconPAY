import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateUserDto, UpdateUserDto } from './dto/admin.dto';

/**
 * Administration d'UNE structure : l'ADMIN ne voit et ne gère que les
 * utilisateurs et les règles de sa propre organisation (multi-structures).
 */
@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  // ─────────────────────────── Utilisateurs ───────────────────────────

  async listUsers(organizationId: string) {
    return this.prisma.user.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });
  }

  /** Crée un utilisateur DANS la structure de l'admin (superviseur, analyste…). */
  async createUser(dto: CreateUserDto, organizationId: string) {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (existing) {
      throw new BadRequestException('Un utilisateur avec cet email existe déjà.');
    }
    const passwordHash = await argon2.hash(dto.password);
    const user = await this.prisma.user.create({
      data: {
        organizationId,
        email: dto.email,
        fullName: dto.fullName,
        role: dto.role,
        passwordHash,
      },
      select: { id: true, email: true, fullName: true, role: true, isActive: true },
    });
    return user;
  }

  async updateUser(id: string, dto: UpdateUserDto, organizationId: string) {
    await this.getUser(id, organizationId);
    return this.prisma.user.update({
      where: { id },
      data: {
        fullName: dto.fullName,
        role: dto.role,
        isActive: dto.isActive,
      },
      select: { id: true, email: true, fullName: true, role: true, isActive: true },
    });
  }

  /** Désactivation (on ne supprime pas — préserve la traçabilité, RG-08). */
  async deactivateUser(id: string, organizationId: string) {
    await this.getUser(id, organizationId);
    return this.prisma.user.update({
      where: { id },
      data: { isActive: false },
      select: { id: true, email: true, isActive: true },
    });
  }

  private async getUser(id: string, organizationId: string) {
    const u = await this.prisma.user.findFirst({
      where: { id, organizationId },
    });
    if (!u) throw new NotFoundException(`Utilisateur ${id} introuvable.`);
    return u;
  }

  // ─────────────────────────── Règles (RuleConfig) ───────────────────────────

  async listRules(organizationId: string) {
    return this.prisma.ruleConfig.findMany({
      where: { organizationId },
      orderBy: { key: 'asc' },
    });
  }

  async updateRule(
    key: string,
    organizationId: string,
    value: unknown,
    description: string | undefined,
    updatedBy: string,
  ) {
    const existing = await this.prisma.ruleConfig.findUnique({
      where: { organizationId_key: { organizationId, key } },
    });
    if (!existing) {
      throw new NotFoundException(`Règle "${key}" introuvable.`);
    }
    return this.prisma.ruleConfig.update({
      where: { organizationId_key: { organizationId, key } },
      data: {
        value: value as Prisma.InputJsonValue,
        description: description ?? existing.description,
        updatedBy,
      },
    });
  }
}
