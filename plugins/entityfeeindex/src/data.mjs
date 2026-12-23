// EntityFeeIndex read-only MCP data & calculator module.
// Mirrors entityfeeindex.com's calculateStatutoryCost exactly against the bundled 18-state primary-source JSON files.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA_DIR = path.resolve(import.meta.dirname, "../data");
const DATASET_PATH = path.join(DATA_DIR, "llc-fee-dataset.json");
const rawDataset = fs.readFileSync(DATASET_PATH, "utf8");
export const DATASET_SHA256 = crypto.createHash("sha256").update(rawDataset).digest("hex");
export const dataset = JSON.parse(rawDataset);

export const states = fs.readdirSync(path.join(DATA_DIR, "states"))
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "states", f), "utf8")));

const SITE = "https://entityfeeindex.com";
const UTM = "utm_source=mcp&utm_medium=plugin&utm_campaign=entityfeeindex";
const DISCLAIMER =
  "Informational estimate compiled from cited Secretary of State and state revenue publications. Not legal, tax, or entity-formation advice. Verify current filing fees, franchise taxes, publication rules, and nexus requirements with the state agency or a qualified attorney/CPA.";

function withUtm(urlPath) {
  const full = urlPath.startsWith("http") ? urlPath : SITE + urlPath;
  return full + (full.includes("?") ? "&" : "?") + UTM;
}

export function stateCalcUrl(st) {
  return withUtm("/" + st.slug + "-llc-cost-calculator/");
}

export function findState(input) {
  const q = String(input || "").trim().toLowerCase();
  if (!q) return null;
  return states.find(
    (s) => s.slug === q || s.code.toLowerCase() === q || s.name.toLowerCase() === q || s.slug.replace(/-/g, " ") === q
  ) || null;
}

// --- Exact mirror of entity-compliance/src/lib/data.ts calculateStatutoryCost ---
export function calculateStatutoryCost(state, options) {
  const years = Math.max(1, Math.min(10, Math.round(options.years ?? 5)));
  const mode = options.mode === "foreign" ? "foreign" : "domestic";
  const filingFee = mode === "foreign" ? state.foreignQualificationFee : state.domesticFormationFee;
  const initialReportFee = state.initialReportFee;

  let recurringReportsCount = 0;
  if (state.reportFrequency === "annual") {
    recurringReportsCount = Math.max(0, years - 1);
  } else if (state.reportFrequency === "biennial") {
    recurringReportsCount = Math.floor(years / 2);
  }

  const recurringReportsTotal = Number((recurringReportsCount * state.reportFee).toFixed(2));
  const franchiseTaxTotal = Number((years * state.annualFranchiseOrMinTax).toFixed(2));
  const statutoryYear1 = Number((filingFee + initialReportFee + state.annualFranchiseOrMinTax).toFixed(2));
  const statutoryTotal = Number((filingFee + initialReportFee + recurringReportsTotal + franchiseTaxTotal).toFixed(2));

  const raAnnual = Math.max(0, Number(options.raAnnualCost ?? 0));
  const raYears = options.raFirstYearFree ? Math.max(0, years - 1) : years;
  const raTotal = Number((raAnnual * raYears).toFixed(2));
  const grandTotal = Number((statutoryTotal + raTotal).toFixed(2));

  return {
    mode, years, filingFee, initialReportFee, recurringReportsCount,
    recurringReportsTotal, franchiseTaxTotal, statutoryYear1, statutoryTotal,
    raAnnualCost: raAnnual, raYears, raTotal, grandTotal,
  };
}

const usd = (n) => "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: n % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 });

