import { AlertStatus } from '@prisma/client';
import { ArrayMaxSize, ArrayNotEmpty, IsEnum, IsUUID } from 'class-validator';

/** Qualification en lot : une liste d'alertes, un même statut. */
export class QualifyBatchDto {
  @ArrayNotEmpty({ message: 'Sélectionnez au moins une alerte.' })
  @ArrayMaxSize(500, { message: 'Maximum 500 alertes par lot.' })
  @IsUUID('4', { each: true, message: "Identifiant d'alerte invalide." })
  ids!: string[];

  @IsEnum(AlertStatus, { message: 'Statut de qualification inconnu.' })
  status!: AlertStatus;
}
