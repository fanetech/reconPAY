import {
  IsDefined,
  IsEnum,
  IsObject,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { LedgerSide, SourceKind } from '@prisma/client';

/**
 * Mapping colonne source -> champ du canevas (LedgerEntry).
 * Ex. { "externalRef": "REFERENCE", "amount": "AMOUNT", "valueDate": "VALUE_DATE" }
 */
export interface ColumnMapping {
  externalRef?: string;
  amount?: string;
  currency?: string;
  valueDate?: string;
  category?: string;
  counterparty?: string;
  label?: string;
}

export class CreateSourceDto {
  @IsEnum(SourceKind)
  kind!: SourceKind;

  @IsEnum(LedgerSide)
  side!: LedgerSide;

  @IsString()
  @MinLength(2)
  label!: string;

  // Mapping colonne->champ (optionnel à la création, complété à l'upload).
  @IsOptional()
  @IsObject()
  columnMapping?: ColumnMapping;

  // Config spécifique (vide pour CSV/EXCEL ; credentials pour SQL/API au Lot 5).
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;
}

export class CommitBatchDto {
  @IsDefined()
  @IsString()
  batchId!: string;
}
