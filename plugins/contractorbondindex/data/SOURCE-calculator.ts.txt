import type { StateData, TradeData } from "./data";

export type CreditTier = "excellent" | "good" | "fair";
export type EntityType = "sole" | "entity";

export interface StateCalcInput {
  state: StateData;
  trade: TradeData;
  annualRevenue: number;
  annualPayroll: number;
  creditTier: CreditTier;
  entityType: EntityType;
}

export interface StateCalcResult {
  statutoryInitialFee: number;
  statutoryRenewalFee: number;
  licenseCycleYears: number;
  requiredBondAmount: number;
  llcExtraBondAmount: number;
  bondAnnualLow: number;
  bondAnnualHigh: number;
  glAnnualLow: number;
  glAnnualHigh: number;
  wcAnnualLow: number;
  wcAnnualHigh: number;
  totalYearOneLow: number;
  totalYearOneHigh: number;
  wcTriggered: boolean;
}

const BOND_RATE_BANDS: Record<CreditTier, [number, number]> = {
  excellent: [0.005, 0.015],
  good: [0.015, 0.03],
  fair: [0.03, 0.06],
};

export function resolveAzVolumeBond(annualRevenue: number): number {
  if (annualRevenue <= 150000) return 5000;
  if (annualRevenue <= 500000) return 15000;
  if (annualRevenue <= 1000000) return 25000;
  if (annualRevenue <= 5000000) return 50000;
  if (annualRevenue <= 10000000) return 75000;
  return 100000;
}

export function calculateStateCosts(input: StateCalcInput): StateCalcResult {
  const { state, trade, annualRevenue, annualPayroll, creditTier, entityType } = input;
  const ov = state.tradeOverrides[trade.slug];

  const appFee = ov?.overrideAppFee !== undefined ? ov.overrideAppFee : state.fees.applicationFee;
  const initFee = ov?.overrideInitialFee !== undefined
    ? ov.overrideInitialFee
    : (entityType === "sole" ? state.fees.initialLicenseFeeSole : state.fees.initialLicenseFeeEntity);
  const statutoryInitialFee = Math.round((appFee + initFee) * 100) / 100;

  const statutoryRenewalFee = ov?.overrideRenewalFee !== undefined
    ? ov.overrideRenewalFee
    : (entityType === "sole" ? state.fees.renewalFeeSole : state.fees.renewalFeeEntity);

  let requiredBondAmount = ov ? ov.bondAmount : (trade.slug === "general-contractor" ? state.bond.generalAmount : state.bond.specialtyAmount);
  if (state.slug === "arizona" && ov?.volumeBondTiers) {
    requiredBondAmount = resolveAzVolumeBond(annualRevenue);
  }
  const llcExtraBondAmount = entityType === "entity" ? (state.bond.llcExtraBond || 0) : 0;
  const totalBondFace = requiredBondAmount + llcExtraBondAmount;

  const [bLowRate, bHighRate] = BOND_RATE_BANDS[creditTier];
  const bondAnnualLow = totalBondFace > 0 ? Math.max(100, Math.round(totalBondFace * bLowRate)) : 0;
  const bondAnnualHigh = totalBondFace > 0 ? Math.max(150, Math.round(totalBondFace * bHighRate)) : 0;

  const revFactor = Math.max(0.85, Math.min(4.5, 0.75 + (annualRevenue / 250000) * 0.35));
  const stateRiskFactor = state.slug === "new-york" ? 1.55 : (state.slug === "california" || state.slug === "florida" ? 1.18 : 1.0);

  const glAnnualLow = Math.round(trade.glMonthlyLow * 12 * revFactor * stateRiskFactor);
  const glAnnualHigh = Math.round(trade.glMonthlyHigh * 12 * revFactor * stateRiskFactor);

  const zeroEmpMandatory = state.insurance.wcMandatoryZeroEmployeesTrades.includes(trade.slug);
  const wcTriggered = annualPayroll > 0 || zeroEmpMandatory;
  const effectivePayroll = annualPayroll > 0 ? annualPayroll : (zeroEmpMandatory ? 45000 : 0);

  const wcAnnualLow = wcTriggered ? Math.max(650, Math.round((effectivePayroll / 100) * trade.wcRatePer100Low)) : 0;
  const wcAnnualHigh = wcTriggered ? Math.max(1100, Math.round((effectivePayroll / 100) * trade.wcRatePer100High)) : 0;

  const totalYearOneLow = Math.round(statutoryInitialFee + bondAnnualLow + glAnnualLow + wcAnnualLow);
  const totalYearOneHigh = Math.round(statutoryInitialFee + bondAnnualHigh + glAnnualHigh + wcAnnualHigh);

  return {
    statutoryInitialFee,
    statutoryRenewalFee,
    licenseCycleYears: state.licenseCycleYears,
    requiredBondAmount,
    llcExtraBondAmount,
    bondAnnualLow,
    bondAnnualHigh,
    glAnnualLow,
    glAnnualHigh,
    wcAnnualLow,
    wcAnnualHigh,
    totalYearOneLow,
    totalYearOneHigh,
    wcTriggered,
  };
}
