// ContractorBondIndex dataset access + answer builders.
// Every figure returned comes from data/contractor-bond-dataset.json (snapshot of
// https://contractorbondindex.com/data/contractor-bond-dataset.json) or, for bond
// premium bands only, from the site's own calculator source (data/SOURCE-calculator.ts.txt).
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { existsSync } from "node:fs";
const here = dirname(fileURLToPath(import.meta.url));
// Candidate locations: source layout (src/../data), and bundled serverless layouts
// (e.g. Netlify esbuild moves the module under netlify/functions/ while included_files land at the bundle root).
const candidates = [
  join(here, "..", "data", "contractor-bond-dataset.json"),
  join(here, "..", "..", "data", "contractor-bond-dataset.json"),
  join(here, "..", "..", "..", "data", "contractor-bond-dataset.json"),
  join(here, "data", "contractor-bond-dataset.json"),
  join(process.cwd(), "data", "contractor-bond-dataset.json"),
];
export const DATASET_PATH = candidates.find((c) => existsSync(c)) ?? candidates[0];
const raw = readFileSync(DATASET_PATH);
export const DATASET_SHA256 = createHash("sha256").update(raw).digest("hex");
export const dataset = JSON.parse(raw.toString("utf8"));

export const SITE = "https://contractorbondindex.com";
export const DATA_PAGE = SITE + "/data/";
export const DATASET_URL = SITE + "/data/contractor-bond-dataset.json";
export const COMPARE_PAGE = SITE + "/"; // /compare/ returns 404 on the live site (checked 2026-12-22)
export const UTM = "utm_source=contractorbondindex-plugin&utm_medium=mcp";

export const DISCLAIMER =
  "Informational only, not legal, licensing, insurance or financial advice. Confirm current requirements with the licensing board and get quotes from licensed providers. Provided as-is by ContractorBondIndex (Cane Capital LLC).";

export const records = dataset.records;
export const stateRows = records.filter((r) => r.recordType === "state");
export const tradeRows = records.filter((r) => r.recordType === "state-trade");
export const marketRows = records.filter((r) => r.recordType === "trade-market-range");

export const TRADES = marketRows.map((r) => ({ slug: r.trade, name: r.tradeName }));

// Illustrative bond premium rate bands, copied from the ContractorBondIndex calculator
// source (src/lib/calculator.ts, BOND_RATE_BANDS). They are NOT rows in the public dataset.
export const BOND_RATE_BANDS = {
  excellent: [0.005, 0.015],
  good: [0.015, 0.03],
  fair: [0.03, 0.06],
};
export const BOND_RATE_SOURCE =
  "ContractorBondIndex calculator methodology (site source src/lib/calculator.ts); illustrative market estimate, not a board figure and not a row in the public dataset";

// Site calculator behaviour flags that are not columns in the public dataset
// (from data/states/*.json in the site source):
export const AZ_VOLUME_BOND_TRADES = ["general-contractor"]; // volumeBondTiers: true
export const WC_ZERO_EMPLOYEE_TRADES = { CA: ["hvac", "roofer"] }; // wcMandatoryZeroEmployeesTrades

const STATE_ALIASES = {};
for (const s of stateRows) {
  STATE_ALIASES[s.stateCode.toLowerCase()] = s.stateCode;
  STATE_ALIASES[s.state.toLowerCase()] = s.stateCode;
  STATE_ALIASES[s.state.toLowerCase().replace(/\s+/g, "-")] = s.stateCode;
}
const TRADE_ALIASES = {
  "general-contractor": "general-contractor", gc: "general-contractor", "general contractor": "general-contractor", general: "general-contractor", builder: "general-contractor",
  electrician: "electrician", electrical: "electrician", "electrical contractor": "electrician",
  plumber: "plumber", plumbing: "plumber", "plumbing contractor": "plumber",
  hvac: "hvac", "air conditioning": "hvac", mechanical: "hvac",
  roofer: "roofer", roofing: "roofer", "roofing contractor": "roofer",
};

