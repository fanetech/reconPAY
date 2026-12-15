import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';

/**
 * Envoi d'emails (notifications d'alertes). Dégradation gracieuse : sans
 * SMTP_HOST configuré, le service log un avertissement et n'envoie rien —
 * l'absence de configuration email ne doit jamais faire échouer l'évaluation
 * des alertes elle-même (RG-10 : détecter/alerter prime sur la notification).
 */
@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);
  private transporter: nodemailer.Transporter | null = null;
  private from = 'alertes@reconciliation.local';

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    const host = this.config.get<string>('SMTP_HOST') ?? '';
    if (!host) {
      this.logger.warn(
        'SMTP_HOST non configuré : les notifications email sont désactivées.',
      );
      return;
    }
    const port = parseInt(this.config.get<string>('SMTP_PORT') ?? '1025', 10);
    const user = this.config.get<string>('SMTP_USER') ?? '';
    const password = this.config.get<string>('SMTP_PASSWORD') ?? '';
    this.from =
      this.config.get<string>('SMTP_FROM') ?? 'alertes@reconciliation.local';
    const secure = this.config.get<string>('SMTP_SECURE') === 'true';

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: user ? { user, pass: password } : undefined,
    });
  }

  /**
   * Envoie un email texte/HTML. Ne lève jamais d'exception : le résultat est
   * retourné pour être journalisé par l'appelant (historique des envois).
   */
  async send(
    to: string[],
    subject: string,
    html: string,
  ): Promise<{ sent: boolean; error?: string }> {
    if (!this.transporter) {
      return { sent: false, error: 'Aucun serveur SMTP configuré.' };
    }
    // Reserved TLDs (RFC 2606) never route: skip them instead of bouncing at the relay.
    to = to.filter((a) => !/\.(test|invalid|example|localhost)$/i.test(a.trim()));
    if (to.length === 0) {
      return { sent: false, error: 'Aucun destinataire joignable.' };
    }
    try {
      await this.transporter.sendMail({
        from: this.from,
        to: to.join(', '),
        subject,
        html,
      });
      return { sent: true };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      this.logger.warn(`Échec d'envoi d'email (${subject}): ${error}`);
      return { sent: false, error };
    }
  }
}
