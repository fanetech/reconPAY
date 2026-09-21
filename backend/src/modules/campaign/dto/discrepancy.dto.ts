import { IsNotEmpty, IsOptional, IsString, Matches, MinLength } from 'class-validator';

/**
 * DTOs du workflow de traitement des écarts.
 *
 * La justification est obligatoire partout où une décision engage : un
 * ajustement financier non motivé serait inexploitable en audit (RG-08).
 */

export class ProposeAdjustmentDto {
  /**
   * Montant de l'ajustement proposé, en FCFA entiers transmis sous forme de
   * chaîne — cohérent avec la sérialisation BigInt du projet (les montants
   * circulent en string dans toute l'API).
   */
  @IsOptional()
  @Matches(/^-?\d+$/, {
    message: 'Le montant doit être un entier en FCFA (sans décimale).',
  })
  amountGap?: string;

  @IsString()
  @IsNotEmpty({ message: 'Une justification est requise.' })
  @MinLength(5, { message: 'La justification doit être explicite (5 caractères minimum).' })
  comment!: string;
}

export class RejectAdjustmentDto {
  @IsString()
  @IsNotEmpty({ message: 'Un motif de refus est requis.' })
  @MinLength(5, { message: 'Le motif doit être explicite (5 caractères minimum).' })
  comment!: string;
}

export class DiscardDto {
  @IsString()
  @IsNotEmpty({ message: 'Une justification est requise.' })
  @MinLength(5, { message: 'La justification doit être explicite (5 caractères minimum).' })
  comment!: string;
}

export class EscalateDiscrepancyDto {
  @IsOptional()
  @IsString()
  comment?: string;
}
