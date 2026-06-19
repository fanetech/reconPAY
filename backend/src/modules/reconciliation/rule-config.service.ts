import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** Seuils de matching, lus depuis RuleConfig (ENF-15 — jamais en dur). */
export interface MatchingRules {
  amountToleranceFcfa: bigint;
  dateWindowBusinessDays: number;
}

@Injectable()
export class RuleConfigService {
  private readonly logger = new Logger(RuleConfigService.name);

  // Valeurs de repli si la règle est absente (le seed les crée normalement).
  private static readonly DEFAULTS: MatchingRules = {
    amountToleranceFcfa: 0n,
    dateWindowBusinessDays: 2,
  };

  constructor(private readonly prisma: PrismaService) {}

  /** Charge les règles de matching depuis la base. */
  async getMatchingRules(): Promise<MatchingRules> {
    const keys = [
      'matching.amountToleranceFcfa',
      'matching.dateWindowBusinessDays',
    ];
    const configs = await this.prisma.ruleConfig.findMany({
      where: { key: { in: keys } },
    });
    const byKey = new Map(configs.map((c) => [c.key, c.value]));

    const tolerance = byKey.get('matching.amountToleranceFcfa');
    const window = byKey.get('matching.dateWindowBusinessDays');

    return {
      amountToleranceFcfa:
        tolerance !== undefined && tolerance !== null
          ? BigInt(Math.round(Number(tolerance)))
          : RuleConfigService.DEFAULTS.amountToleranceFcfa,
      dateWindowBusinessDays:
        window !== undefined && window !== null
          ? Number(window)
          : RuleConfigService.DEFAULTS.dateWindowBusinessDays,
    };
  }
}
