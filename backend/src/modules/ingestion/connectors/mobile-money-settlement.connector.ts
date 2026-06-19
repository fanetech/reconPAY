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
 * Connecteur "mobile money" pour les règlements partenaires.
 * Format type : ref_reglement;montant_brut;commission;montant_net;operateur;canal;date_reglement
 */
export class MobileMoneySettlementConnector
  implements Connector<NormalizedSettlement>
{
  readonly format = 'mobile_money';

  normalize(
    rows: Array<Record<string, string>>,
  ): NormalizationResult<NormalizedSettlement> {
    const valid: NormalizedSettlement[] = [];
    const errors: RowError[] = [];

    rows.forEach((row, i) => {
      const line = i + 2;
      const partnerRef = pick(row, ['ref_reglement', 'partnerref', 'reference', 'ref', 'settlement_ref']);
      const amount = parseAmountToFcfa(pick(row, ['montant_brut', 'amount', 'montant', 'gross_amount']));
      const dateRaw = pick(row, ['date_reglement', 'settlement_date', 'date']);
      const partnerCode = pick(row, ['operateur', 'partenaire', 'partner', 'partner_code']);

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

      const fees = parseAmountToFcfa(pick(row, ['commission', 'fees', 'frais'])) ?? 0n;
      const netAmount =
        parseAmountToFcfa(pick(row, ['montant_net', 'net_amount', 'net'])) ??
        amount - fees;

      valid.push({
        partnerRef,
        amount,
        netAmount,
        fees,
        currency: pick(row, ['devise', 'currency']) ?? 'XOF',
        partnerCode,
        channelCode: (pick(row, ['canal', 'channel', 'channel_code']) ?? 'MOBILE_MONEY').toUpperCase(),
        settlementDate,
      });
    });

    return { valid, errors };
  }
}
