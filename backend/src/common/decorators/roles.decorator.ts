import { SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';

export const ROLES_KEY = 'roles';

/** Restreint l'accès d'un endpoint aux rôles indiqués (matrice §7). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
