import { RefundMethod } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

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

  /**
   * Remboursement déjà effectué auprès du client (DUPLICATE et
   * MISSING_PARTNER seulement). La plateforme n'émet aucun paiement : elle
   * consigne le mode utilisé, le montant et la référence, puis un
   * superviseur valide comme pour tout ajustement (RG-06/07).
   */
  @IsOptional()
  @IsEnum(RefundMethod, { message: 'Mode de remboursement invalide.' })
  refundMethod?: RefundMethod;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, {
    message: 'Le montant remboursé doit être un entier positif en FCFA.',
  })
  refundAmount?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  refundReference?: string;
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

/**
 * Action en lot, volontairement restreinte à trois gestes mécaniques : la
 * prise en charge, l'écart, et la proposition directe d'un TIMING déjà
 * motivé par le moteur (même geste que le bouton individuel « Valider le
 * délai » — passe en attente de validation, RG-06 s'applique toujours).
 * Proposer/valider un ajustement financier (FEES) reste individuel — chacun
 * engage un chiffrage ou une décision RG-06/07 propre à une ligne, qu'un lot
 * masquerait.
 */
export class BatchActionDto {
  @ArrayNotEmpty({ message: 'Sélectionnez au moins un écart.' })
  @ArrayMaxSize(500, { message: 'Maximum 500 écarts par lot.' })
  @IsUUID('4', { each: true, message: "Identifiant d'écart invalide." })
  ids!: string[];

  @IsIn(['take', 'discard', 'validate-timing'], {
    message: 'Action de lot inconnue.',
  })
  action!: 'take' | 'discard' | 'validate-timing';

  /** Requis pour `discard` (justification, RG-08) ; ignoré sinon. */
  @IsOptional()
  @IsString()
  @MinLength(5, { message: 'La justification doit être explicite (5 caractères minimum).' })
  comment?: string;
}
