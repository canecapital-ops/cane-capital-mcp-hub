export interface IftaCalcResult {
  taxableGallons: number;
  netTaxableGallons: number;
  baseTax: number;
  surchargeTax: number;
  totalNetTax: number;
  isCredit: boolean;
}

export function calculateIftaNetTax(params: {
  milesInState: number;
  fleetMpg: number;
  gallonsPurchasedInState: number;
  dieselRate: number;
  surchargeRate?: number;
}): IftaCalcResult {
  const miles = Math.max(0, Number(params.milesInState) || 0);
  const mpg = Math.max(0.1, Number(params.fleetMpg) || 6.5);
  const purchased = Math.max(0, Number(params.gallonsPurchasedInState) || 0);
  const rate = Math.max(0, Number(params.dieselRate) || 0);
  const surcharge = Math.max(0, Number(params.surchargeRate) || 0);

  const taxableGallons = miles / mpg;
  const netTaxableGallons = taxableGallons - purchased;
  const baseTax = netTaxableGallons * rate;
  const surchargeTax = taxableGallons * surcharge;
  const totalNetTax = baseTax + surchargeTax;

  return {
    taxableGallons: round2(taxableGallons),
    netTaxableGallons: round2(netTaxableGallons),
    baseTax: round2(baseTax),
    surchargeTax: round2(surchargeTax),
    totalNetTax: round2(totalNetTax),
    isCredit: totalNetTax < 0,
  };
}

export function lookupUcrFee(params: {
  vehicles: number;
  entityType: "carrier" | "broker";
  brackets: { code: string; label: string; minVehicles: number; maxVehicles: number | null; carrierFee: number; brokerFee: number }[];
}) {
  if (params.entityType === "broker") {
    const b1 = params.brackets[0];
    return { bracket: b1, fee: b1.brokerFee };
  }
  const v = Math.max(0, Math.floor(Number(params.vehicles) || 0));
  const match =
    params.brackets.find((b) => v >= b.minVehicles && (b.maxVehicles === null || v <= b.maxVehicles)) ||
    params.brackets[params.brackets.length - 1];
  return { bracket: match, fee: match.carrierFee };
}

export function calculateAuthorityStartupCost(params: {
  authorityCount: number;
  boc3Fee: number;
  ucrFee: number;
  insuranceDownPayment: number;
  irpPlatesEstimate: number;
  eldHardwareUpfront: number;
}) {
  const fmcsaFiling = Math.max(1, Math.floor(params.authorityCount || 1)) * 300;
  const total =
    fmcsaFiling +
    Math.max(0, params.boc3Fee || 0) +
    Math.max(0, params.ucrFee || 0) +
    Math.max(0, params.insuranceDownPayment || 0) +
    Math.max(0, params.irpPlatesEstimate || 0) +
    Math.max(0, params.eldHardwareUpfront || 0);
  return {
    fmcsaFiling: round2(fmcsaFiling),
    totalUpfront: round2(total),
  };
}

export function calculateOwnerOperatorCpm(params: {
  monthlyMiles: number;
  truckPayment: number;
  insuranceMonthly: number;
  eldLoadBoardMonthly: number;
  permitsComplianceMonthly: number;
  dieselPricePerGal: number;
  mpg: number;
  maintenancePerMile: number;
  tiresPerMile: number;
  driverPayPerMile: number;
  targetProfitMarginPct: number;
}) {
  const miles = Math.max(1, Number(params.monthlyMiles) || 10000);
  const fixedMonthly =
    Math.max(0, params.truckPayment) +
    Math.max(0, params.insuranceMonthly) +
    Math.max(0, params.eldLoadBoardMonthly) +
    Math.max(0, params.permitsComplianceMonthly);
  const fixedCpm = fixedMonthly / miles;
  const fuelCpm = Math.max(0, params.dieselPricePerGal) / Math.max(0.1, params.mpg);
  const variableCpm =
    fuelCpm +
    Math.max(0, params.maintenancePerMile) +
    Math.max(0, params.tiresPerMile) +
    Math.max(0, params.driverPayPerMile);
  const totalCpm = fixedCpm + variableCpm;
  const margin = Math.min(0.8, Math.max(0, (Number(params.targetProfitMarginPct) || 0) / 100));
  const targetRatePerMile = margin < 1 ? totalCpm / (1 - margin) : totalCpm;

  return {
    fixedMonthly: round2(fixedMonthly),
    fixedCpm: round4(fixedCpm),
    fuelCpm: round4(fuelCpm),
    variableCpm: round4(variableCpm),
    totalCpm: round4(totalCpm),
    targetRatePerMile: round4(targetRatePerMile),
    monthlyBreakEvenRevenue: round2(totalCpm * miles),
  };
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}
