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
