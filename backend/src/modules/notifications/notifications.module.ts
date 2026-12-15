import { Module } from '@nestjs/common';
import { MailService } from './mail.service';
import { AlertNotificationService } from './alert-notification.service';
import { NotificationLogService } from './notification-log.service';
import { NotificationLogController } from './notification-log.controller';

/**
 * Notifications email sur alertes (RG-10 : simple relais, aucune action
 * corrective) + historique consultable des envois. SMS envisagé en
 * perspective (fournisseur tiers non retenu).
 */
@Module({
  controllers: [NotificationLogController],
  providers: [MailService, AlertNotificationService, NotificationLogService],
  exports: [AlertNotificationService, MailService],
})
export class NotificationsModule {}
