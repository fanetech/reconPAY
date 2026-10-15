import {
  IsDefined,
  IsEnum,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';
import { CampaignType } from '@prisma/client';

export class CreateCampaignDto {
  @IsString()
  @MinLength(2)
  name!: string;

  @IsEnum(CampaignType)
  type!: CampaignType;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  periodStart?: string;

  @IsOptional()
  @IsString()
  periodEnd?: string;
}

export class UpdateRulesDto {
  // Objet de règles complet (cf. MatchingRules). @IsDefined pour survivre au
  // ValidationPipe whitelist.
  @IsDefined()
  rules!: Record<string, unknown>;
}

/**
 * Édition des informations de base d'une campagne : nom, catégorie, période.
 * Le `type` (Transaction↔Règlement) n'est volontairement pas modifiable
 * après création — les règles par défaut et les sources déjà créées en
 * dépendent, le changer casserait la cohérence de la campagne.
 */
export class UpdateCampaignDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  periodStart?: string;

  @IsOptional()
  @IsString()
  periodEnd?: string;
}
