import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../notifications/mail.service';
import { generateTemporaryPassword } from '../auth/temporary-password';
import { buildAccountEmail } from './account-email';
import { CreateUserDto, UpdateUserDto } from './dto/admin.dto';

/**
 * Administration d'UNE structure : l'ADMIN ne voit et ne gère que les
 * utilisateurs et les règles de sa propre organisation (multi-structures).
 */
@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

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
        mustChangePassword: true,
        createdAt: true,
      },
    });
  }

  /**
   * Crée un utilisateur DANS la structure de l'admin (superviseur, analyste…).
   * L'admin ne choisit pas de mot de passe : un mot de passe temporaire est
   * généré et envoyé par email ; l'utilisateur devra le remplacer dès sa
   * première connexion. Le compte reste créé même si l'email échoue (voir
   * `emailSent`) : l'admin peut alors renvoyer l'accès.
   */
  async createUser(dto: CreateUserDto, organizationId: string) {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (existing) {
      throw new BadRequestException('Un utilisateur avec cet email existe déjà.');
    }
    const temporaryPassword = generateTemporaryPassword();
    const user = await this.prisma.user.create({
      data: {
        organizationId,
        email: dto.email,
        fullName: dto.fullName,
        role: dto.role,
        passwordHash: await argon2.hash(temporaryPassword),
        mustChangePassword: true,
      },
      select: { id: true, email: true, fullName: true, role: true, isActive: true },
    });
    const delivery = await this.sendAccessEmail(
      user,
      organizationId,
      temporaryPassword,
      'created',
    );
    return { ...user, ...delivery };
  }

  /**
   * Renvoie un accès : nouveau mot de passe temporaire (l'ancien cesse de
   * fonctionner) et changement obligatoire à la prochaine connexion.
   */
  async resetAccess(id: string, organizationId: string, actingUserId: string) {
    const target = await this.getUser(id, organizationId);
    if (target.id === actingUserId) {
      throw new BadRequestException(
        'Vous ne pouvez pas réinitialiser votre propre accès : utilisez le changement de mot de passe.',
      );
    }
    const temporaryPassword = generateTemporaryPassword();
    await this.prisma.user.update({
      where: { id },
      data: {
        passwordHash: await argon2.hash(temporaryPassword),
        mustChangePassword: true,
      },
    });
    const delivery = await this.sendAccessEmail(
      target,
      organizationId,
      temporaryPassword,
      'reset',
    );
    return { id: target.id, email: target.email, ...delivery };
  }

  private async sendAccessEmail(
    user: { fullName: string; email: string },
    organizationId: string,
    temporaryPassword: string,
    kind: 'created' | 'reset',
  ): Promise<{ emailSent: boolean; emailError?: string }> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { name: true },
    });
    const base = this.config.get<string>('CORS_ORIGIN') ?? 'http://localhost:3000';
    const { subject, html } = buildAccountEmail({
      fullName: user.fullName,
      email: user.email,
      organizationName: org?.name ?? '',
      temporaryPassword,
      loginUrl: `${base.replace(/\/$/, '')}/login`,
      kind,
    });
    const res = await this.mail.send([user.email], subject, html);
    return res.sent
      ? { emailSent: true }
      : { emailSent: false, emailError: res.error };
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
