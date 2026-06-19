import {
  Connector,
  NormalizationResult,
  NormalizedSettlement,
  RowError,
} from './connector.types';
import {
  parseAmountToFcfa,
  parseFlexibleDate,
  pick,
} from '../parsing/csv.util';

/**
 * Connecteur "banque" pour les règlements partenaires.
 * Format type (séparateur `,`) :
 * SETTLEMENT_REF,GROSS_AMOUNT,FEES,NET_AMOUNT,PARTNER,CHANNEL,SETTLEMENT_DATE
 */
export class BankSettlementConnector
  implements Connector<NormalizedSettlement>
{
  readonly format = 'bank';

  normalize(
    rows: Array<Record<string, string>>,
  ): NormalizationResult<NormalizedSettlement> {
    const valid: NormalizedSettlement[] = [];
    const errors: RowError[] = [];

    rows.forEach((row, i) => {
      const line = i + 2;
      const partnerRef = pick(row, ['settlement_ref', 'partnerref', 'reference', 'ref']);
      const amount = parseAmountToFcfa(pick(row, ['gross_amount', 'amount', 'montant_brut']));
      const dateRaw = pick(row, ['settlement_date', 'date_reglement', 'value_date', 'date']);
      const partnerCode = pick(row, ['partner', 'partner_code', 'banque', 'bank']);

      if (!partnerRef) {
        errors.push({ line, reason: 'référence règlement manquante', raw: row });
        return;
      }
      if (amount === null) {
        errors.push({ line, reason: 'montant brut invalide', raw: row });
        return;
      }
      if (!partnerCode) {
        errors.push({ line, reason: 'partenaire manquant', raw: row });
        return;
      }
      const settlementDate = parseFlexibleDate(dateRaw);
      if (!settlementDate) {
        errors.push({ line, reason: `date invalide: "${dateRaw ?? ''}"`, raw: row });
        return;
      }

      const fees = parseAmountToFcfa(pick(row, ['fees', 'frais', 'commission'])) ?? 0n;
      const netAmount =
        parseAmountToFcfa(pick(row, ['net_amount', 'montant_net', 'net'])) ??
        amount - fees;

      valid.push({
        partnerRef,
        amount,
        netAmount,
        fees,
        currency: pick(row, ['currency', 'devise']) ?? 'XOF',
        partnerCode,
        channelCode: (pick(row, ['channel', 'canal', 'channel_code']) ?? 'TPE').toUpperCase(),
        settlementDate,
      });
    });

    return { valid, errors };
  }
}