export function resolveState(input) {
  if (!input) return null;
  return STATE_ALIASES[String(input).trim().toLowerCase()] ?? null;
}
export function resolveTrade(input) {
  if (input === undefined || input === null || input === "") return null;
  return TRADE_ALIASES[String(input).trim().toLowerCase().replace(/_/g, "-")] ?? null;
}
export const stateRow = (code) => stateRows.find((r) => r.stateCode === code);
export const tradeRow = (code, trade) => tradeRows.find((r) => r.stateCode === code && r.trade === trade);
export const marketRow = (trade) => marketRows.find((r) => r.trade === trade);
export const tradeName = (slug) => TRADES.find((t) => t.slug === slug)?.name ?? slug;

export function withUtm(url) {
  if (!url) return url;
  return url + (url.includes("?") ? "&" : "?") + UTM;
}

export function sourcesOf(row) {
  const list = (row?.sources ?? []).map((s) => ({ name: s.name || null, url: s.url })).filter((s) => s.url);
  if (list.length) return list;
  return String(row?.sourceUrls ?? "").split("|").map((s) => s.trim()).filter(Boolean).map((url) => ({ name: null, url }));
}

const usd = (n) =>
  n === null || n === undefined
    ? "n/a"
    : "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });

export function azVolumeBond(revenue) {
  if (revenue <= 150000) return 5000;
  if (revenue <= 500000) return 15000;
  if (revenue <= 1000000) return 25000;
  if (revenue <= 5000000) return 50000;
  if (revenue <= 10000000) return 75000;
  return 100000;
}

// Mirrors calculateStateCosts() in the site calculator for fees and bond face amounts.
export function resolveRequirements({ code, trade, entityType = "sole", annualRevenue }) {
  const st = stateRow(code);
  const ov = trade ? tradeRow(code, trade) : null;
  const entity = entityType === "entity";

  const appFee = ov && ov.tradeApplicationFeeUsd !== null && ov.tradeApplicationFeeUsd !== undefined ? ov.tradeApplicationFeeUsd : st.applicationFeeUsd;
  const initFee = ov && ov.tradeInitialFeeUsd !== null && ov.tradeInitialFeeUsd !== undefined
    ? ov.tradeInitialFeeUsd
    : entity ? st.initialLicenseFeeEntityUsd : st.initialLicenseFeeSoleUsd;
  const renewal = ov && ov.tradeRenewalFeeUsd !== null && ov.tradeRenewalFeeUsd !== undefined
    ? ov.tradeRenewalFeeUsd
    : entity ? st.renewalFeeEntityUsd : st.renewalFeeSoleUsd;
  const initialTotal = Math.round((appFee + initFee) * 100) / 100;

  let bond = ov ? ov.tradeBondAmountUsd : trade && trade !== "general-contractor" ? st.bondSpecialtyAmountUsd : st.bondGeneralAmountUsd;
  const notes = [];
  if (code === "AZ" && trade && AZ_VOLUME_BOND_TRADES.includes(trade)) {
    if (annualRevenue !== undefined && annualRevenue !== null) {
      bond = azVolumeBond(annualRevenue);
      notes.push("Arizona general-contractor bond is volume-based; amount shown is for annual revenue of " + usd(annualRevenue) + " using the site calculator's commercial-general schedule.");
    } else {
      notes.push("Arizona general-contractor bonds are volume-based ($5,000 to $100,000 by revenue). Pass annual_revenue_usd for the matching tier. " + st.bondRuleSummary);
    }
  }
  const llcExtra = entity ? st.llcExtraBondUsd || 0 : 0;
  return { st, ov, appFee, initFee, renewal, initialTotal, bond, llcExtra, notes };
}

function basisBlock(rows, extra = []) {
  const seen = new Set();
  const sources = [];
  for (const r of rows) for (const s of sourcesOf(r)) if (!seen.has(s.url)) { seen.add(s.url); sources.push(s); }
  const dates = [...new Set(rows.map((r) => r.lastVerifiedDate).filter(Boolean))].sort();
  return {
    sources,
    lastVerifiedDate: dates.length ? dates[dates.length - 1] : null,
    datasetLastModified: dataset.dateModified,
    dataset: DATASET_URL,
    ...Object.fromEntries(extra),
  };
}

