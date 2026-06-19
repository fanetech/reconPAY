/**
 * Générateur de données synthétiques (J1, réutilisé en J4/J5).
 *
 * Produit deux CSV cohérents dans `prisma/sample-data/` :
 *  - transactions internes (format "bank" + "mobile_money"),
 *  - règlements partenaires correspondants,
 * avec saisonnalités (heure, jour de semaine) et ~5 % d'écarts injectés
 * (transactions sans règlement, frais inattendus, décalages de date, doublons).
 *
 * Usage : npm run generate:data -- [jours] [txParJour]
 */
import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';

interface SeedTx {
  ref: string;
  amount: number;
  channel: string;
  merchant: string;
  partner: string;
  status: string;
  date: Date;
}

const OUT_DIR = join(__dirname, 'sample-data');

const PARTNERS = ['ECOBANK', 'BOA', 'ORANGE_MONEY', 'MOOV_MONEY'];
const MERCHANTS = ['MID-0001', 'MID-0002', 'MID-0003', 'MID-0004', 'MID-0005'];
const BANK_CHANNELS = ['TPE', 'ECOMMERCE'];
const MM_CHANNELS = ['MOBILE_MONEY'];

// Profil horaire (poids relatifs sur 24h) : pic midi + soirée.
const HOUR_WEIGHTS = [
  1, 1, 1, 1, 2, 4, 8, 14, 20, 24, 28, 34, 38, 32, 26, 24, 26, 30, 36, 40, 34, 22, 12, 5,
];
// Profil hebdo (lundi=0 … dimanche=6) : creux le dimanche.
const DOW_WEIGHTS = [1.0, 1.05, 1.05, 1.1, 1.2, 1.15, 0.6];

