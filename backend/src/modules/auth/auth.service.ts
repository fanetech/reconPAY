import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtPayload } from './jwt.strategy';
import { RegisterOrganizationDto } from './dto/register.dto';
import { DEFAULT_RULE_CONFIGS } from './default-rule-configs';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  /** Vérifie les identifiants et renvoie un JWT signé + le profil. */
  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { organization: { select: { id: true, name: true } } },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Identifiants invalides.');
    }
    const valid = await argon2.verify(user.passwordHash, password);
    if (!valid) {
      throw new UnauthorizedException('Identifiants invalides.');
    }
    return this.issueToken(user);
  }

  /**
   * Inscription d'une structure : crée l'organisation, son créateur (ADMIN)
   * et ses règles/seuils par défaut, puis connecte le créateur. L'ADMIN crée
   * ensuite les comptes SUPERVISOR et ANALYST de sa structure (écran Admin).
   */
  async registerOrganization(dto: RegisterOrganizationDto) {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (existing) {
      throw new BadRequestException('Un utilisateur avec cet email existe déjà.');
    }
    const passwordHash = await argon2.hash(dto.password);

    const user = await this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: { name: dto.organizationName.trim() },
      });
      // Règles/seuils par défaut de la structure (paramétrables ensuite).
      await tx.ruleConfig.createMany({
        data: DEFAULT_RULE_CONFIGS.map((r) => ({
          organizationId: org.id,
          key: r.key,
          value: r.value,
          description: r.description,
        })),
      });
      return tx.user.create({
        data: {
          organizationId: org.id,
          email: dto.email,
          fullName: dto.fullName,
          role: Role.ADMIN, // le créateur administre sa structure
          passwordHash,
        },
        include: { organization: { select: { id: true, name: true } } },
      });
    });

    return this.issueToken(user);
  }

  private async issueToken(user: {
    id: string;
    email: string;
    fullName: string;
    role: Role;
    mustChangePassword: boolean;
    organization: { id: string; name: string };
  }) {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      organizationId: user.organization.id,
      organizationName: user.organization.name,
    };
    const token = await this.jwt.signAsync(payload);
    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        organizationId: user.organization.id,
        organizationName: user.organization.name,
        mustChangePassword: user.mustChangePassword,
      },
    };
  }

  /**
   * Changement du mot de passe par l'utilisateur lui-même. Vérifie l'ancien
   * (le temporaire reçu par email, à la première connexion), refuse un
   * nouveau identique, et lève l'obligation de changement.
   */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Compte inactif ou introuvable.');
    }
    if (!(await argon2.verify(user.passwordHash, currentPassword))) {
      throw new BadRequestException('Mot de passe actuel incorrect.');
    }
    if (currentPassword === newPassword) {
      throw new BadRequestException(
        'Le nouveau mot de passe doit être différent de l’actuel.',
      );
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        passwordHash: await argon2.hash(newPassword),
        mustChangePassword: false,
      },
    });
  }
}