function footer(calcUrl, calcLabel) {
  return {
    calculator: { label: calcLabel, url: withUtm(calcUrl) },
    datasetPage: DATA_PAGE,
    disclaimer: DISCLAIMER,
    attribution: "Source: ContractorBondIndex (" + SITE + "), operated by Cane Capital LLC. Dataset license: cite with attribution and a link to " + DATA_PAGE,
  };
}

function textFooter(calcUrl, label, basis) {
  const src = basis.sources.length
    ? basis.sources.map((s) => (s.name ? s.name + " " : "") + s.url).join("; ")
    : "none listed in dataset";
  return [
    "Sources: " + src,
    "Last verified: " + (basis.lastVerifiedDate ?? "not stated for this row") + " (dataset updated " + basis.datasetLastModified + ")",
    label + ": " + withUtm(calcUrl),
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
}

export function listCoverage() {
  const states = stateRows.map((s) => ({
    state: s.state, stateCode: s.stateCode, licensingBoard: s.licensingBoard,
    statewideGcLicense: s.statewideGcLicense, calculatorUrl: withUtm(s.calculatorUrl), lastVerifiedDate: s.lastVerifiedDate,
  }));
  const trades = marketRows.map((t) => ({ trade: t.trade, name: t.tradeName, calculatorUrl: withUtm(t.calculatorUrl) }));
  const basis = basisBlock(stateRows);
  return {
    structured: {
      states, trades, stateCount: states.length, tradeCount: trades.length,
      recordCounts: { state: stateRows.length, "state-trade": tradeRows.length, "trade-market-range": marketRows.length },
      basis, ...footer(SITE + "/", "ContractorBondIndex home"),
    },
    text: [
      "ContractorBondIndex covers " + states.length + " states: " + states.map((s) => s.state + " (" + s.stateCode + ")").join(", ") + ".",
      "Trades (" + trades.length + "): " + trades.map((t) => t.name + " [" + t.trade + "]").join(", ") + ".",
      "States not listed are not covered; do not estimate figures for them.",
      "Data basis: license fees and bond amounts are statutory figures from state licensing boards; bond premiums and GL/workers' comp cost ranges are illustrative market estimates.",
      textFooter(SITE + "/", "ContractorBondIndex", basis),
    ].join("\n"),
  };
}

export function lookupRequirements({ state, trade, entityType = "sole", annualRevenue }) {
  const code = resolveState(state);
  if (!code) return notCovered(state);
  const t = trade ? resolveTrade(trade) : null;
  if (trade && !t) return unknownTrade(trade);
  const r = resolveRequirements({ code, trade: t, entityType, annualRevenue });
  const { st, ov } = r;
  const rows = ov ? [st, ov] : [st];
  const basis = basisBlock(rows);
  const bondBasis = st.bondRequired ? "statutory (board-required)" : "statutory rule (see bond rule)";
  const structured = {
    state: st.state, stateCode: code, trade: t, tradeName: t ? tradeName(t) : null,
    entityType, licensingBoard: st.licensingBoard,
    figures: {
      licenseCycleYears: { value: st.licenseCycleYears, basis: "statutory" },
      applicationFeeUsd: { value: r.appFee, basis: "statutory" },
      initialLicenseFeeUsd: { value: r.initFee, basis: "statutory", appliesTo: entityType },
      initialTotalUsd: { value: r.initialTotal, basis: "statutory", note: "application fee + initial license fee" },
      renewalFeeUsd: { value: r.renewal, basis: "statutory", appliesTo: entityType },
      bondAmountUsd: { value: r.bond, basis: bondBasis, bondRequiredFlag: st.bondRequired },
      llcExtraBondUsd: { value: r.llcExtra, basis: "statutory", note: entityType === "entity" ? "additional bond for LLC/entity where the state requires one" : "pass entity_type=entity to include any LLC bond" },
      boardGlMinimumUsd: { value: st.glMinAmountUsd, basis: "statutory/board rule as recorded; 0 means no board minimum recorded" },
    },
    statewideGcLicense: st.statewideGcLicense,
    bondRule: st.bondRuleSummary,
    glRule: st.glRequiredByBoard,
    wcRule: st.wcRule,
    feeNotes: st.feeNotes,
    tradeNote: ov?.tradeNote ?? null,
    notes: r.notes,
    basis, ...footer(st.calculatorUrl, st.state + " contractor license & bond calculator"),
  };
  const who = st.state + (t ? " / " + tradeName(t) : "") + " (" + (entityType === "entity" ? "LLC/corporation/partnership" : "sole owner") + ")";
  const lines = [
    who + " - ContractorBondIndex lookup",
    "- License cycle: " + st.licenseCycleYears + " year(s) [statutory]",
    "- Application fee: " + usd(r.appFee) + " [statutory]",
    "- Initial license fee: " + usd(r.initFee) + " [statutory]; initial total (application + initial): " + usd(r.initialTotal),
    "- Renewal fee: " + usd(r.renewal) + " [statutory]",
    "- License bond amount: " + usd(r.bond) + " [" + bondBasis + "]",
  ];
  if (r.llcExtra) lines.push("- Additional LLC bond: " + usd(r.llcExtra) + " [statutory]");
  lines.push("- Board GL minimum recorded: " + (st.glMinAmountUsd ? usd(st.glMinAmountUsd) : "$0 (none recorded)") + " [board rule]");
  lines.push("Bond rule: " + st.bondRuleSummary);
  if (ov?.tradeNote) lines.push("Trade note: " + ov.tradeNote);
  if (st.feeNotes) lines.push("Fee notes: " + st.feeNotes);
  for (const n of r.notes) lines.push("Note: " + n);
  lines.push(textFooter(st.calculatorUrl, "Calculator", basis));
  return { structured, text: lines.join("\n") };
}

export function estimateBondPremium({ state, trade, entityType = "sole", creditTier, annualRevenue }) {
  const code = resolveState(state);
  if (!code) return notCovered(state);
  const t = trade ? resolveTrade(trade) : null;
  if (trade && !t) return unknownTrade(trade);
  const r = resolveRequirements({ code, trade: t, entityType, annualRevenue });
  const { st, ov } = r;
  const face = (r.bond || 0) + (r.llcExtra || 0);
  const tiers = creditTier ? [creditTier] : ["excellent", "good", "fair"];
  const estimates = face > 0
    ? tiers.map((tier) => {
        const [lo, hi] = BOND_RATE_BANDS[tier];
        return {
          creditTier: tier, rateLowPct: lo * 100, rateHighPct: hi * 100,
          annualPremiumLowUsd: Math.max(100, Math.round(face * lo)),
          annualPremiumHighUsd: Math.max(150, Math.round(face * hi)),
          basis: "illustrative estimate",
        };
      })
    : [];
  const basis = basisBlock(ov ? [st, ov] : [st]);
  basis.premiumRateSource = BOND_RATE_SOURCE;
  const calc = st.calculatorUrl;
  const structured = {
    state: st.state, stateCode: code, trade: t, entityType,
    bondFaceAmountUsd: { value: r.bond, basis: "statutory bond amount (dataset)" },
    llcExtraBondUsd: { value: r.llcExtra, basis: "statutory (dataset)" },
    totalBondFaceUsd: face,
    premiumEstimates: estimates,
    premiumBasis: "illustrative estimate - not statutory, not a quote",
    minimumPremiumRule: "Site calculator applies a minimum of $100 (low) / $150 (high) when a bond is required.",
    notes: r.notes.concat(face === 0 ? ["No statewide bond amount is recorded for this selection, so no premium is estimated. Local or project bonds may still apply; see the bond rule."] : []),
    bondRule: st.bondRuleSummary,
    basis, ...footer(calc, st.state + " contractor license & bond calculator"),
  };
  const lines = [
    st.state + (t ? " / " + tradeName(t) : "") + " bond premium - ILLUSTRATIVE ESTIMATE",
    "- Bond face amount: " + usd(r.bond) + " [statutory bond amount]" + (r.llcExtra ? " + LLC bond " + usd(r.llcExtra) + " [statutory]" : ""),
  ];
  for (const e of estimates)
    lines.push("- " + e.creditTier + " credit: " + usd(e.annualPremiumLowUsd) + "-" + usd(e.annualPremiumHighUsd) + "/yr (" + e.rateLowPct + "%-" + e.rateHighPct + "% of bond) [illustrative estimate]");
  if (!estimates.length) lines.push("- No statewide bond amount recorded; no premium estimated.");
  lines.push("Premium rate bands: " + BOND_RATE_SOURCE + ".");
  for (const n of structured.notes) lines.push("Note: " + n);
  lines.push(textFooter(calc, "Calculator", basis));
  return { structured, text: lines.join("\n") };
}

export function tradeInsuranceRanges({ trade, state }) {
  const t = resolveTrade(trade);
  if (!t) return unknownTrade(trade);
  const m = marketRow(t);
  let st = null, code = null;
  if (state) { code = resolveState(state); if (!code) return notCovered(state); st = stateRow(code); }
  const ov = st ? tradeRow(code, t) : null;
  const basis = basisBlock([m, ...(st ? [st] : []), ...(ov ? [ov] : [])]);
  basis.marketRangeNote = "trade-market-range rows carry no board source and no row-level verification date; they are illustrative market estimates used by the calculators.";
  const structured = {
    trade: t, tradeName: m.tradeName, riskTier: m.riskTier,
    glMonthlyUsd: { low: m.glMonthlyLowUsd, high: m.glMonthlyHighUsd, basis: "illustrative estimate" },
    wcRatePer100PayrollUsd: { low: m.wcRatePer100LowUsd, high: m.wcRatePer100HighUsd, basis: "illustrative estimate" },
    typicalLimits: m.typicalLimits,
    state: st ? { state: st.state, stateCode: code, glRule: st.glRequiredByBoard, wcRule: st.wcRule, boardGlMinimumUsd: st.glMinAmountUsd, tradeNote: ov?.tradeNote ?? null,
      wcMandatoryEvenWithZeroEmployees: (WC_ZERO_EMPLOYEE_TRADES[code] ?? []).includes(t) } : null,
    note: "Ranges are national illustrative market estimates. The site calculator further adjusts GL by revenue and state; use the calculator for a full year-1 budget.",
    basis, ...footer(m.calculatorUrl, m.tradeName + " insurance cost calculator"),
  };
  const lines = [
    m.tradeName + " insurance cost ranges - ILLUSTRATIVE ESTIMATES (risk tier: " + m.riskTier + ")",
    "- General liability: " + usd(m.glMonthlyLowUsd) + "-" + usd(m.glMonthlyHighUsd) + "/month [illustrative estimate]",
    "- Workers' comp rate: " + usd(m.wcRatePer100LowUsd) + "-" + usd(m.wcRatePer100HighUsd) + " per $100 of payroll [illustrative estimate]",
    "- Typical limits: " + m.typicalLimits,
  ];
  if (st) {
    lines.push(st.state + " GL rule: " + st.glRequiredByBoard);
    lines.push(st.state + " WC rule: " + st.wcRule);
    if (ov?.tradeNote) lines.push("Trade note: " + ov.tradeNote);
  }
  lines.push(textFooter(m.calculatorUrl, "Calculator", basis));
  return { structured, text: lines.join("\n") };
}

export function compareStates({ states, trade, entityType = "sole" }) {
  const t = trade ? resolveTrade(trade) : null;
  if (trade && !t) return unknownTrade(trade);
  const resolved = [], missing = [];
  for (const s of states) { const c = resolveState(s); if (c) { if (!resolved.includes(c)) resolved.push(c); } else missing.push(s); }
  if (resolved.length < 2) {
    return { isError: true, text: "Need at least two covered states to compare. Not covered: " + (missing.join(", ") || "none") + ". Covered: " + stateRows.map((s) => s.stateCode).join(", ") + ".", structured: { error: "need_two_covered_states", notCovered: missing } };
  }
  const rows = [];
  const srcRows = [];
  for (const c of resolved) {
    const r = resolveRequirements({ code: c, trade: t, entityType });
    rows.push({
      state: r.st.state, stateCode: c,
      initialTotalUsd: r.initialTotal, renewalFeeUsd: r.renewal, licenseCycleYears: r.st.licenseCycleYears,
      bondAmountUsd: r.bond, llcExtraBondUsd: r.llcExtra, bondRequiredFlag: r.st.bondRequired,
      calculatorUrl: withUtm(r.st.calculatorUrl), lastVerifiedDate: r.st.lastVerifiedDate,
    });
    srcRows.push(r.st); if (r.ov) srcRows.push(r.ov);
  }
  const basis = basisBlock(srcRows);
  const structured = {
    trade: t, entityType, rows, notCovered: missing,
    basis: { licenseFees: "statutory", bondAmounts: "statutory bond amounts as recorded" },
    notes: missing.length ? ["Not covered by ContractorBondIndex, excluded: " + missing.join(", ")] : [],
    ...basisWrap(basis), ...footer(COMPARE_PAGE, "ContractorBondIndex home (state calculators linked per row)"),
  };
  const lines = ["Comparison" + (t ? " for " + tradeName(t) : "") + " (" + (entityType === "entity" ? "entity" : "sole owner") + "):"];
  for (const r of rows)
    lines.push("- " + r.state + ": initial total " + usd(r.initialTotalUsd) + " [statutory], renewal " + usd(r.renewalFeeUsd) + " per " + r.licenseCycleYears + "-yr cycle [statutory], bond " + usd(r.bondAmountUsd) + (r.llcExtraBondUsd ? " + LLC bond " + usd(r.llcExtraBondUsd) : "") + " [statutory bond amount]. Calculator: " + r.calculatorUrl);
  if (missing.length) lines.push("Not covered, excluded: " + missing.join(", "));
  lines.push(textFooter(COMPARE_PAGE, "Compare", basis));
  return { structured, text: lines.join("\n") };
}
function basisWrap(basis) { return { dataBasis: basis }; }

export function calculatorUrl({ state, trade }) {
  const code = state ? resolveState(state) : null;
  if (state && !code) return notCovered(state);
  const t = trade ? resolveTrade(trade) : null;
  if (trade && !t) return unknownTrade(trade);
  if (!code && !t) return { isError: true, text: "Provide a state and/or a trade.", structured: { error: "missing_input" } };
  const st = code ? stateRow(code) : null;
  const m = t ? marketRow(t) : null;
  const primary = st ? st.calculatorUrl : m.calculatorUrl;
  const basis = basisBlock([...(st ? [st] : []), ...(m ? [m] : [])]);
  const structured = {
    stateCalculatorUrl: st ? withUtm(st.calculatorUrl) : null,
    tradeCalculatorUrl: m ? withUtm(m.calculatorUrl) : null,
    dataPage: DATA_PAGE,
    basis, ...footer(primary, "ContractorBondIndex calculator"),
  };
  const lines = [];
  if (st) lines.push(st.state + " calculator: " + withUtm(st.calculatorUrl));
  if (m) lines.push(m.tradeName + " insurance calculator: " + withUtm(m.calculatorUrl));
  lines.push(textFooter(primary, "Calculator", basis));
  return { structured, text: lines.join("\n") };
}

function notCovered(state) {
  return {
    isError: true,
    text: "\"" + state + "\" is not covered by ContractorBondIndex. Covered states: " + stateRows.map((s) => s.state + " (" + s.stateCode + ")").join(", ") + ". No figures are available for other states; do not estimate them. See " + withUtm(SITE + "/"),
    structured: { error: "state_not_covered", coveredStates: stateRows.map((s) => s.stateCode), disclaimer: DISCLAIMER },
  };
}
function unknownTrade(trade) {
  return {
    isError: true,
    text: "\"" + trade + "\" is not a covered trade. Covered trades: " + TRADES.map((t) => t.slug).join(", ") + ".",
    structured: { error: "trade_not_covered", coveredTrades: TRADES.map((t) => t.slug), disclaimer: DISCLAIMER },
  };
}
