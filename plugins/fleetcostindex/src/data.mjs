// FleetCostIndex read-only MCP data & calculator module.
// Mirrors fleetcostindex.com's calculators.ts exactly against bundled FMCSA, UCR, and 13-state IFTA primary-source JSON files.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA_DIR = path.resolve(import.meta.dirname, "../data");
const DATASET_PATH = path.join(DATA_DIR, "fleet-cost-dataset.json");
const rawDataset = fs.readFileSync(DATASET_PATH, "utf8");
export const DATASET_SHA256 = crypto.createHash("sha256").update(rawDataset).digest("hex");
export const dataset = JSON.parse(rawDataset);

export const fmcsa = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "federal/fmcsa-authority.json"), "utf8"));
export const ucr = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "federal/ucr-fees.json"), "utf8"));
export const iftaStates = fs.readdirSync(path.join(DATA_DIR, "states"))
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "states", f), "utf8")));

const SITE = "https://fleetcostindex.com";
const UTM = "utm_source=mcp&utm_medium=plugin&utm_campaign=fleetcostindex";
const DISCLAIMER =
  "Informational estimate compiled from cited FMCSA, UCR Plan, and IFTA, Inc. publications. Not legal, DOT compliance, tax, or insurance advice. Verify current rates, quarterly IFTA matrices, and carrier insurance minimums with FMCSA, your base jurisdiction, or a qualified compliance advisor.";

function withUtm(urlPath) {
  const full = urlPath.startsWith("http") ? urlPath : SITE + urlPath;
  return full + (full.includes("?") ? "&" : "?") + UTM;
}

function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
function round4(n) { return Math.round((n + Number.EPSILON) * 10000) / 10000; }
const usd = (n) => "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: n % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 });

export function findIftaState(input) {
  const q = String(input || "").trim().toLowerCase();
  if (!q) return null;
  return iftaStates.find(
    (s) => s.slug === q || s.code.toLowerCase() === q || s.name.toLowerCase() === q || s.slug.replace(/-/g, " ") === q
  ) || null;
}