export function listCoverage() {
  const rows = states.map((s) => ({
    state: s.name, code: s.code, slug: s.slug,
    domesticFormationFeeUsd: s.domesticFormationFee,
    foreignQualificationFeeUsd: s.foreignQualificationFee,
    reportFrequency: s.reportFrequency,
    reportFeeUsd: s.reportFee,
    annualFranchiseOrMinTaxUsd: s.annualFranchiseOrMinTax,
    lastVerifiedDate: s.lastVerifiedDate,
    calculatorUrl: stateCalcUrl(s),
  }));
  const text = [
    "EntityFeeIndex Coverage (" + states.length + " US states)",
    "Figure type: Statutory Secretary of State filing fees, periodic report fees, and minimum annual LLC/franchise taxes.",
    "States: " + states.map((s) => s.code + " (" + s.name + ")").join(", "),
    "Dataset modified: " + dataset.dateModified + " (" + dataset.recordCount + " state records)",
    "Dataset: " + withUtm("/data/"),
    "Foreign LLC Calculator: " + withUtm("/foreign-llc-qualification-cost-calculator/"),
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      stateCount: states.length,
      states: rows,
      figureType: "statutory",
      lastVerifiedDate: dataset.dateModified,
      sources: [{ label: "EntityFeeIndex LLC Fee Dataset", url: SITE + "/data/llc-fee-dataset.json" }],
      calculatorUrl: withUtm("/foreign-llc-qualification-cost-calculator/"),
      disclaimer: DISCLAIMER,
    },
  };
}

