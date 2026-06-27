import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';

export type Severity = 'INFO' | 'WARNING' | 'CRITICAL';

export interface ChannelPoint {
  timestamp: string;
  value: number;
}

export interface ChannelDetectionResult {
  channel_code: string;
  metric: string;
  is_anomaly: boolean;
  severity: Severity;
  score: number;
  observed: number;
  expected: number;
  lower: number;
  upper: number;
  explanation: string;
}

export interface MerchantDetectionResult {
  merchant_id: string;
  is_anomaly: boolean;
  severity: Severity;
  score: number;
  explanation: string;
}

/** Client du service IA interne (FastAPI). Jamais exposé au front (§3). */
@Injectable()
export class AiClientService {
  private readonly logger = new Logger(AiClientService.name);
  private readonly baseUrl: string;

  constructor(config: ConfigService, private readonly http: HttpService) {
    this.baseUrl =
      config.get<string>('aiServiceUrl') ?? 'http://localhost:8000';
  }

  async detectChannel(
    channelCode: string,
    metric: string,
    series: ChannelPoint[],
  ): Promise<ChannelDetectionResult | null> {
    try {
      const { data } = await firstValueFrom(
        this.http.post<ChannelDetectionResult>(
          `${this.baseUrl}/detect/channel`,
          { channel_code: channelCode, metric, series },
          { timeout: 5000 },
        ),
      );
      return data;
    } catch (e) {
      this.logger.warn(
        `detectChannel(${channelCode}) échec: ${e instanceof Error ? e.message : e}`,
      );
      return null;
    }
  }

  /** Matching flou IA entre entrées non appariées. Renvoie [] si IA indispo. */
  async fuzzyMatch(
    left: Array<{ id: string; ref: string; amount: number }>,
    right: Array<{ id: string; ref: string; amount: number }>,
  ): Promise<Array<{ left_id: string; right_id: string; score: number; reason: string }>> {
    try {
      const { data } = await firstValueFrom(
        this.http.post<{ pairs: Array<{ left_id: string; right_id: string; score: number; reason: string }> }>(
          `${this.baseUrl}/ai/fuzzy-match`,
          { left, right, amount_tolerance_pct: 2 },
          { timeout: 8000 },
        ),
      );
      return data.pairs ?? [];
    } catch (e) {
      this.logger.warn(`fuzzyMatch échec: ${e instanceof Error ? e.message : e}`);
      return [];
    }
  }

  async detectMerchant(features: {
    merchant_id: string;
    volume: number;
    avg_amount: number;
    distinct_customers: number;
    night_ratio: number;
  }): Promise<MerchantDetectionResult | null> {
    try {
      const { data } = await firstValueFrom(
        this.http.post<MerchantDetectionResult>(
          `${this.baseUrl}/detect/merchant`,
          features,
          { timeout: 5000 },
        ),
      );
      return data;
    } catch (e) {
      this.logger.warn(
        `detectMerchant(${features.merchant_id}) échec: ${e instanceof Error ? e.message : e}`,
      );
      return null;
    }
  }

  /** Réentraîne le modèle marchand avec le feedback (RG-12). */
  async retrainMerchant(
    normalSamples: number[][],
    contamination = 0.05,
  ): Promise<{ retrained: boolean; training_size: number; added_samples: number } | null> {
    try {
      const { data } = await firstValueFrom(
        this.http.post<{
          retrained: boolean;
          training_size: number;
          added_samples: number;
        }>(
          `${this.baseUrl}/ai/retrain/merchant`,
          { normal_samples: normalSamples, contamination },
          { timeout: 15000 },
        ),
      );
      return data;
    } catch (e) {
      this.logger.warn(
        `retrainMerchant échec: ${e instanceof Error ? e.message : e}`,
      );
      return null;
    }
  }
}
