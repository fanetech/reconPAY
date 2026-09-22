import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsNotEmpty,
  IsString,
  IsUUID,
  MinLength,
} from 'class-validator';

/**
 * Escalade en lot : une sélection d'alertes, une note d'investigation
 * commune. La note est obligatoire — c'est elle qui dit au superviseur
 * pourquoi ces alertes lui sont transmises (RG-08).
 */
export class EscalateBatchDto {
  @ArrayNotEmpty({ message: 'Sélectionnez au moins une alerte.' })
  @ArrayMaxSize(500, { message: 'Maximum 500 alertes par lot.' })
  @IsUUID('4', { each: true, message: "Identifiant d'alerte invalide." })
  ids!: string[];

  @IsString()
  @IsNotEmpty({ message: "Une note d'investigation est requise." })
  @MinLength(5, {
    message: "La note d'investigation doit être explicite (5 caractères minimum).",
  })
  note!: string;
}
