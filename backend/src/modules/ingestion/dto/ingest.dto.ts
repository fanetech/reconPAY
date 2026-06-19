import { IsIn, IsOptional, IsString } from 'class-validator';

const SUPPORTED_FORMATS = ['mobile_money', 'bank'] as const;

export class IngestDto {
  /** Format source du fichier, déterminant le connecteur de normalisation. */
  @IsIn(SUPPORTED_FORMATS, {
    message: `format doit être l'un de: ${SUPPORTED_FORMATS.join(', ')}`,
  })
  format!: (typeof SUPPORTED_FORMATS)[number];

  /** Code partenaire par défaut si absent des lignes (optionnel). */
  @IsOptional()
  @IsString()
  defaultPartnerCode?: string;
}

/** Rapport d'ingestion retourné à l'appelant. */
export interface IngestionReport {
  fileName: string;
  format: string;
  totalRows: number;
  inserted: number;
  skippedDuplicates: number;
  invalidRows: number;
  errors: Array<{ line: number; reason: string }>;
}
