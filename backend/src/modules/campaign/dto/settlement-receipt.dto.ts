import {
  IsDateString,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

/**
 * Saisie d'un versement réellement reçu sur le compte bancaire pour un
 * partenaire (DataSource côté RIGHT). Montant en string (cohérent avec la
 * sérialisation BigInt globale du projet — FCFA, entier, sans décimales).
 */
export class CreateSettlementReceiptDto {
  @IsString()
  @Matches(/^[0-9]+$/, {
    message: 'Le montant doit être un entier positif (FCFA, sans décimales).',
  })
  amount!: string;

  @IsDateString()
  receivedAt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string;
}