export function lookupStateLlcFees({ state }) {
  const st = findState(state);
  if (!st) {
    return {
      isError: true,
      text: "State not covered: '" + state + "'. Covered 18 states: " + states.map((s) => s.code + " (" + s.name + ")").join(", ") + ". Calculator: " + withUtm("/foreign-llc-qualification-cost-calculator/"),
      structured: { error: "not_covered", input: state, coveredStates: states.map((s) => s.code) },
    };
  }
  const calcUrl = stateCalcUrl(st);
  const dom5 = calculateStatutoryCost(st, { mode: "domestic", years: 5 });
  const text = [
    st.name + " (" + st.code + ") Statutory LLC Fees & Compliance Schedule",
    "Figure type: Statutory state filing fees and minimum/franchise taxes.",
    "- Domestic formation fee: " + usd(st.domesticFormationFee) + " (" + st.domesticNotes + ")",
    "- Foreign qualification fee: " + usd(st.foreignQualificationFee) + " (" + st.foreignNotes + ")",
    "- Initial report fee: " + usd(st.initialReportFee),
    "- Recurring report: " + usd(st.reportFee) + " (" + st.reportFrequency + ")",
    "- Annual franchise / minimum tax: " + usd(st.annualFranchiseOrMinTax) + " (" + st.franchiseTaxNotes + ")",
    "- Statutory Year-1 domestic total: " + usd(dom5.statutoryYear1) + " | 5-year domestic statutory total: " + usd(dom5.statutoryTotal),
    "- Due schedule: " + st.reportDueSchedule,
    "- Late penalty: " + st.latePenalty,
    "- Publication requirement: " + (st.publicationRequirement ? "Yes — " + st.publicationNotes : "No (" + st.publicationNotes + ")"),
    "Verified: " + st.lastVerifiedDate,
    "Sources:\n" + (st.sources || []).map((s) => "  - " + s.label + ": " + s.url).join("\n"),
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      state: st.name, code: st.code, slug: st.slug, region: st.region,
      figureType: "statutory",
      figures: {
        domesticFormationFeeUsd: { value: st.domesticFormationFee, type: "statutory" },
        foreignQualificationFeeUsd: { value: st.foreignQualificationFee, type: "statutory" },
        initialReportFeeUsd: { value: st.initialReportFee, type: "statutory" },
        reportFeeUsd: { value: st.reportFee, frequency: st.reportFrequency, type: "statutory" },
        annualFranchiseOrMinTaxUsd: { value: st.annualFranchiseOrMinTax, type: "statutory" },
        statutoryYear1DomesticUsd: { value: dom5.statutoryYear1, type: "statutory" },
        statutory5YearDomesticUsd: { value: dom5.statutoryTotal, type: "statutory" },
      },
      publicationRequirement: st.publicationRequirement,
      publicationNotes: st.publicationNotes,
      reportDueSchedule: st.reportDueSchedule,
      latePenalty: st.latePenalty,
      processingNotes: st.processingNotes,
      franchiseTaxNotes: st.franchiseTaxNotes,
      lastVerifiedDate: st.lastVerifiedDate,
      sources: st.sources || [],
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function calculateLlcTotalCost({ state, mode = "domestic", years = 5, raAnnualCost = 0, raFirstYearFree = false }) {
  const st = findState(state);
  if (!st) {
    return {
      isError: true,
      text: "State not covered: '" + state + "'. Covered 18 states: " + states.map((s) => s.code).join(", "),
      structured: { error: "not_covered", input: state, coveredStates: states.map((s) => s.code) },
    };
  }
  const b = calculateStatutoryCost(st, { mode, years, raAnnualCost, raFirstYearFree });
  const calcUrl = mode === "foreign" ? withUtm("/foreign-llc-qualification-cost-calculator/") : stateCalcUrl(st);
  const figType = b.raAnnualCost > 0 ? "statutory (state fees) + illustrative/user-input (registered agent)" : "statutory";
  const text = [
    st.name + " (" + st.code + ") " + b.years + "-Year " + (b.mode === "foreign" ? "Foreign Qualification" : "Domestic LLC") + " Cost Breakdown",
    "Figure type: " + figType,
    "- Initial filing fee: " + usd(b.filingFee),
    "- Initial report fee: " + usd(b.initialReportFee),
    "- Recurring reports (" + b.recurringReportsCount + " x " + usd(st.reportFee) + ", " + st.reportFrequency + "): " + usd(b.recurringReportsTotal),
    "- Annual franchise/min tax (" + b.years + " yr x " + usd(st.annualFranchiseOrMinTax) + "): " + usd(b.franchiseTaxTotal),
    "- Statutory Year-1 total: " + usd(b.statutoryYear1),
    "- Statutory " + b.years + "-year total: " + usd(b.statutoryTotal),
    ...(b.raAnnualCost > 0 ? ["- Registered agent (" + b.raYears + " paid yr x " + usd(b.raAnnualCost) + ", illustrative/user-input): " + usd(b.raTotal), "- Grand total (statutory + RA): " + usd(b.grandTotal)] : []),
    "Verified: " + st.lastVerifiedDate,
    "Sources: " + (st.sources || []).map((s) => s.label + " (" + s.url + ")").join("; "),
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      state: st.name, code: st.code, mode: b.mode, years: b.years,
      figureType: figType,
      figures: {
        filingFeeUsd: { value: b.filingFee, type: "statutory" },
        initialReportFeeUsd: { value: b.initialReportFee, type: "statutory" },
        recurringReportsCount: { value: b.recurringReportsCount, type: "statutory" },
        recurringReportsTotalUsd: { value: b.recurringReportsTotal, type: "statutory" },
        franchiseTaxTotalUsd: { value: b.franchiseTaxTotal, type: "statutory" },
        statutoryYear1Usd: { value: b.statutoryYear1, type: "statutory" },
        statutoryTotalUsd: { value: b.statutoryTotal, type: "statutory" },
        raTotalUsd: { value: b.raTotal, type: b.raAnnualCost > 0 ? "illustrative" : "statutory" },
        grandTotalUsd: { value: b.grandTotal, type: b.raAnnualCost > 0 ? "statutory + illustrative" : "statutory" },
      },
      lastVerifiedDate: st.lastVerifiedDate,
      sources: st.sources || [],
      calculatorUrl: calcUrl,
      stateCalculatorUrl: stateCalcUrl(st),
      disclaimer: DISCLAIMER,
    },
  };
}

export function compareStates({ stateInputs, mode = "domestic", years = 5 }) {
  const rows = [];
  const missing = [];
  for (const inp of stateInputs) {
    const st = findState(inp);
    if (!st) { missing.push(inp); continue; }
    const b = calculateStatutoryCost(st, { mode, years });
    rows.push({
      state: st.name, code: st.code, mode: b.mode, years: b.years,
      filingFeeUsd: b.filingFee, statutoryYear1Usd: b.statutoryYear1, statutoryTotalUsd: b.statutoryTotal,
      reportFrequency: st.reportFrequency, reportFeeUsd: st.reportFee, annualFranchiseOrMinTaxUsd: st.annualFranchiseOrMinTax,
      publicationRequirement: st.publicationRequirement, lastVerifiedDate: st.lastVerifiedDate,
      calculatorUrl: stateCalcUrl(st), sources: st.sources || [],
    });
  }
  if (!rows.length) {
    return { isError: true, text: "None of the requested states are covered: " + missing.join(", "), structured: { error: "not_covered", missing } };
  }
  rows.sort((a, b) => a.statutoryTotalUsd - b.statutoryTotalUsd);
  const calcUrl = mode === "foreign" ? withUtm("/foreign-llc-qualification-cost-calculator/") : withUtm("/");
  const text = [
    "EntityFeeIndex " + years + "-Year " + (mode === "foreign" ? "Foreign Qualification" : "Domestic LLC") + " Statutory Comparison (sorted lowest to highest):",
    ...rows.map((r) => "- " + r.state + " (" + r.code + "): Year 1 " + usd(r.statutoryYear1Usd) + " | " + r.years + "-yr total " + usd(r.statutoryTotalUsd) + " (filing " + usd(r.filingFeeUsd) + ", " + r.reportFrequency + " report " + usd(r.reportFeeUsd) + ", franchise/min tax " + usd(r.annualFranchiseOrMinTaxUsd) + "/yr, verified " + r.lastVerifiedDate + ") | " + r.calculatorUrl),
    ...(missing.length ? ["Not covered: " + missing.join(", ")] : []),
    "Compare hub: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      figureType: "statutory",
      mode, years, comparisons: rows, notCovered: missing,
      lastVerifiedDate: dataset.dateModified,
      sources: rows.flatMap((r) => r.sources).slice(0, 20),
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function getCalculatorUrl({ state, calculator }) {
  if (calculator === "foreign") {
    const url = withUtm("/foreign-llc-qualification-cost-calculator/");
    return {
      text: "Foreign LLC Qualification Cost Calculator: " + url + "\nVerified: " + dataset.dateModified + "\nDisclaimer: " + DISCLAIMER,
      structured: { figureType: "navigation", calculatorUrl: url, lastVerifiedDate: dataset.dateModified, sources: [{ label: "EntityFeeIndex", url: SITE + "/data/" }], disclaimer: DISCLAIMER },
    };
  }
  if (calculator === "llc-vs-scorp") {
    const url = withUtm("/llc-vs-s-corp-cost-calculator/");
    return {
      text: "LLC vs S-Corp Cost Calculator: " + url + "\nVerified: " + dataset.dateModified + "\nDisclaimer: " + DISCLAIMER,
      structured: { figureType: "navigation", calculatorUrl: url, lastVerifiedDate: dataset.dateModified, sources: [{ label: "EntityFeeIndex", url: SITE + "/data/" }], disclaimer: DISCLAIMER },
    };
  }
  if (!state) {
    const url = withUtm("/");
    return {
      text: "EntityFeeIndex Calculators: " + url + "\nForeign LLC Calculator: " + withUtm("/foreign-llc-qualification-cost-calculator/") + "\nVerified: " + dataset.dateModified + "\nDisclaimer: " + DISCLAIMER,
      structured: { figureType: "navigation", calculatorUrl: url, lastVerifiedDate: dataset.dateModified, sources: [{ label: "EntityFeeIndex", url: SITE + "/data/" }], disclaimer: DISCLAIMER },
    };
  }
  const st = findState(state);
  if (!st) {
    return { isError: true, text: "State not covered: '" + state + "'. Covered: " + states.map((s) => s.code).join(", "), structured: { error: "not_covered", input: state } };
  }
  const url = stateCalcUrl(st);
  return {
    text: st.name + " LLC Cost Calculator: " + url + "\nVerified: " + st.lastVerifiedDate + "\nSources: " + (st.sources || []).map((s) => s.url).join(", ") + "\nDisclaimer: " + DISCLAIMER,
    structured: { state: st.name, figureType: "navigation", calculatorUrl: url, lastVerifiedDate: st.lastVerifiedDate, sources: st.sources || [], disclaimer: DISCLAIMER },
  };
}
