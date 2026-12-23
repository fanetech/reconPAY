/**
 * Banc d'évaluation du moteur d'alertes.
 *
 * Le moteur est déterministe, mais « déterministe » ne veut pas dire « juste » :
 * un seuil mal placé produit des alertes inutiles ou en laisse passer. Ce banc
 * mesure donc ce que le moteur attrape réellement, sur un jeu où l'on connaît
 * la vérité terrain — chaque canal est généré soit sain, soit dégradé.
 *
 * Protocole : pour chaque scénario, on génère N canaux dont une fraction est
 * anormale, on historise une période « normale », on injecte la dégradation,
 * on évalue, puis on compare les alertes émises aux canaux réellement dégradés.
 *
 * On compare deux configurations sur les MÊMES données :
 *   - seuil FIXE     : la valeur métier saisie par l'administrateur,
 *   - seuil ADAPTATIF : calibré sur l'historique de chaque canal.
 *
 * Usage : npx ts-node prisma/evaluate-alerting.ts
 */
import { PrismaClient } from '@prisma/client';
import {
  AlertRule,
  adaptiveThreshold,
  compare,
} from '../src/modules/alerting/alert-rules';
import { medianAbsoluteDeviation } from '../src/modules/indicators/indicator-history.service';

const prisma = new PrismaClient();

/** Un canal du jeu d'essai, avec sa vérité terrain. */
interface Channel {
  name: string;
  /** Taux d'échec « ordinaire » de ce canal, hors incident. */
  baseline: number;
  /** Taux d'échec observé au moment de l'évaluation. */
  observed: number;
  /** Série historique (relevés antérieurs à l'incident). */
  history: number[];
  /** Vérité terrain : ce canal est-il réellement en incident ? */
  degraded: boolean;
}

interface ConfusionMatrix {
  truePositives: number;
  falsePositives: number;
  trueNegatives: number;
  falseNegatives: number;
}

interface Metrics extends ConfusionMatrix {
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
}

/** Générateur pseudo-aléatoire déterministe : le banc doit être reproductible. */
function makeRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/**
 * Construit un jeu de canaux. Les canaux sains oscillent autour de leur
 * baseline ; les canaux dégradés subissent une hausse franche du taux d'échec
 * au moment de l'évaluation, après une période historique normale.
 */
function buildChannels(
  count: number,
  degradedRatio: number,
  historyLength: number,
  degradationFactor: number,
  rand: () => number,
): Channel[] {
  const channels: Channel[] = [];
  for (let i = 0; i < count; i++) {
    // Baselines hétérogènes : c'est précisément ce qu'un seuil unique ignore.
    // Un canal peut vivre normalement à 2 % comme à 18 % d'échec.
    const baseline = 0.02 + rand() * 0.16;
    const noise = () => Math.max(0, baseline + (rand() - 0.5) * baseline * 0.3);
    const history = Array.from({ length: historyLength }, noise);
    const degraded = i < Math.round(count * degradedRatio);
    const observed = degraded
      ? Math.min(1, baseline * degradationFactor)
      : noise();
    channels.push({
      name: `CANAL_${String(i).padStart(3, '0')}`,
      baseline,
      observed,
      history,
      degraded,
    });
  }
  return channels;
}

/** Applique une règle à chaque canal et confronte le résultat à la vérité terrain. */
function evaluateRule(channels: Channel[], rule: AlertRule): Metrics {
  const m: ConfusionMatrix = {
    truePositives: 0,
    falsePositives: 0,
    trueNegatives: 0,
    falseNegatives: 0,
  };

  for (const c of channels) {
    let threshold = rule.threshold;
    if (rule.mode === 'ADAPTIVE') {
      const minSamples = rule.minSamples ?? 10;
      if (c.history.length >= minSamples) {
        const sorted = [...c.history].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const median =
          sorted.length % 2 === 0
            ? (sorted[mid - 1] + sorted[mid]) / 2
            : sorted[mid];
        threshold = adaptiveThreshold(rule, median, medianAbsoluteDeviation(c.history));
      }
      // Sinon : repli sur le seuil fixe, comme le fait le moteur.
    }

    const alerted = compare(c.observed, rule.operator, threshold);
    if (alerted && c.degraded) m.truePositives++;
    else if (alerted && !c.degraded) m.falsePositives++;
    else if (!alerted && c.degraded) m.falseNegatives++;
    else m.trueNegatives++;
  }

  const precision =
    m.truePositives + m.falsePositives > 0
      ? m.truePositives / (m.truePositives + m.falsePositives)
      : 0;
  const recall =
    m.truePositives + m.falseNegatives > 0
      ? m.truePositives / (m.truePositives + m.falseNegatives)
      : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const total =
    m.truePositives + m.falsePositives + m.trueNegatives + m.falseNegatives;
  const accuracy = total > 0 ? (m.truePositives + m.trueNegatives) / total : 0;

  return { ...m, precision, recall, f1, accuracy };
}

