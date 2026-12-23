// StackCostIndex read-only MCP data & pricing engine.
// Mirrors stackcostindex.com's pricing-engine.ts exactly against the bundled vendor JSON files.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA_DIR = path.resolve(import.meta.dirname, "../data");
const DATASET_PATH = path.join(DATA_DIR, "stack-cost-dataset.json");
const rawDataset = fs.readFileSync(DATASET_PATH, "utf8");
export const DATASET_SHA256 = crypto.createHash("sha256").update(rawDataset).digest("hex");
export const dataset = JSON.parse(rawDataset);

export const automationData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "vendors/automation.json"), "utf8"));
export const hostingData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "vendors/hosting.json"), "utf8"));
export const voiceLlmData = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "vendors/voice-llm.json"), "utf8"));
export const catalog = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "calculators/catalog.json"), "utf8"));

const SITE = "https://stackcostindex.com";
const UTM = "utm_source=mcp&utm_medium=plugin&utm_campaign=stackcostindex";
const DISCLAIMER =
  "Informational estimate based on published vendor list prices as of the verification date. Not financial, procurement, or engineering advice. Vendor pricing, overages, taxes, currency exchange rates, and enterprise discounts change frequently; confirm live terms on each vendor's pricing page. StackCostIndex is independent and not affiliated with any listed vendor.";

function withUtm(urlPath) {
  const full = urlPath.startsWith("http") ? urlPath : SITE + urlPath;
  return full + (full.includes("?") ? "&" : "?") + UTM;
}

const usd = (n) => "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// --- Exact mirror of ai-cloud-cost/src/lib/pricing-engine.ts ---
export function calcMakeMonthly(creditsPerMonth, tier = "core", billing = "annual") {
  if (creditsPerMonth <= 1000 && tier === "core") {
    return { monthlyUsd: 0, planName: "Make Free (1k credits)", billedCredits: 1000 };
  }
  const plan = automationData.make.plans[tier];
  const blocks = Math.max(1, Math.ceil(creditsPerMonth / 10000));
  const billedCredits = blocks * 10000;
  const volumeDiscount = blocks >= 80 ? 0.85 : blocks >= 15 ? 0.90 : blocks >= 4 ? 0.95 : 1.0;
  const rawMonthly = blocks * plan.baseMonthlyUsd * volumeDiscount;
  const monthlyUsd = billing === "annual" ? rawMonthly * (1 - automationData.make.annualDiscountRate) : rawMonthly;
  return {
    monthlyUsd: Number(monthlyUsd.toFixed(2)),
    planName: "Make " + tier.charAt(0).toUpperCase() + tier.slice(1) + " (" + (billedCredits / 1000).toLocaleString("en-US") + "k credits)",
    billedCredits,
  };
}

export function calcZapierMonthly(tasksPerMonth, tier = "pro", billing = "annual") {
  if (tasksPerMonth <= 100 && tier === "pro") {
    return { monthlyUsd: 0, planName: "Zapier Free (100 tasks)", billedTasks: 100 };
  }
  const eligible = automationData.zapier.tiers.filter((t) => (tier === "team" ? t.teamAnnual !== null : true));
  const match = eligible.find((t) => t.tasks >= tasksPerMonth) ?? eligible[eligible.length - 1];
  const basePrice =
    tier === "team"
      ? (billing === "annual" ? match.teamAnnual : match.teamMonthly)
      : (billing === "annual" ? match.proAnnual : match.proMonthly);
  const multiplier = tasksPerMonth > match.tasks ? tasksPerMonth / match.tasks : 1;
  return {
    monthlyUsd: Number((basePrice * multiplier).toFixed(2)),
    planName: "Zapier " + (tier === "team" ? "Team" : "Pro") + " (" + match.tasks.toLocaleString("en-US") + " tasks)",
    billedTasks: Math.max(match.tasks, tasksPerMonth),
  };
}

