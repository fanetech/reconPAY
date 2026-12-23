import { Injectable, Logger } from '@nestjs/common';
import { Alert, AlertSeverity, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { MailService } from './mail.service';
import {
  AlertRule,
  DEFAULT_NOTIFICATION_CONFIG,
  NOTIFICATION_CONFIG_DESCRIPTION,
  NOTIFICATION_CONFIG_KEY,
  NotificationConfig,
} from '../alerting/alert-rules';

const APP_URL = process.env.FRONTEND_PUBLIC_URL ?? 'http://localhost:3000';

/**
 * Rôles notifiés selon la criticité — repli utilisé quand une règle ne
 * déclare pas explicitement `recipientRoles` (règles créées avant l'ajout
 * de ce champ, rétrocompatibilité). INFO ne notifie jamais (pas de bruit).
 */
const RECIPIENT_ROLES: Record<AlertSeverity, Role[]> = {
  INFO: [],
  WARNING: [Role.ANALYST, Role.SUPERVISOR],
  CRITICAL: [Role.ANALYST, Role.SUPERVISOR, Role.ADMIN],
};

const SEVERITY_LABEL: Record<AlertSeverity, string> = {
  INFO: 'Information',
  WARNING: 'Avertissement',
  CRITICAL: 'Critique',
};

/** Couleur d'accent de l'email selon la criticité (bandeau + pastille). */
const SEVERITY_COLOR: Record<AlertSeverity, string> = {
  INFO: '#2563eb',
  WARNING: '#d97706',
  CRITICAL: '#dc2626',
};

/** Libellés métier des métriques, pour un objet d'email lisible. */
const METRIC_LABEL: Record<string, string> = {
  autoMatchRate: 'Taux de rapprochement automatique',
  failureRateByPaymentMethod: "Taux d'échec par moyen de paiement",
  failureRateByCategory: "Taux d'échec par canal (ancienne règle)",
  openDiscrepancies: 'Écarts ouverts',
  avgLatencyDays: 'Latence moyenne',
  partnerOutstandingDays: 'Retard de versement partenaire',
  partnerOutstandingAmount: 'Montant non versé par un partenaire',
};

/** Échappe les valeurs interpolées dans le HTML de l'email. */
function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Notifie par email les utilisateurs concernés dès qu'une alerte est créée,
 * avec un rappel périodique tant qu'elle reste OPEN (non qualifiée). RG-10 :
 * ceci est un simple relais d'information, aucune action corrective — un
 * échec d'envoi n'affecte jamais la détection/l'évaluation des alertes.
 *
 * Déduplication par clé STABLE (scope:targetId:metric), pas par Alert.id :
 * le moteur d'alertes supprime et recrée les alertes OPEN à chaque cycle
 * d'évaluation (nouvel id à chaque fois) même si la condition n'a pas changé
 * — sans cette dédup, un email partirait à chaque cycle (toutes les 10 min).
 */
@Injectable()
export class AlertNotificationService {
  private readonly logger = new Logger(AlertNotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly mail: MailService,
  ) {}

  private async loadConfig(
    organizationId: string,
  ): Promise<NotificationConfig> {
    const row = await this.prisma.ruleConfig.findUnique({
      where: {
        organizationId_key: {
          organizationId,
          key: NOTIFICATION_CONFIG_KEY,
        },
      },
    });
    if (row) return row.value as unknown as NotificationConfig;
    const created = await this.prisma.ruleConfig.create({
      data: {
        organizationId,
        key: NOTIFICATION_CONFIG_KEY,
        value: DEFAULT_NOTIFICATION_CONFIG as unknown as Prisma.InputJsonValue,
        description: NOTIFICATION_CONFIG_DESCRIPTION,
      },
    });
    return created.value as unknown as NotificationConfig;
  }

  /**
   * Notifie si dû (première apparition ou rappel après expiration du
   * délai). `rule` est la règle ayant déclenché l'alerte — son champ
   * `recipientRoles`, s'il est renseigné, prime sur le mapping par défaut
   * selon la criticité (permet un routage configurable règle par règle).
   */
  async notifyIfDue(
    alert: Alert,
    organizationId: string,
    rule: AlertRule,
  ): Promise<void> {
    if (alert.severity === AlertSeverity.INFO) return;

    const config = await this.loadConfig(organizationId);
    if (!config.enabled) return;

    const key = `alerting:notified:${alert.scope}:${alert.targetId}:${alert.metric}`;
    const alreadyNotified = await this.redis.getJson<boolean>(key);
    if (alreadyNotified) return;

    const roles =
      rule.recipientRoles && rule.recipientRoles.length > 0
        ? rule.recipientRoles
        : RECIPIENT_ROLES[alert.severity];
    const recipients = await this.prisma.user.findMany({
      where: { organizationId, isActive: true, role: { in: roles } },
      select: { email: true },
    });
    const emails = recipients.map((r) => r.email);
    if (emails.length === 0) return;

    const context = (alert.context ?? {}) as {
      explanation?: string;
      category?: string | null;
      sourceLabel?: string;
    };

    const campaign = alert.campaignId
      ? await this.prisma.campaign.findUnique({
          where: { id: alert.campaignId },
          select: { name: true },
        })
      : null;

    const metricLabel = METRIC_LABEL[alert.metric] ?? alert.metric;
    const severityLabel = SEVERITY_LABEL[alert.severity];
    const target = context.sourceLabel ?? context.category ?? null;

    const subject = `[${severityLabel}] ${metricLabel}${
      campaign ? ` — ${campaign.name}` : ''
    }`;

    const html = this.buildAlertEmail({
      severity: alert.severity,
      severityLabel,
      metricLabel,
      campaignName: campaign?.name ?? null,
      target,
      explanation: context.explanation ?? 'Un seuil de surveillance a été franchi.',
      detectedAt: alert.detectedAt,
    });

    const result = await this.mail.send(emails, subject, html);

    // Journal d'envoi : trace conservée même si l'alerte est recalculée
    // ensuite (l'historique doit rester consultable). Une écriture ratée ne
    // doit pas empêcher la déduplication ci-dessous.
    try {
      await this.prisma.notificationLog.create({
        data: {
          organizationId,
          campaignId: alert.campaignId,
          campaignName: campaign?.name ?? null,
          severity: alert.severity,
          metric: alert.metric,
          targetLabel: target,
          subject,
          recipients: emails,
          status: result.sent ? 'SENT' : 'FAILED',
          errorMessage: result.error ?? null,
        },
      });
    } catch (e) {
      this.logger.warn(
        `Journalisation de la notification échouée : ${e instanceof Error ? e.message : e}`,
      );
    }

    // Un envoi en échec ne pose pas la clé de déduplication : la prochaine
    // évaluation pourra réessayer plutôt que d'attendre le délai de rappel.
    if (!result.sent) return;

    const ttlSeconds = Math.max(1, config.reminderHours) * 3600;
    await this.redis.setJson(key, true, ttlSeconds);
    this.logger.log(
      `Notification envoyée pour ${key} à ${emails.length} destinataire(s).`,
    );
  }

  /**
   * Corps HTML de l'email d'alerte. Mise en forme volontairement simple
   * (tableaux, styles en ligne, pas de CSS externe) : c'est le seul rendu
   * fiable dans les clients de messagerie (Gmail, Outlook…).
   */
  private buildAlertEmail(data: {
    severity: AlertSeverity;
    severityLabel: string;
    metricLabel: string;
    campaignName: string | null;
    target: string | null;
    explanation: string;
    detectedAt: Date;
  }): string {
    const color = SEVERITY_COLOR[data.severity];
    const detectedAt = data.detectedAt.toLocaleString('fr-FR', {
      dateStyle: 'long',
      timeStyle: 'short',
    });

    const row = (label: string, value: string): string => `
      <tr>
        <td style="padding:8px 0;color:#64748b;font-size:14px;width:180px;">${escapeHtml(label)}</td>
        <td style="padding:8px 0;color:#0f172a;font-size:14px;font-weight:500;">${escapeHtml(value)}</td>
      </tr>`;

    return `<!DOCTYPE html>
<html lang="fr">
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:8px;overflow:hidden;border:1px solid #e2e8f0;">

          <tr><td style="height:4px;background-color:${color};"></td></tr>

          <tr>
            <td style="padding:28px 32px 8px 32px;">
              <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:${color};color:#ffffff;font-size:12px;font-weight:600;letter-spacing:0.3px;text-transform:uppercase;">
                ${escapeHtml(data.severityLabel)}
              </span>
              <h1 style="margin:16px 0 4px 0;font-size:20px;line-height:1.3;color:#0f172a;font-weight:600;">
                ${escapeHtml(data.metricLabel)}
              </h1>
              <p style="margin:0;font-size:15px;line-height:1.6;color:#475569;">
                ${escapeHtml(data.explanation)}
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding:20px 32px 8px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e2e8f0;">
                ${data.campaignName ? row('Campagne', data.campaignName) : ''}
                ${data.target ? row('Périmètre concerné', data.target) : ''}
                ${row('Détectée le', detectedAt)}
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 32px 32px 32px;">
              <a href="${APP_URL}/alerts"
                 style="display:inline-block;padding:11px 22px;background-color:#0f172a;color:#ffffff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:500;">
                Consulter l'alerte
              </a>
            </td>
          </tr>

          <tr>
            <td style="padding:18px 32px;background-color:#f8fafc;border-top:1px solid #e2e8f0;">
              <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;">
                Cette alerte a été générée automatiquement par le moteur de règles
                et de seuils. Le système signale la situation ; l'analyse et la
                décision restent à votre appréciation.
              </p>
              <p style="margin:8px 0 0 0;font-size:12px;color:#94a3b8;">
                Plateforme de réconciliation des transactions de paiement
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  }
}
