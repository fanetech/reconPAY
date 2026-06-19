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
 * Connecteur "mobile money" pour les transactions internes.
 * Format type : id_transaction;montant;canal;marchand;operateur;statut;date_operation
 * En-têtes tolérés via alias (FR/EN).
 */
export class MobileMoneyTransactionConnector
  implements Connector<NormalizedTransaction>
{
  readonly format = 'mobile_money';

  normalize(
    rows: Array<Record<string, string>>,
  ): NormalizationResult<NormalizedTransaction> {
    const valid: NormalizedTransaction[] = [];
    const errors: RowError[] = [];

    rows.forEach((row, i) => {
      const line = i + 2; // +1 en-tête, +1 base 1
      const externalRef = pick(row, ['id_transaction', 'transaction_id', 'externalref', 'reference', 'ref']);
      const amountRaw = pick(row, ['montant', 'amount', 'montant_fcfa']);
      const dateRaw = pick(row, ['date_operation', 'date', 'transaction_date', 'datetime']);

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
        currency: pick(row, ['devise', 'currency']) ?? 'XOF',
        channelCode: (pick(row, ['canal', 'channel', 'channel_code']) ?? 'MOBILE_MONEY').toUpperCase(),
        merchantExternalId: pick(row, ['marchand', 'merchant', 'merchant_id', 'mid']),
        partnerCode: pick(row, ['operateur', 'partenaire', 'partner', 'partner_code']),
        status: pick(row, ['statut', 'status']) ?? 'CAPTURED',
        transactionDate,
      });
    });

    return { valid, errors };
  }
}
