import { Module } from '@nestjs/common';
import { MailService } from './mail.service';
import { AlertNotificationService } from './alert-notification.service';

/**
 * Notifications email sur alertes (RG-10 : simple relais, aucune action
 * corrective). SMS envisagé en perspective (fournisseur tiers non retenu).
 */
@Module({
  providers: [MailService, AlertNotificationService],
  exports: [AlertNotificationService],
})
export class NotificationsModule {}
