const escapeHtml = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export interface AccountEmailInput {
  fullName: string;
  email: string;
  organizationName: string;
  temporaryPassword: string;
  loginUrl: string;
  kind: 'created' | 'reset';
}

/** Email d'accès : identifiant, mot de passe temporaire et consigne de changement. */
export function buildAccountEmail(input: AccountEmailInput): {
  subject: string;
  html: string;
} {
  const intro =
    input.kind === 'created'
      ? `Un compte reconPAY vient de vous être créé pour la structure <strong>${escapeHtml(input.organizationName)}</strong>.`
      : `Votre accès à reconPAY (structure <strong>${escapeHtml(input.organizationName)}</strong>) a été réinitialisé par un administrateur.`;
  return {
    subject:
      input.kind === 'created'
        ? 'Votre compte reconPAY'
        : 'Réinitialisation de votre accès reconPAY',
    html: `
<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;color:#111827">
  <p>Bonjour ${escapeHtml(input.fullName)},</p>
  <p>${intro}</p>
  <table style="border-collapse:collapse;margin:16px 0">
    <tr><td style="padding:4px 12px 4px 0;color:#6b7280">Identifiant</td><td><strong>${escapeHtml(input.email)}</strong></td></tr>
    <tr><td style="padding:4px 12px 4px 0;color:#6b7280">Mot de passe temporaire</td><td><strong style="font-family:monospace;font-size:15px">${escapeHtml(input.temporaryPassword)}</strong></td></tr>
  </table>
  <p><a href="${escapeHtml(input.loginUrl)}" style="display:inline-block;background:#0f6b9e;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Se connecter</a></p>
  <p style="color:#b45309"><strong>À la première connexion, vous devrez choisir un nouveau mot de passe</strong> avant de pouvoir utiliser la plateforme.</p>
  <p style="color:#6b7280;font-size:12px">Ne transmettez ce mot de passe à personne. Si vous n'êtes pas concerné par ce message, ignorez-le et prévenez votre administrateur.</p>
</div>`,
  };
}
