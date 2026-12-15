import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Request } from 'express';
import { Role } from '@prisma/client';
import { AuthUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

export interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
  fullName: string;
  organizationId: string;
  organizationName: string;
}

/** Extrait le JWT depuis le cookie HttpOnly `access_token`. */
const cookieExtractor = (req: Request): string | null => {
  if (req && req.cookies && typeof req.cookies['access_token'] === 'string') {
    return req.cookies['access_token'];
  }
  return null;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([cookieExtractor]),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_SECRET') ?? 'change_me_jwt_secret',
    });
  }

  // Lit le compte en base à chaque requête : un compte désactivé ou un mot de
  // passe temporaire à remplacer doivent prendre effet sans attendre l'expiration du jeton.
  async validate(payload: JwtPayload): Promise<AuthUser> {
    const account = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { isActive: true, mustChangePassword: true },
    });
    if (!account || !account.isActive) {
      throw new UnauthorizedException('Compte inactif ou introuvable.');
    }
    return {
      mustChangePassword: account.mustChangePassword,
      userId: payload.sub,
      email: payload.email,
      role: payload.role,
      fullName: payload.fullName,
      organizationId: payload.organizationId,
      organizationName: payload.organizationName,
    };
  }
}