// --- Exact mirror of fleet-compliance/src/lib/calculators.ts ---
export function calculateIftaNetTax({ milesInState, fleetMpg, gallonsPurchasedInState, dieselRate, surchargeRate = 0 }) {
  const miles = Math.max(0, Number(milesInState) || 0);
  const mpg = Math.max(0.1, Number(fleetMpg) || 6.5);
  const purchased = Math.max(0, Number(gallonsPurchasedInState) || 0);
  const rate = Math.max(0, Number(dieselRate) || 0);
  const surcharge = Math.max(0, Number(surchargeRate) || 0);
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

export function lookupUcrFeeRaw({ vehicles, entityType, brackets }) {
  if (entityType === "broker") {
    const b1 = brackets[0];
    return { bracket: b1, fee: b1.brokerFee };
  }
  const v = Math.max(0, Math.floor(Number(vehicles) || 0));
  const match = brackets.find((b) => v >= b.minVehicles && (b.maxVehicles === null || v <= b.maxVehicles)) || brackets[brackets.length - 1];
  return { bracket: match, fee: match.carrierFee };
}

export function calculateAuthorityStartupCostRaw({ authorityCount, boc3Fee, ucrFee, insuranceDownPayment, irpPlatesEstimate, eldHardwareUpfront }) {
  const fmcsaFiling = Math.max(1, Math.floor(authorityCount || 1)) * fmcsa.fees.operatingAuthorityPerType;
  const total =
    fmcsaFiling +
    Math.max(0, boc3Fee || 0) +
    Math.max(0, ucrFee || 0) +
    Math.max(0, insuranceDownPayment || 0) +
    Math.max(0, irpPlatesEstimate || 0) +
    Math.max(0, eldHardwareUpfront || 0);
  return { fmcsaFiling: round2(fmcsaFiling), totalUpfront: round2(total) };
}

export function calculateOwnerOperatorCpmRaw(params) {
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

export function listCoverage() {
  const text = [
    "FleetCostIndex Coverage (" + dataset.recordCount + " verified records)",
    "Figure type: Statutory federal FMCSA fees & CFR insurance minimums, official UCR Plan fee brackets (2026 & 2027), and published 4Q 2026 IFTA diesel fuel tax rates for 13 states (plus illustrative owner-operator CPM and startup-cost models).",
    "- FMCSA insurance/authority categories (" + fmcsa.insuranceMinimums.length + "): " + fmcsa.insuranceMinimums.map((m) => m.id).join(", "),
    "- UCR registration years: " + Object.keys(ucr.years).join(", "),
    "- IFTA states (" + iftaStates.length + "): " + iftaStates.map((s) => s.code + " (" + s.name + ")").join(", "),
    "Dataset modified: " + dataset.dateModified,
    "Calculators: UCR (" + withUtm("/ucr-fee-calculator/") + "), Authority Startup (" + withUtm("/dot-mc-authority-startup-cost-calculator/") + "), Insurance Minimums (" + withUtm("/trucking-insurance-minimums-calculator/") + "), Owner-Operator CPM (" + withUtm("/owner-operator-cost-per-mile-calculator/") + ")",
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      figureType: "statutory (FMCSA, UCR, IFTA) + illustrative (CPM & startup estimates)",
      fmcsaCategories: fmcsa.insuranceMinimums.map((m) => ({ id: m.id, entityType: m.entityType, vehicleType: m.vehicleType })),
      ucrYears: Object.keys(ucr.years),
      iftaStateCount: iftaStates.length,
      iftaStates: iftaStates.map((s) => ({ code: s.code, name: s.name, slug: s.slug, quarter: s.quarter, dieselRate: s.dieselRate, surchargeRate: s.surchargeRate, calculatorUrl: withUtm("/" + s.slug + "-ifta-fuel-tax-calculator/") })),
      lastVerifiedDate: dataset.dateModified,
      sources: [{ name: "FleetCostIndex Dataset", url: SITE + "/data/fleet-cost-dataset.json" }],
      calculatorUrl: withUtm("/ucr-fee-calculator/"),
      disclaimer: DISCLAIMER,
    },
  };
}

export function lookupUcrFee({ vehicles = 1, entityType = "carrier", year = "2027" }) {
  const yr = ucr.years[String(year)];
  if (!yr) {
    return {
      isError: true,
      text: "UCR year not covered: '" + year + "'. Covered years: " + Object.keys(ucr.years).join(", "),
      structured: { error: "not_covered", input: year, coveredYears: Object.keys(ucr.years) },
    };
  }
  const res = lookupUcrFeeRaw({ vehicles, entityType, brackets: yr.brackets });
  const calcUrl = withUtm("/ucr-fee-calculator/");
  const sources = [{ name: ucr.sourceName, url: ucr.sourceUrl }];
  const text = [
    year + " UCR Fee (" + (entityType === "broker" ? "Broker / Leasing Company" : vehicles + " vehicle(s), Motor Carrier") + ")",
    "Figure type: Statutory UCR Plan fee bracket.",
    "- Bracket: " + res.bracket.code + " (" + res.bracket.label + ")",
    "- Statutory annual UCR fee: " + usd(res.fee),
    "- Effective date: " + yr.effectiveDate + " | Due before: " + yr.dueBefore,
    "- Note: " + ucr.federalRegisterNote,
    "Verified: " + ucr.lastVerifiedDate,
    "Source: " + ucr.sourceName + " (" + ucr.sourceUrl + ")",
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      year: String(year), entityType, vehicles,
      figureType: "statutory",
      figures: {
        ucrFeeUsd: { value: res.fee, type: "statutory" },
        bracketCode: res.bracket.code,
        bracketLabel: res.bracket.label,
      },
      effectiveDate: yr.effectiveDate,
      dueBefore: yr.dueBefore,
      lastVerifiedDate: ucr.lastVerifiedDate,
      sources,
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function lookupFmcsaRequirements({ categoryId }) {
  const sources = Object.entries(fmcsa.sources).map(([name, url]) => ({ name, url }));
  const calcUrl = withUtm("/trucking-insurance-minimums-calculator/");
  if (categoryId) {
    const match = fmcsa.insuranceMinimums.find((m) => m.id === categoryId);
    if (!match) {
      return {
        isError: true,
        text: "FMCSA category not found: '" + categoryId + "'. Valid IDs: " + fmcsa.insuranceMinimums.map((m) => m.id).join(", "),
        structured: { error: "not_found", input: categoryId, validIds: fmcsa.insuranceMinimums.map((m) => m.id) },
      };
    }
    const text = [
      "FMCSA Statutory Requirements: " + match.entityType + " (" + match.vehicleType + ")",
      "Figure type: Statutory federal FMCSA filing fees & 49 CFR insurance/surety minimums (market notes are illustrative broker practices, not federal law).",
      "- USDOT Number fee: " + usd(fmcsa.fees.usdotNumber) + " | Operating Authority (MC/FF/MX) per type: " + usd(fmcsa.fees.operatingAuthorityPerType),
      "- Statutory BIPD insurance minimum: " + usd(match.bipdMinimum),
      "- Statutory cargo minimum: " + usd(match.cargoMinimum),
      "- Statutory surety bond / trust fund minimum: " + usd(match.suretyBondMinimum),
      "- Required forms: " + match.forms + " (" + match.cfr + ")",
      "- Market note (illustrative, non-statutory): " + match.marketNote,
      "- BOC-3 note: " + fmcsa.fees.boc3Note,
      "Verified: " + fmcsa.lastVerifiedDate,
      "Sources: " + sources.map((s) => s.name + " (" + s.url + ")").join("; "),
      "Calculator: " + calcUrl,
      "Disclaimer: " + DISCLAIMER,
    ].join("\n");
    return {
      text,
      structured: {
        figureType: "statutory (FMCSA fees & CFR minimums) + illustrative (broker market note & BOC-3 range)",
        category: match,
        federalFees: fmcsa.fees,
        lastVerifiedDate: fmcsa.lastVerifiedDate,
        sources,
        calculatorUrl: calcUrl,
        disclaimer: DISCLAIMER,
      },
    };
  }
  const text = [
    "FMCSA Operating Authority Fees & Federal Insurance Minimums",
    "Figure type: Statutory federal fees & 49 CFR minimums (market notes are illustrative).",
    "- USDOT Number: " + usd(fmcsa.fees.usdotNumber) + " | Operating Authority per type: " + usd(fmcsa.fees.operatingAuthorityPerType) + " | Name change: " + usd(fmcsa.fees.nameChange) + " | Reinstatement: " + usd(fmcsa.fees.authorityReinstatement),
    "- Categories:\n" + fmcsa.insuranceMinimums.map((m) => "  - " + m.id + ": BIPD " + usd(m.bipdMinimum) + ", Bond " + usd(m.suretyBondMinimum) + " (" + m.cfr + ")").join("\n"),
    "Verified: " + fmcsa.lastVerifiedDate,
    "Sources: " + sources.map((s) => s.name + " (" + s.url + ")").join("; "),
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      figureType: "statutory (FMCSA fees & CFR minimums) + illustrative (market notes)",
      federalFees: fmcsa.fees,
      categories: fmcsa.insuranceMinimums,
      lastVerifiedDate: fmcsa.lastVerifiedDate,
      sources,
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function calculateAuthorityStartupCost({ authorityCount = 1, vehicles = 1, entityType = "carrier", ucrYear = "2027", boc3Fee = 35, ucrFee, insuranceDownPayment = 0, irpPlatesEstimate = 0, eldHardwareUpfront = 0 }) {
  const yr = ucr.years[String(ucrYear)] || ucr.years["2027"];
  const autoUcr = lookupUcrFeeRaw({ vehicles, entityType, brackets: yr.brackets }).fee;
  const effectiveUcr = ucrFee != null ? Number(ucrFee) : autoUcr;
  const res = calculateAuthorityStartupCostRaw({
    authorityCount, boc3Fee, ucrFee: effectiveUcr, insuranceDownPayment, irpPlatesEstimate, eldHardwareUpfront,
  });
  const calcUrl = withUtm("/dot-mc-authority-startup-cost-calculator/");
  const sources = [
    ...Object.entries(fmcsa.sources).map(([name, url]) => ({ name, url })),
    { name: ucr.sourceName, url: ucr.sourceUrl },
  ];
  const text = [
    "DOT / MC Authority Startup Cost Estimate",
    "Figure type: Statutory (FMCSA filing fee + UCR fee) + illustrative/user-input (BOC-3 filer, insurance down payment, IRP plates, ELD hardware).",
    "- FMCSA Operating Authority filing (" + authorityCount + " x $300): " + usd(res.fmcsaFiling) + " [statutory]",
    "- UCR fee (" + ucrYear + "): " + usd(effectiveUcr) + " [statutory]",
    "- BOC-3 process agent filing: " + usd(boc3Fee) + " [illustrative market range $19-$50]",
    "- Insurance down payment: " + usd(insuranceDownPayment) + " [illustrative/user-input]",
    "- IRP plates estimate: " + usd(irpPlatesEstimate) + " [illustrative/user-input]",
    "- ELD hardware upfront: " + usd(eldHardwareUpfront) + " [illustrative/user-input]",
    "- Total upfront startup cost: " + usd(res.totalUpfront),
    "Verified: " + fmcsa.lastVerifiedDate,
    "Sources: " + sources.map((s) => s.name + " (" + s.url + ")").join("; "),
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      figureType: "statutory (FMCSA & UCR) + illustrative (BOC-3, insurance, IRP, ELD)",
      figures: {
        fmcsaFilingUsd: { value: res.fmcsaFiling, type: "statutory" },
        ucrFeeUsd: { value: effectiveUcr, type: "statutory" },
        boc3FeeUsd: { value: boc3Fee, type: "illustrative" },
        insuranceDownPaymentUsd: { value: insuranceDownPayment, type: "illustrative" },
        irpPlatesEstimateUsd: { value: irpPlatesEstimate, type: "illustrative" },
        eldHardwareUpfrontUsd: { value: eldHardwareUpfront, type: "illustrative" },
        totalUpfrontUsd: { value: res.totalUpfront, type: "statutory + illustrative" },
      },
      lastVerifiedDate: fmcsa.lastVerifiedDate,
      sources,
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function calculateIftaForState({ state, milesInState, fleetMpg = 6.5, gallonsPurchasedInState = 0 }) {
  const st = findIftaState(state);
  if (!st) {
    return {
      isError: true,
      text: "IFTA state not covered: '" + state + "'. Covered 13 states: " + iftaStates.map((s) => s.code + " (" + s.name + ")").join(", "),
      structured: { error: "not_covered", input: state, coveredStates: iftaStates.map((s) => s.code) },
    };
  }
  const res = calculateIftaNetTax({
    milesInState, fleetMpg, gallonsPurchasedInState,
    dieselRate: st.dieselRate, surchargeRate: st.surchargeRate || 0,
  });
  const calcUrl = withUtm("/" + st.slug + "-ifta-fuel-tax-calculator/");
  const sources = [];
  if (st.iftaSourceUrl) sources.push({ name: "IFTA, Inc. Tax Rate Matrix (" + st.quarter + ")", url: st.iftaSourceUrl });
  if (st.stateAgencyUrl) sources.push({ name: st.stateAgencyName || (st.name + " Tax Agency"), url: st.stateAgencyUrl });
  if (!sources.length) sources.push({ name: "IFTA, Inc. Tax Rate Matrix", url: "https://www.iftach.org/taxmatrix4/" });

  const text = [
    st.name + " (" + st.code + ") IFTA Diesel Fuel Tax Calculation (" + st.quarter + ")",
    "Figure type: Statutory published quarterly IFTA diesel fuel tax rate" + (st.surchargeRate ? " + surcharge rate" : "") + ".",
    "- Published diesel rate: $" + st.dieselRate + "/gal" + (st.surchargeRate ? " | Surcharge rate: $" + st.surchargeRate + "/gal" : ""),
    "- Taxable gallons (" + milesInState + " mi / " + fleetMpg + " MPG): " + res.taxableGallons + " gal",
    "- Tax-paid gallons purchased in state: " + gallonsPurchasedInState + " gal -> Net taxable gallons: " + res.netTaxableGallons + " gal",
    "- Base fuel tax: " + usd(res.baseTax) + (st.surchargeRate ? " | Surcharge tax: " + usd(res.surchargeTax) : ""),
    "- Net IFTA tax " + (res.isCredit ? "(CREDIT)" : "(DUE)") + ": " + usd(res.totalNetTax),
    "Verified: " + st.lastVerifiedDate,
    "Sources: " + sources.map((s) => s.name + " (" + s.url + ")").join("; "),
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      state: st.name, code: st.code, quarter: st.quarter,
      figureType: "statutory",
      rates: { dieselRatePerGal: st.dieselRate, surchargeRatePerGal: st.surchargeRate || 0 },
      figures: {
        taxableGallons: { value: res.taxableGallons, type: "calculated" },
        netTaxableGallons: { value: res.netTaxableGallons, type: "calculated" },
        baseTaxUsd: { value: res.baseTax, type: "statutory" },
        surchargeTaxUsd: { value: res.surchargeTax, type: "statutory" },
        totalNetTaxUsd: { value: res.totalNetTax, type: "statutory" },
        isCredit: res.isCredit,
      },
      lastVerifiedDate: st.lastVerifiedDate,
      sources,
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function calculateOwnerOperatorCpm(params) {
  const res = calculateOwnerOperatorCpmRaw(params);
  const calcUrl = withUtm("/owner-operator-cost-per-mile-calculator/");
  const sources = [{ name: "FleetCostIndex Owner-Operator CPM Calculator", url: SITE + "/owner-operator-cost-per-mile-calculator/" }];
  const text = [
    "Owner-Operator Cost Per Mile (CPM) Model (" + Number(params.monthlyMiles).toLocaleString("en-US") + " miles/mo)",
    "Figure type: Illustrative operating-cost calculation from user-supplied inputs.",
    "- Fixed monthly costs: " + usd(res.fixedMonthly) + " ($" + res.fixedCpm + "/mi)",
    "- Fuel cost per mile: $" + res.fuelCpm + "/mi | Total variable CPM: $" + res.variableCpm + "/mi",
    "- Total break-even CPM: $" + res.totalCpm + "/mi (monthly break-even revenue: " + usd(res.monthlyBreakEvenRevenue) + ")",
    "- Target rate per mile at " + params.targetProfitMarginPct + "% margin: $" + res.targetRatePerMile + "/mi",
    "Verified: " + dataset.dateModified,
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      figureType: "illustrative",
      figures: {
        fixedMonthlyUsd: { value: res.fixedMonthly, type: "illustrative" },
        fixedCpmUsd: { value: res.fixedCpm, type: "illustrative" },
        fuelCpmUsd: { value: res.fuelCpm, type: "illustrative" },
        variableCpmUsd: { value: res.variableCpm, type: "illustrative" },
        totalCpmUsd: { value: res.totalCpm, type: "illustrative" },
        targetRatePerMileUsd: { value: res.targetRatePerMile, type: "illustrative" },
        monthlyBreakEvenRevenueUsd: { value: res.monthlyBreakEvenRevenue, type: "illustrative" },
      },
      lastVerifiedDate: dataset.dateModified,
      sources,
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}
