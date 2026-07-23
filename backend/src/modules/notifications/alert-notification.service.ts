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

    const context = (alert.context ?? {}) as { explanation?: string };
    const subject = `[${SEVERITY_LABEL[alert.severity]}] Alerte réconciliation — ${alert.metric}`;
    const html = `
      <p><strong>${context.explanation ?? 'Une alerte a été déclenchée.'}</strong></p>
      <p>Criticité : ${SEVERITY_LABEL[alert.severity]}</p>
      <p><a href="${APP_URL}/alerts">Consulter les alertes</a></p>
    `;

    await this.mail.send(emails, subject, html);

    const ttlSeconds = Math.max(1, config.reminderHours) * 3600;
    await this.redis.setJson(key, true, ttlSeconds);
    this.logger.log(
      `Notification envoyée pour ${key} à ${emails.length} destinataire(s).`,
    );
  }
}