export function calcN8nCloudMonthly(executionsPerMonth, billing = "annual") {
  const eurToUsd = automationData.eurToUsdReference;
  const match =
    automationData.n8n.cloudPlans.find((p) => p.executions >= executionsPerMonth) ??
    automationData.n8n.cloudPlans[automationData.n8n.cloudPlans.length - 1];
  const eurPrice = billing === "annual" ? match.annualEurPerMo : match.monthlyEurPerMo;
  const scaleFactor = executionsPerMonth > match.executions ? Math.ceil(executionsPerMonth / match.executions) : 1;
  return {
    monthlyUsd: Number((eurPrice * eurToUsd * scaleFactor).toFixed(2)),
    planName: "n8n " + match.name + (scaleFactor > 1 ? " x" + scaleFactor : ""),
    billedExecutions: match.executions * scaleFactor,
  };
}

export function calcN8nSelfHostedMonthly(executionsPerMonth, devOpsHoursPerMonth = 2, hourlyEngRate = 90) {
  const preset =
    executionsPerMonth <= 50000
      ? automationData.n8n.selfHostedVpsPresetsUsd.small
      : executionsPerMonth <= 250000
      ? automationData.n8n.selfHostedVpsPresetsUsd.medium
      : automationData.n8n.selfHostedVpsPresetsUsd.large;
  const infraUsd = preset.monthlyUsd;
  const laborUsd = devOpsHoursPerMonth * hourlyEngRate;
  return {
    monthlyUsd: Number((infraUsd + laborUsd).toFixed(2)),
    infraUsd,
    laborUsd,
    planName: "n8n Self-Hosted (" + preset.label + ")",
  };
}

export function calcElevenLabsPlanMonthly(minutesPerMonth, billing = "annual") {
  const match =
    voiceLlmData.elevenlabs.plans.find((p) => p.agentMinutes >= minutesPerMonth) ??
    voiceLlmData.elevenlabs.plans[voiceLlmData.elevenlabs.plans.length - 1];
  const baseUsd = billing === "annual" ? match.annualMonthlyUsd : match.monthlyUsd;
  const extraMinutes = Math.max(0, minutesPerMonth - match.agentMinutes);
  const overageRate = match.id === "business" ? voiceLlmData.elevenlabs.businessLowLatencyRatePerMin : voiceLlmData.elevenlabs.agentsEffectiveRatePerMin;
  const overageUsd = extraMinutes * overageRate;
  return {
    monthlyUsd: Number((baseUsd + overageUsd).toFixed(2)),
    planName: "ElevenLabs " + match.name,
    includedMinutes: match.agentMinutes,
    overageMinutes: extraMinutes,
    effectivePerMin: minutesPerMonth > 0 ? Number(((baseUsd + overageUsd) / minutesPerMonth).toFixed(4)) : 0,
  };
}

export function calcLlmMonthly(modelId, requestsPerMonth, avgInputTokens, avgOutputTokens, cacheHitRatio = 0) {
  const model = voiceLlmData.llmModels.find((m) => m.id === modelId);
  if (!model) return null;
  const totalInputM = (requestsPerMonth * avgInputTokens) / 1_000_000;
  const totalOutputM = (requestsPerMonth * avgOutputTokens) / 1_000_000;
  const cachedM = totalInputM * Math.min(0.95, Math.max(0, cacheHitRatio));
  const uncachedM = totalInputM - cachedM;
  const inputCost = uncachedM * model.inputPer1M + cachedM * model.cachedInputPer1M;
  const outputCost = totalOutputM * model.outputPer1M;
  return {
    model,
    monthlyUsd: Number((inputCost + outputCost).toFixed(2)),
    inputCost: Number(inputCost.toFixed(2)),
    outputCost: Number(outputCost.toFixed(2)),
    costPer1kRequests: requestsPerMonth > 0 ? Number((((inputCost + outputCost) / requestsPerMonth) * 1000).toFixed(4)) : 0,
  };
}

export function calcKinstaMonthly(sites, monthlyVisits, billing = "annual") {
  const match =
    hostingData.kinsta.plans.find((p) => p.sites >= sites && p.visits >= monthlyVisits) ??
    hostingData.kinsta.plans[hostingData.kinsta.plans.length - 1];
  const baseUsd = billing === "annual" ? match.annualMonthlyUsd : match.monthlyUsd;
  const extraSites = Math.max(0, sites - match.sites);
  const extraSiteUsd = extraSites * hostingData.kinsta.extraSiteAddonMonthlyUsd;
  return {
    monthlyUsd: Number((baseUsd + extraSiteUsd).toFixed(2)),
    planName: "Kinsta " + match.name + (extraSites > 0 ? " +" + extraSites + " sites" : ""),
    includedSites: match.sites,
    includedVisits: match.visits,
  };
}

