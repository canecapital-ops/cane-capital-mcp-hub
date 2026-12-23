import fs from 'node:fs';
import path from 'node:path';

export interface StateSource {
  label: string;
  url: string;
}

export interface StateFaq {
  q: string;
  a: string;
}

export interface StateRecord {
  slug: string;
  name: string;
  code: string;
  region: string;
  lastVerifiedDate: string;
  domesticFormationFee: number;
  domesticNotes: string;
  foreignQualificationFee: number;
  foreignNotes: string;
  initialReportFee: number;
  reportFrequency: 'annual' | 'biennial' | 'none';
  reportFee: number;
  annualFranchiseOrMinTax: number;
  franchiseTaxNotes: string;
  reportDueSchedule: string;
  latePenalty: string;
  processingNotes: string;
  publicationRequirement: boolean;
  publicationNotes: string;
  sources: StateSource[];
  faqs: StateFaq[];
}

export interface AffiliateVendor {
  id: string;
  name: string;
  officialUrl: string;
  raOfficialUrl: string;
  trackingUrl: string | null;
  formationFee: number;
  formationLabel: string;
  firstYearRaIncluded: boolean;
  raRenewalAnnual: number;
  multiStateRaAnnual: number;
  multiStateThreshold: number | null;
  privacyByDefault: boolean;
  bestFor: string;
  highlight: string;
  ctaLabel: string;
  network: string;
}

export interface AffiliatesFile {
  lastVerifiedDate: string;
  subIdParam: string;
  vendors: AffiliateVendor[];
}

export interface CostBreakdown {
  filingFee: number;
  initialReportFee: number;
  recurringReportsCount: number;
  recurringReportsTotal: number;
  franchiseTaxTotal: number;
  statutoryYear1: number;
  statutoryTotal: number;
  raTotal: number;
  grandTotal: number;
}

const ROOT = process.cwd();

export function loadAllStates(): StateRecord[] {
  const dir = path.join(ROOT, 'data', 'states');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
  return files.map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as StateRecord);
}

export function loadAffiliates(): AffiliatesFile {
  const p = path.join(ROOT, 'data', 'affiliates.json');
  return JSON.parse(fs.readFileSync(p, 'utf8')) as AffiliatesFile;
}

export function calculateStatutoryCost(
  state: StateRecord,
  options: {
    mode: 'domestic' | 'foreign';
    years: number;
    raAnnualCost?: number;
    raFirstYearFree?: boolean;
  }
): CostBreakdown {
  const years = Math.max(1, Math.min(10, Math.round(options.years)));
  const filingFee = options.mode === 'foreign' ? state.foreignQualificationFee : state.domesticFormationFee;
  const initialReportFee = state.initialReportFee;

  let recurringReportsCount = 0;
  if (state.reportFrequency === 'annual') {
    recurringReportsCount = Math.max(0, years - 1);
  } else if (state.reportFrequency === 'biennial') {
    recurringReportsCount = Math.floor(years / 2);
  }

  const recurringReportsTotal = Number((recurringReportsCount * state.reportFee).toFixed(2));
  const franchiseTaxTotal = Number((years * state.annualFranchiseOrMinTax).toFixed(2));
  const statutoryYear1 = Number((filingFee + initialReportFee + state.annualFranchiseOrMinTax).toFixed(2));
  const statutoryTotal = Number((filingFee + initialReportFee + recurringReportsTotal + franchiseTaxTotal).toFixed(2));

  const raAnnual = options.raAnnualCost ?? 0;
  const raYears = options.raFirstYearFree ? Math.max(0, years - 1) : years;
  const raTotal = Number((raAnnual * raYears).toFixed(2));
  const grandTotal = Number((statutoryTotal + raTotal).toFixed(2));

  return {
    filingFee,
    initialReportFee,
    recurringReportsCount,
    recurringReportsTotal,
    franchiseTaxTotal,
    statutoryYear1,
    statutoryTotal,
    raTotal,
    grandTotal
  };
}

export function formatUsd(amount: number): string {
  const hasCents = Math.abs(amount - Math.round(amount)) > 0.001;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0
  }).format(amount);
}
