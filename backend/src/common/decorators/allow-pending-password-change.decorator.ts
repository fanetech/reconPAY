import { SetMetadata } from '@nestjs/common';

export const ALLOW_PENDING_PASSWORD_CHANGE_KEY = 'allowPendingPasswordChange';

/**
 * Autorise un endpoint pour un compte dont le mot de passe temporaire n'a pas
 * encore été remplacé (changement du mot de passe, profil, déconnexion).
 */
export const AllowPendingPasswordChange = () =>
  SetMetadata(ALLOW_PENDING_PASSWORD_CHANGE_KEY, true);