const pct = (v: number): string => `${(v * 100).toFixed(1)} %`;

function printTable(title: string, rows: Array<{ label: string; m: Metrics }>): void {
  console.log(`\n${title}`);
  console.log(
    '  ┌─────────────────────────┬──────────┬──────────┬──────────┬─────┬─────┬─────┬─────┐',
  );
  console.log(
    '  │ Configuration           │ Précision│  Rappel  │    F1    │ VP  │ FP  │ FN  │ VN  │',
  );
  console.log(
    '  ├─────────────────────────┼──────────┼──────────┼──────────┼─────┼─────┼─────┼─────┤',
  );
  for (const { label, m } of rows) {
    console.log(
      `  │ ${label.padEnd(23)} │ ${pct(m.precision).padStart(8)} │ ${pct(m.recall).padStart(8)} │ ` +
        `${pct(m.f1).padStart(8)} │ ${String(m.truePositives).padStart(3)} │ ` +
        `${String(m.falsePositives).padStart(3)} │ ${String(m.falseNegatives).padStart(3)} │ ` +
        `${String(m.trueNegatives).padStart(3)} │`,
    );
  }
  console.log(
    '  └─────────────────────────┴──────────┴──────────┴──────────┴─────┴─────┴─────┴─────┘',
  );
}

async function main(): Promise<void> {
  const CHANNELS = 200;
  const DEGRADED_RATIO = 0.15;
  const HISTORY = 30;

  console.log('══════════════════════════════════════════════════════════════');
  console.log("  ÉVALUATION DU MOTEUR D'ALERTES");
  console.log('══════════════════════════════════════════════════════════════');
  console.log(`  Canaux simulés       : ${CHANNELS}`);
  console.log(`  Canaux en incident   : ${Math.round(CHANNELS * DEGRADED_RATIO)} (vérité terrain)`);
  console.log(`  Relevés historiques  : ${HISTORY} par canal`);
  console.log('  Baselines            : hétérogènes (2 % à 18 % d\'échec ordinaire)');

  // Trois intensités d'incident : une panne franche est facile à voir, une
  // dérive légère est le cas qui sépare vraiment les deux approches.
  const scenarios = [
    { label: 'Panne franche (×5)', factor: 5 },
    { label: 'Incident net (×3)', factor: 3 },
    { label: 'Dérive légère (×2)', factor: 2 },
  ];

  const summary: Array<{ scenario: string; fixed: Metrics; adaptive: Metrics }> = [];

  for (const [i, scenario] of scenarios.entries()) {
    const rand = makeRandom(42 + i);
    const channels = buildChannels(
      CHANNELS,
      DEGRADED_RATIO,
      HISTORY,
      scenario.factor,
      rand,
    );

    const fixedRule: AlertRule = {
      metric: 'failureRateByPaymentMethod',
      operator: 'GT',
      threshold: 0.2, // le seuil métier par défaut du projet
      severity: 'CRITICAL',
    };
    const adaptiveRule: AlertRule = {
      ...fixedRule,
      mode: 'ADAPTIVE',
      k: 3,
      minSamples: 10,
    };

    const fixed = evaluateRule(channels, fixedRule);
    const adaptive = evaluateRule(channels, adaptiveRule);

    printTable(`▶ Scénario : ${scenario.label}`, [
      { label: 'Seuil fixe (> 20 %)', m: fixed },
      { label: 'Seuil adaptatif (k=3)', m: adaptive },
    ]);

    summary.push({ scenario: scenario.label, fixed, adaptive });
  }

  console.log('\n══════════════════════════════════════════════════════════════');
  console.log('  LECTURE');
  console.log('══════════════════════════════════════════════════════════════');
  for (const s of summary) {
    const gain = s.adaptive.recall - s.fixed.recall;
    const cost = s.adaptive.precision - s.fixed.precision;
    console.log(
      `  ${s.scenario.padEnd(22)} rappel ${pct(s.fixed.recall)} → ${pct(s.adaptive.recall)} ` +
        `(${gain >= 0 ? '+' : ''}${(gain * 100).toFixed(1)} pts), ` +
        `précision ${pct(s.fixed.precision)} → ${pct(s.adaptive.precision)} ` +
        `(${cost >= 0 ? '+' : ''}${(cost * 100).toFixed(1)} pts)`,
    );
  }
  console.log(
    '\n  VP = vrai positif (incident détecté) · FP = fausse alerte\n' +
      '  FN = incident manqué · VN = canal sain correctement ignoré\n',
  );

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