export function calcCloudwaysMonthly(sites, monthlyVisits) {
  const match =
    hostingData.cloudways.plans.find((p) => p.recommendedSites >= sites && p.recommendedVisits >= monthlyVisits) ??
    hostingData.cloudways.plans[hostingData.cloudways.plans.length - 1];
  const serversNeeded = Math.max(
    1,
    Math.ceil(sites / match.recommendedSites),
    Math.ceil(monthlyVisits / match.recommendedVisits)
  );
  return {
    monthlyUsd: Number((match.monthlyUsd * serversNeeded).toFixed(2)),
    planName: "Cloudways " + match.name + (serversNeeded > 1 ? " x" + serversNeeded : ""),
    serversNeeded,
  };
}

export function calcWpEngineMonthly(sites, monthlyVisits, billing = "annual") {
  const match =
    hostingData.wpengine.plans.find((p) => p.sites >= sites && p.visits >= monthlyVisits) ??
    hostingData.wpengine.plans[hostingData.wpengine.plans.length - 1];
  const baseUsd = billing === "annual" ? match.annualMonthlyUsd : match.monthlyUsd;
  const scaleFactor = sites > match.sites || monthlyVisits > match.visits
    ? Math.max(Math.ceil(sites / match.sites), Math.ceil(monthlyVisits / match.visits))
    : 1;
  return {
    monthlyUsd: Number((baseUsd * scaleFactor).toFixed(2)),
    planName: "WP Engine " + match.name + (scaleFactor > 1 ? " x" + scaleFactor : ""),
    includedSites: match.sites * scaleFactor,
    includedVisits: match.visits * scaleFactor,
  };
}

export function listCoverage() {
  const calcs = catalog.calculators.map((c) => ({ slug: c.slug, category: c.category, title: c.title, url: withUtm("/" + c.slug + "/") }));
  const text = [
    "StackCostIndex Coverage (" + dataset.recordCount + " published pricing records, " + calcs.length + " calculators)",
    "Figure type: Published vendor list prices (plus illustrative self-hosted VPS/DevOps labor models where noted).",
    "- Workflow Automation: Make (Core, Pro, Teams), Zapier (Pro, Team), n8n (Cloud & Self-Hosted)",
    "- Voice AI & LLM APIs: ElevenLabs (Free through Business) + " + voiceLlmData.llmModels.length + " LLM models (" + voiceLlmData.llmModels.map((m) => m.id).join(", ") + ")",
    "- Managed WordPress Hosting: Kinsta, Cloudways, WP Engine",
    "Dataset verified/modified: " + dataset.dateModified,
    "Dataset: " + withUtm("/data/"),
    "Main TCO Calculator: " + withUtm("/workflow-automation-tco-calculator/"),
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      categories: ["automation", "voice", "hosting"],
      llmModels: voiceLlmData.llmModels.map((m) => ({ id: m.id, provider: m.provider, name: m.name })),
      calculatorCount: calcs.length,
      calculators: calcs,
      figureType: "published vendor list prices + illustrative self-hosted estimates",
      lastVerifiedDate: dataset.dateModified,
      sources: [{ name: "StackCostIndex Pricing Dataset", url: SITE + "/data/stack-cost-dataset.json" }],
      calculatorUrl: withUtm("/workflow-automation-tco-calculator/"),
      disclaimer: DISCLAIMER,
    },
  };
}

