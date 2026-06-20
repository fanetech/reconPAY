import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateUserDto, UpdateUserDto } from './dto/admin.dto';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  // ─────────────────────────── Utilisateurs ───────────────────────────

  async listUsers() {
    return this.prisma.user.findMany({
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

  async createUser(dto: CreateUserDto) {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (existing) {
      throw new BadRequestException('Un utilisateur avec cet email existe déjà.');
    }
    const passwordHash = await argon2.hash(dto.password);
    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        fullName: dto.fullName,
        role: dto.role,
        passwordHash,
      },
      select: { id: true, email: true, fullName: true, role: true, isActive: true },
    });
    return user;
  }

  async updateUser(id: string, dto: UpdateUserDto) {
    await this.getUser(id);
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
  async deactivateUser(id: string) {
    await this.getUser(id);
    return this.prisma.user.update({
      where: { id },
      data: { isActive: false },
      select: { id: true, email: true, isActive: true },
    });
  }

  private async getUser(id: string) {
    const u = await this.prisma.user.findUnique({ where: { id } });
    if (!u) throw new NotFoundException(`Utilisateur ${id} introuvable.`);
    return u;
  }

  // ─────────────────────────── Règles (RuleConfig) ───────────────────────────

  async listRules() {
    return this.prisma.ruleConfig.findMany({ orderBy: { key: 'asc' } });
  }

  async updateRule(key: string, value: unknown, description: string | undefined, updatedBy: string) {
    const existing = await this.prisma.ruleConfig.findUnique({ where: { key } });
    if (!existing) {
      throw new NotFoundException(`Règle "${key}" introuvable.`);
    }
    return this.prisma.ruleConfig.update({
      where: { key },
      data: {
        value: value as Prisma.InputJsonValue,
        description: description ?? existing.description,
        updatedBy,
      },
    });
  }
}
