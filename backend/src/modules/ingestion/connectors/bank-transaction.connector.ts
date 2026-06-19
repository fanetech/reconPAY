import {
  Connector,
  NormalizationResult,
  NormalizedTransaction,
  RowError,
} from './connector.types';
import {
  parseAmountToFcfa,
  parseFlexibleDate,
  pick,
} from '../parsing/csv.util';

/**
 * Connecteur "banque" pour les transactions internes.
 * Format type (séparateur souvent `,`) :
 * REFERENCE,AMOUNT,CURRENCY,CHANNEL,MERCHANT_ID,MCC,STATUS,VALUE_DATE
 */
export class BankTransactionConnector
  implements Connector<NormalizedTransaction>
{
  readonly format = 'bank';

  normalize(
    rows: Array<Record<string, string>>,
  ): NormalizationResult<NormalizedTransaction> {
    const valid: NormalizedTransaction[] = [];
    const errors: RowError[] = [];

    rows.forEach((row, i) => {
      const line = i + 2;
      const externalRef = pick(row, ['reference', 'ref', 'externalref', 'transaction_id', 'id']);
      const amountRaw = pick(row, ['amount', 'montant']);
      const dateRaw = pick(row, ['value_date', 'date_valeur', 'transaction_date', 'date']);

      if (!externalRef) {
        errors.push({ line, reason: 'référence transaction manquante', raw: row });
        return;
      }
      const amount = parseAmountToFcfa(amountRaw);
      if (amount === null) {
        errors.push({ line, reason: `montant invalide: "${amountRaw ?? ''}"`, raw: row });
        return;
      }
      const transactionDate = parseFlexibleDate(dateRaw);
      if (!transactionDate) {
        errors.push({ line, reason: `date invalide: "${dateRaw ?? ''}"`, raw: row });
        return;
      }

      valid.push({
        externalRef,
        amount,
        currency: pick(row, ['currency', 'devise']) ?? 'XOF',
        channelCode: (pick(row, ['channel', 'canal', 'channel_code']) ?? 'TPE').toUpperCase(),
        merchantExternalId: pick(row, ['merchant_id', 'merchant', 'mid', 'marchand']),
        partnerCode: pick(row, ['partner', 'partner_code', 'banque', 'bank']),
        status: pick(row, ['status', 'statut']) ?? 'CAPTURED',
        transactionDate,
      });
    });

    return { valid, errors };
  }
}
