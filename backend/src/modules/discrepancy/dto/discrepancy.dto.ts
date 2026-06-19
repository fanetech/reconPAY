import { IsEnum, IsOptional, IsString } from 'class-validator';
import { DiscrepancyStatus, DiscrepancyType } from '@prisma/client';

/** Qualification d'un écart (CU-06) : confirmer/ajuster le type + commentaire. */
export class QualifyDiscrepancyDto {
  @IsEnum(DiscrepancyType)
  type!: DiscrepancyType;

  @IsOptional()
  @IsString()
  comment?: string;
}

/** Résolution d'un écart (CU-07). */
export class ResolveDiscrepancyDto {
  // RESOLVED (clôture simple) | TO_ADJUST (nécessite validation superviseur RG-06)
  // | DISCARDED (écarté)
  @IsEnum(DiscrepancyStatus)
  status!: DiscrepancyStatus;

  @IsOptional()
  @IsString()
  comment?: string;
}

export class CommentDto {
  @IsOptional()
  @IsString()
  comment?: string;
}