function weightedHour(): number {
  const total = HOUR_WEIGHTS.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let h = 0; h < 24; h++) {
    r -= HOUR_WEIGHTS[h];
    if (r <= 0) return h;
  }
  return 12;
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function fmtIso(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function feesFor(channel: string, amount: number): number {
  // Barème structurel connu (RG-02) : ~1.5 % TPE/ecom, ~1 % mobile money.
  const rate = channel === 'MOBILE_MONEY' ? 0.01 : 0.015;
  return Math.round(amount * rate);
}

function main(): void {
  const days = parseInt(process.argv[2] ?? '30', 10);
  const txPerDay = parseInt(process.argv[3] ?? '300', 10);
  const discrepancyRate = 0.05;

  mkdirSync(OUT_DIR, { recursive: true });

  const now = new Date();
  const startDay = new Date(now);
  startDay.setUTCDate(now.getUTCDate() - days);

  const bankTx: SeedTx[] = [];
  const mmTx: SeedTx[] = [];
  let seq = 0;

  for (let d = 0; d < days; d++) {
    const day = new Date(startDay);
    day.setUTCDate(startDay.getUTCDate() + d);
    const dow = (day.getUTCDay() + 6) % 7; // lundi=0
    const count = Math.round(txPerDay * DOW_WEIGHTS[dow]);

    for (let i = 0; i < count; i++) {
      seq++;
      const isMobile = Math.random() < 0.45;
      const channel = isMobile ? pick(MM_CHANNELS) : pick(BANK_CHANNELS);
      const partner = isMobile
        ? pick(['ORANGE_MONEY', 'MOOV_MONEY'])
        : pick(['ECOBANK', 'BOA']);
      const date = new Date(day);
      date.setUTCHours(weightedHour(), Math.floor(Math.random() * 60), Math.floor(Math.random() * 60));
      const amount = (Math.floor(Math.random() * 200) + 1) * 500; // multiples de 500 FCFA

      const tx: SeedTx = {
        ref: `${isMobile ? 'MM' : 'BK'}-${date.getUTCFullYear()}${String(seq).padStart(7, '0')}`,
        amount,
        channel,
        merchant: pick(MERCHANTS),
        partner,
        status: 'CAPTURED',
        date,
      };
      (isMobile ? mmTx : bankTx).push(tx);
    }
  }

  const allTx = [...bankTx, ...mmTx];

  // ---- Génération des règlements + injection d'écarts (~5 %) ----
  const bankSettlements: string[] = [];
  const mmSettlements: string[] = [];
  let missingPartner = 0;
  let feeAnomaly = 0;
  let timingShift = 0;
  let duplicated = 0;

  for (const tx of allTx) {
    const roll = Math.random();
    // 5 % d'écarts : on ne génère pas de règlement (MISSING_PARTNER).
    if (roll < discrepancyRate) {
      missingPartner++;
      continue;
    }

    let fees = feesFor(tx.channel, tx.amount);
    const settleDate = new Date(tx.date);
    settleDate.setUTCDate(settleDate.getUTCDate() + 1); // J+1 normal

    // Sous-écarts additionnels sur ~5 % des règlements générés.
    const subRoll = Math.random();
    if (subRoll < 0.02) {
      fees += Math.round(tx.amount * 0.03); // frais anormaux (FEES)
      feeAnomaly++;
    } else if (subRoll < 0.035) {
      settleDate.setUTCDate(settleDate.getUTCDate() + 4); // hors fenêtre (TIMING)
      timingShift++;
    }

    const net = tx.amount - fees;
    const ref = `STL-${tx.ref}`;
    const isMobile = tx.channel === 'MOBILE_MONEY';

    if (isMobile) {
      // format mobile money : ref_reglement;montant_brut;commission;montant_net;operateur;canal;date_reglement
      mmSettlements.push(
        `${ref};${tx.amount};${fees};${net};${tx.partner};${tx.channel};${fmtIso(settleDate)}`,
      );
      // doublon occasionnel (DUPLICATE)
      if (subRoll >= 0.035 && subRoll < 0.045) {
        mmSettlements.push(
          `${ref}-DUP;${tx.amount};${fees};${net};${tx.partner};${tx.channel};${fmtIso(settleDate)}`,
        );
        duplicated++;
      }
    } else {
      // format banque : SETTLEMENT_REF,GROSS_AMOUNT,FEES,NET_AMOUNT,PARTNER,CHANNEL,SETTLEMENT_DATE
      bankSettlements.push(
        `${ref},${tx.amount},${fees},${net},${tx.partner},${tx.channel},${fmtIso(settleDate)}`,
      );
      if (subRoll >= 0.035 && subRoll < 0.045) {
        bankSettlements.push(
          `${ref}-DUP,${tx.amount},${fees},${net},${tx.partner},${tx.channel},${fmtIso(settleDate)}`,
        );
        duplicated++;
      }
    }
  }

  // ---- Écriture des fichiers ----
  // Transactions banque (séparateur virgule)
  const bankTxCsv = [
    'REFERENCE,AMOUNT,CURRENCY,CHANNEL,MERCHANT_ID,STATUS,VALUE_DATE',
    ...bankTx.map(
      (t) => `${t.ref},${t.amount},XOF,${t.channel},${t.merchant},${t.status},${fmtIso(t.date)}`,
    ),
  ].join('\n');

  // Transactions mobile money (séparateur point-virgule)
  const mmTxCsv = [
    'id_transaction;montant;devise;canal;marchand;operateur;statut;date_operation',
    ...mmTx.map(
      (t) =>
        `${t.ref};${t.amount};XOF;${t.channel};${t.merchant};${t.partner};${t.status};${fmtIso(t.date)}`,
    ),
  ].join('\n');

  const bankStlCsv = [
    'SETTLEMENT_REF,GROSS_AMOUNT,FEES,NET_AMOUNT,PARTNER,CHANNEL,SETTLEMENT_DATE',
    ...bankSettlements,
  ].join('\n');

  const mmStlCsv = [
    'ref_reglement;montant_brut;commission;montant_net;operateur;canal;date_reglement',
    ...mmSettlements,
  ].join('\n');

  writeFileSync(join(OUT_DIR, 'transactions_bank.csv'), bankTxCsv);
  writeFileSync(join(OUT_DIR, 'transactions_mobile_money.csv'), mmTxCsv);
  writeFileSync(join(OUT_DIR, 'settlements_bank.csv'), bankStlCsv);
  writeFileSync(join(OUT_DIR, 'settlements_mobile_money.csv'), mmStlCsv);

  // eslint-disable-next-line no-console
  console.log(`Données générées dans ${OUT_DIR} :
  - transactions banque        : ${bankTx.length}
  - transactions mobile money  : ${mmTx.length}
  - règlements banque          : ${bankSettlements.length}
  - règlements mobile money    : ${mmSettlements.length}
  Écarts injectés (~5%) : ${missingPartner} sans règlement, ${feeAnomaly} frais anormaux, ${timingShift} hors fenêtre, ${duplicated} doublons.`);
}

main();
