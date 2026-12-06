import type { MicropaymentReceipt, SettlementRecord } from '../types/marketplace';
import { roundCurrency } from './dispatch';

export interface SettlementMetricsSummary {
  totalEscrowLockedUsd: number;
  totalMicropaymentSpendUsd: number;
  activeSettlementCount: number;
  settledSettlementCount: number;
  refundedSettlementCount: number;
  totalSettlementCount: number;
  settledGrossUsd: number;
  platformFeesUsd: number;
  providerPayoutsUsd: number;
  settledMicropaymentCount: number;
  mppCallCount: number;
  x402CallCount: number;
  mppSpendUsd: number;
  x402SpendUsd: number;
}

function roundMicro(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/**
 * Dynamically aggregates settlement and micropayment state into top-level
 * finance summary metrics for the Settlements view.
 */
export function computeSettlementMetricsSummary(
  settlements: SettlementRecord[],
  micropayments: MicropaymentReceipt[],
): SettlementMetricsSummary {
  let lockedUsdRaw = 0;
  let settledGrossRaw = 0;
  let platformFeesRaw = 0;
  let providerPayoutsRaw = 0;
  let activeSettlementCount = 0;
  let settledSettlementCount = 0;
  let refundedSettlementCount = 0;

  for (const record of settlements) {
    const gross = Number.isFinite(record.grossUsd) ? Math.max(0, record.grossUsd) : 0;
    const fee = Number.isFinite(record.platformFeeUsd) ? Math.max(0, record.platformFeeUsd) : 0;
    const payout = Number.isFinite(record.providerPayoutUsd)
      ? Math.max(0, record.providerPayoutUsd)
      : 0;

    if (record.status === 'locked') {
      activeSettlementCount += 1;
      lockedUsdRaw += gross;
    } else if (record.status === 'settled') {
      settledSettlementCount += 1;
      settledGrossRaw += gross;
      platformFeesRaw += fee;
      providerPayoutsRaw += payout;
    } else if (record.status === 'refunded') {
      refundedSettlementCount += 1;
    }
  }

  let settledMicropaymentCount = 0;
  let mppCallCount = 0;
  let x402CallCount = 0;
  let mppSpendRaw = 0;
  let x402SpendRaw = 0;

  for (const receipt of micropayments) {
    if (receipt.status !== 'settled') continue;
    const amount = Number.isFinite(receipt.amountUsd) ? Math.max(0, receipt.amountUsd) : 0;
    settledMicropaymentCount += 1;
    if (receipt.protocol === 'MPP') {
      mppCallCount += 1;
      mppSpendRaw += amount;
    } else {
      x402CallCount += 1;
      x402SpendRaw += amount;
    }
  }

  const mppSpendUsd = roundMicro(mppSpendRaw);
  const x402SpendUsd = roundMicro(x402SpendRaw);

  return {
    totalEscrowLockedUsd: roundCurrency(lockedUsdRaw),
    totalMicropaymentSpendUsd: roundMicro(mppSpendUsd + x402SpendUsd),
    activeSettlementCount,
    settledSettlementCount,
    refundedSettlementCount,
    totalSettlementCount: settlements.length,
    settledGrossUsd: roundCurrency(settledGrossRaw),
    platformFeesUsd: roundCurrency(platformFeesRaw),
    providerPayoutsUsd: roundCurrency(providerPayoutsRaw),
    settledMicropaymentCount,
    mppCallCount,
    x402CallCount,
    mppSpendUsd,
    x402SpendUsd,
  };
}
