import { Injectable, BadRequestException } from '@nestjs/common';
import {
  Connector,
  NormalizedSettlement,
  NormalizedTransaction,
} from './connector.types';
import { MobileMoneyTransactionConnector } from './mobile-money-transaction.connector';
import { BankTransactionConnector } from './bank-transaction.connector';
import { MobileMoneySettlementConnector } from './mobile-money-settlement.connector';
import { BankSettlementConnector } from './bank-settlement.connector';

export type SourceFormat = 'mobile_money' | 'bank';

@Injectable()
export class ConnectorRegistry {
  private readonly txConnectors = new Map<
    SourceFormat,
    Connector<NormalizedTransaction>
  >([
    ['mobile_money', new MobileMoneyTransactionConnector()],
    ['bank', new BankTransactionConnector()],
  ]);

  private readonly settlementConnectors = new Map<
    SourceFormat,
    Connector<NormalizedSettlement>
  >([
    ['mobile_money', new MobileMoneySettlementConnector()],
    ['bank', new BankSettlementConnector()],
  ]);

  getTransactionConnector(format: string): Connector<NormalizedTransaction> {
    const c = this.txConnectors.get(format as SourceFormat);
    if (!c) {
      throw new BadRequestException(
        `Format de transaction inconnu: "${format}". Formats supportés: ${[...this.txConnectors.keys()].join(', ')}`,
      );
    }
    return c;
  }

  getSettlementConnector(format: string): Connector<NormalizedSettlement> {
    const c = this.settlementConnectors.get(format as SourceFormat);
    if (!c) {
      throw new BadRequestException(
        `Format de règlement inconnu: "${format}". Formats supportés: ${[...this.settlementConnectors.keys()].join(', ')}`,
      );
    }
    return c;
  }
}