export function compareAutomationCost({ workflowsPerMonth, stepsPerWorkflow = 5, billing = "annual", makeTier = "core", zapierTier = "pro", devopsHoursPerMonth = 2, hourlyEngRateUsd = 90 }) {
  const actionsPerMonth = Math.round(workflowsPerMonth * stepsPerWorkflow);
  const make = calcMakeMonthly(actionsPerMonth, makeTier, billing);
  const zapier = calcZapierMonthly(actionsPerMonth, zapierTier, billing);
  const n8nCloud = calcN8nCloudMonthly(workflowsPerMonth, billing);
  const n8nSelf = calcN8nSelfHostedMonthly(workflowsPerMonth, devopsHoursPerMonth, hourlyEngRateUsd);
  const sources = Object.entries(automationData.sources).map(([name, url]) => ({ name, url }));
  const calcUrl = withUtm("/workflow-automation-tco-calculator/");
  const text = [
    "Workflow Automation Cost Comparison (" + workflowsPerMonth.toLocaleString("en-US") + " runs/mo x " + stepsPerWorkflow + " steps = " + actionsPerMonth.toLocaleString("en-US") + " actions/mo, " + billing + " billing)",
    "Figure type: Published vendor list prices for Make, Zapier, and n8n Cloud (n8n EUR converted at " + automationData.eurToUsdReference + " USD/EUR reference); illustrative VPS + DevOps labor estimate for n8n Self-Hosted.",
    "- Make (" + make.planName + "): " + usd(make.monthlyUsd) + "/mo (" + usd(make.monthlyUsd * 12) + "/yr) [published]",
    "- Zapier (" + zapier.planName + "): " + usd(zapier.monthlyUsd) + "/mo (" + usd(zapier.monthlyUsd * 12) + "/yr) [published]",
    "- n8n Cloud (" + n8nCloud.planName + "): " + usd(n8nCloud.monthlyUsd) + "/mo (" + usd(n8nCloud.monthlyUsd * 12) + "/yr) [published EUR->USD]",
    "- n8n Self-Hosted (" + n8nSelf.planName + "): " + usd(n8nSelf.monthlyUsd) + "/mo (" + usd(n8nSelf.infraUsd) + " VPS + " + usd(n8nSelf.laborUsd) + " labor) [illustrative]",
    "Verified: " + automationData.lastVerifiedDate,
    "Sources: " + sources.map((s) => s.name + " (" + s.url + ")").join("; "),
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      inputs: { workflowsPerMonth, stepsPerWorkflow, actionsPerMonth, billing, makeTier, zapierTier, devopsHoursPerMonth, hourlyEngRateUsd },
      figureType: "published (Make, Zapier, n8n Cloud) + illustrative (n8n Self-Hosted VPS/labor)",
      figures: {
        make: { ...make, annualUsd: Number((make.monthlyUsd * 12).toFixed(2)), type: "published" },
        zapier: { ...zapier, annualUsd: Number((zapier.monthlyUsd * 12).toFixed(2)), type: "published" },
        n8nCloud: { ...n8nCloud, annualUsd: Number((n8nCloud.monthlyUsd * 12).toFixed(2)), type: "published" },
        n8nSelfHosted: { ...n8nSelf, annualUsd: Number((n8nSelf.monthlyUsd * 12).toFixed(2)), type: "illustrative" },
      },
      lastVerifiedDate: automationData.lastVerifiedDate,
      sources,
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function estimateLlmApiCost({ modelId, requestsPerMonth, avgInputTokens, avgOutputTokens, cacheHitRatio = 0 }) {
  const sources = [
    { name: "OpenAI API Pricing", url: voiceLlmData.sources.openai },
    { name: "Anthropic API Pricing", url: voiceLlmData.sources.anthropic },
    { name: "xAI API Pricing", url: voiceLlmData.sources.xai },
  ];
  const calcUrl = withUtm("/llm-workflow-token-cost-calculator/");
  if (modelId) {
    const res = calcLlmMonthly(modelId, requestsPerMonth, avgInputTokens, avgOutputTokens, cacheHitRatio);
    if (!res) {
      return {
        isError: true,
        text: "LLM model not covered: '" + modelId + "'. Covered models: " + voiceLlmData.llmModels.map((m) => m.id).join(", "),
        structured: { error: "not_covered", input: modelId, coveredModels: voiceLlmData.llmModels.map((m) => m.id) },
      };
    }
    const text = [
      res.model.provider + " " + res.model.name + " API Cost Estimate (" + requestsPerMonth.toLocaleString("en-US") + " req/mo, " + avgInputTokens + " in / " + avgOutputTokens + " out tokens, " + Math.round(cacheHitRatio * 100) + "% cache hit)",
      "Figure type: Published vendor API token list pricing.",
      "- Monthly cost: " + usd(res.monthlyUsd) + " (input " + usd(res.inputCost) + ", output " + usd(res.outputCost) + ")",
      "- Cost per 1,000 requests: " + usd(res.costPer1kRequests),
      "- Published rates per 1M tokens: input $" + res.model.inputPer1M + ", cached input $" + res.model.cachedInputPer1M + ", output $" + res.model.outputPer1M,
      "Verified: " + voiceLlmData.lastVerifiedDate,
      "Sources: " + sources.map((s) => s.name + " (" + s.url + ")").join("; "),
      "Calculator: " + calcUrl,
      "Disclaimer: " + DISCLAIMER,
    ].join("\n");
    return {
      text,
      structured: {
        figureType: "published",
        model: res.model,
        figures: {
          monthlyUsd: { value: res.monthlyUsd, type: "published" },
          inputCostUsd: { value: res.inputCost, type: "published" },
          outputCostUsd: { value: res.outputCost, type: "published" },
          costPer1kRequestsUsd: { value: res.costPer1kRequests, type: "published" },
        },
        lastVerifiedDate: voiceLlmData.lastVerifiedDate,
        sources,
        calculatorUrl: calcUrl,
        disclaimer: DISCLAIMER,
      },
    };
  }
  const all = voiceLlmData.llmModels
    .map((m) => calcLlmMonthly(m.id, requestsPerMonth, avgInputTokens, avgOutputTokens, cacheHitRatio))
    .sort((a, b) => a.monthlyUsd - b.monthlyUsd);
  const text = [
    "LLM API Cost Comparison across " + all.length + " models (" + requestsPerMonth.toLocaleString("en-US") + " req/mo, " + avgInputTokens + " in / " + avgOutputTokens + " out tokens, " + Math.round(cacheHitRatio * 100) + "% cache hit)",
    "Figure type: Published vendor API token list pricing.",
    ...all.map((r) => "- " + r.model.provider + " " + r.model.name + " (" + r.model.id + "): " + usd(r.monthlyUsd) + "/mo (" + usd(r.costPer1kRequests) + "/1k req)"),
    "Verified: " + voiceLlmData.lastVerifiedDate,
    "Sources: " + sources.map((s) => s.name + " (" + s.url + ")").join("; "),
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      figureType: "published",
      comparisons: all.map((r) => ({ id: r.model.id, provider: r.model.provider, name: r.model.name, monthlyUsd: r.monthlyUsd, inputCost: r.inputCost, outputCost: r.outputCost, costPer1kRequests: r.costPer1kRequests })),
      lastVerifiedDate: voiceLlmData.lastVerifiedDate,
      sources,
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function estimateVoiceAiCost({ minutesPerMonth, billing = "annual" }) {
  const res = calcElevenLabsPlanMonthly(minutesPerMonth, billing);
  const sources = [
    { name: "ElevenLabs Pricing", url: voiceLlmData.sources.elevenlabsPlans },
    { name: "ElevenLabs Agents Pricing", url: voiceLlmData.sources.elevenlabsAgents },
  ];
  const calcUrl = withUtm("/elevenlabs-cost-calculator/");
  const text = [
    "ElevenLabs Voice AI Cost Estimate (" + minutesPerMonth.toLocaleString("en-US") + " agent minutes/mo, " + billing + " billing)",
    "Figure type: Published vendor list pricing.",
    "- Matched plan: " + res.planName + " (" + res.includedMinutes.toLocaleString("en-US") + " included min, " + res.overageMinutes.toLocaleString("en-US") + " overage min)",
    "- Monthly cost: " + usd(res.monthlyUsd) + " (effective $" + res.effectivePerMin + "/min)",
    "Verified: " + voiceLlmData.lastVerifiedDate,
    "Sources: " + sources.map((s) => s.name + " (" + s.url + ")").join("; "),
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      figureType: "published",
      figures: {
        monthlyUsd: { value: res.monthlyUsd, type: "published" },
        planName: res.planName,
        includedMinutes: res.includedMinutes,
        overageMinutes: res.overageMinutes,
        effectivePerMinUsd: { value: res.effectivePerMin, type: "published" },
      },
      lastVerifiedDate: voiceLlmData.lastVerifiedDate,
      sources,
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function compareWordpressHosting({ sites, monthlyVisits, billing = "annual" }) {
  const kinsta = calcKinstaMonthly(sites, monthlyVisits, billing);
  const cloudways = calcCloudwaysMonthly(sites, monthlyVisits);
  const wpengine = calcWpEngineMonthly(sites, monthlyVisits, billing);
  const sources = Object.entries(hostingData.sources).map(([name, url]) => ({ name, url }));
  const calcUrl = withUtm("/managed-wordpress-tco-calculator/");
  const text = [
    "Managed WordPress Hosting Comparison (" + sites + " site(s), " + monthlyVisits.toLocaleString("en-US") + " visits/mo, " + billing + " billing)",
    "Figure type: Published vendor list pricing (Cloudways sizing uses StackCostIndex recommended capacity tiers).",
    "- Kinsta (" + kinsta.planName + "): " + usd(kinsta.monthlyUsd) + "/mo (" + usd(kinsta.monthlyUsd * 12) + "/yr)",
    "- Cloudways (" + cloudways.planName + "): " + usd(cloudways.monthlyUsd) + "/mo (" + usd(cloudways.monthlyUsd * 12) + "/yr)",
    "- WP Engine (" + wpengine.planName + "): " + usd(wpengine.monthlyUsd) + "/mo (" + usd(wpengine.monthlyUsd * 12) + "/yr)",
    "Verified: " + hostingData.lastVerifiedDate,
    "Sources: " + sources.map((s) => s.name + " (" + s.url + ")").join("; "),
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      inputs: { sites, monthlyVisits, billing },
      figureType: "published",
      figures: {
        kinsta: { ...kinsta, annualUsd: Number((kinsta.monthlyUsd * 12).toFixed(2)), type: "published" },
        cloudways: { ...cloudways, annualUsd: Number((cloudways.monthlyUsd * 12).toFixed(2)), type: "published" },
        wpengine: { ...wpengine, annualUsd: Number((wpengine.monthlyUsd * 12).toFixed(2)), type: "published" },
      },
      lastVerifiedDate: hostingData.lastVerifiedDate,
      sources,
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function getCalculatorUrl({ slug, category }) {
  if (slug) {
    const match = catalog.calculators.find((c) => c.slug === slug);
    if (!match) {
      return {
        isError: true,
        text: "Calculator slug not found: '" + slug + "'. Available slugs: " + catalog.calculators.map((c) => c.slug).join(", "),
        structured: { error: "not_found", input: slug },
      };
    }
    const url = withUtm("/" + match.slug + "/");
    return {
      text: match.title + ": " + url + "\nVerified: " + catalog.lastVerifiedDate + "\nDisclaimer: " + DISCLAIMER,
      structured: { figureType: "navigation", slug: match.slug, title: match.title, calculatorUrl: url, lastVerifiedDate: catalog.lastVerifiedDate, sources: [{ name: "StackCostIndex", url: SITE + "/data/" }], disclaimer: DISCLAIMER },
    };
  }
  const filtered = category ? catalog.calculators.filter((c) => c.category === category) : catalog.calculators;
  const firstUrl = filtered.length ? withUtm("/" + filtered[0].slug + "/") : withUtm("/");
  return {
    text: "StackCostIndex Calculators (" + (category || "all") + "):\n" + filtered.map((c) => "- " + c.title + ": " + withUtm("/" + c.slug + "/")).join("\n") + "\nVerified: " + catalog.lastVerifiedDate + "\nDisclaimer: " + DISCLAIMER,
    structured: {
      figureType: "navigation",
      calculatorUrl: firstUrl,
      calculators: filtered.map((c) => ({ slug: c.slug, title: c.title, url: withUtm("/" + c.slug + "/") })),
      lastVerifiedDate: catalog.lastVerifiedDate,
      sources: [{ name: "StackCostIndex", url: SITE + "/data/" }],
      disclaimer: DISCLAIMER,
    },
  };
}
