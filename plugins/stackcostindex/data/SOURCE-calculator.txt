import automationData from '../../data/vendors/automation.json';
import voiceLlmData from '../../data/vendors/voice-llm.json';
import hostingData from '../../data/vendors/hosting.json';

export type BillingCycle = 'annual' | 'monthly';

export function calcMakeMonthly(creditsPerMonth: number, tier: 'core' | 'pro' | 'teams' = 'core', billing: BillingCycle = 'annual') {
  if (creditsPerMonth <= 1000 && tier === 'core') {
    return { monthlyUsd: 0, planName: 'Make Free (1k credits)', billedCredits: 1000 };
  }
  const plan = automationData.make.plans[tier];
  const blocks = Math.max(1, Math.ceil(creditsPerMonth / 10000));
  const billedCredits = blocks * 10000;
  // Volume curve: Make's base rate scales per 10k block with mild efficiency at 40k+
  const volumeDiscount = blocks >= 80 ? 0.85 : blocks >= 15 ? 0.90 : blocks >= 4 ? 0.95 : 1.0;
  const rawMonthly = blocks * plan.baseMonthlyUsd * volumeDiscount;
  const monthlyUsd = billing === 'annual' ? rawMonthly * (1 - automationData.make.annualDiscountRate) : rawMonthly;
  return {
    monthlyUsd: Number(monthlyUsd.toFixed(2)),
    planName: `Make ${tier.charAt(0).toUpperCase() + tier.slice(1)} (${(billedCredits / 1000).toLocaleString()}k credits)`,
    billedCredits,
  };
}

export function calcZapierMonthly(tasksPerMonth: number, tier: 'pro' | 'team' = 'pro', billing: BillingCycle = 'annual') {
  if (tasksPerMonth <= 100 && tier === 'pro') {
    return { monthlyUsd: 0, planName: 'Zapier Free (100 tasks)', billedTasks: 100 };
  }
  const eligible = automationData.zapier.tiers.filter((t) =>
    tier === 'team' ? t.teamAnnual !== null : true
  );
  const match = eligible.find((t) => t.tasks >= tasksPerMonth) ?? eligible[eligible.length - 1];
  const basePrice =
    tier === 'team'
      ? billing === 'annual'
        ? (match.teamAnnual as number)
        : (match.teamMonthly as number)
      : billing === 'annual'
      ? match.proAnnual
      : match.proMonthly;
  // If volume exceeds 1,000,000 tasks, extrapolate linearly from 1M rate
  const multiplier = tasksPerMonth > match.tasks ? tasksPerMonth / match.tasks : 1;
  return {
    monthlyUsd: Number((basePrice * multiplier).toFixed(2)),
    planName: `Zapier ${tier === 'team' ? 'Team' : 'Pro'} (${match.tasks.toLocaleString()} tasks)`,
    billedTasks: Math.max(match.tasks, tasksPerMonth),
  };
}

export function calcN8nCloudMonthly(executionsPerMonth: number, billing: BillingCycle = 'annual') {
  const eurToUsd = automationData.eurToUsdReference;
  const match =
    automationData.n8n.cloudPlans.find((p) => p.executions >= executionsPerMonth) ??
    automationData.n8n.cloudPlans[automationData.n8n.cloudPlans.length - 1];
  const eurPrice = billing === 'annual' ? match.annualEurPerMo : match.monthlyEurPerMo;
  const scaleFactor = executionsPerMonth > match.executions ? Math.ceil(executionsPerMonth / match.executions) : 1;
  return {
    monthlyUsd: Number((eurPrice * eurToUsd * scaleFactor).toFixed(2)),
    planName: `n8n ${match.name}${scaleFactor > 1 ? ` x${scaleFactor}` : ''}`,
    billedExecutions: match.executions * scaleFactor,
  };
}

export function calcN8nSelfHostedMonthly(executionsPerMonth: number, devOpsHoursPerMonth = 2, hourlyEngRate = 90) {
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
    planName: `n8n Self-Hosted (${preset.label})`,
  };
}

export function calcElevenLabsPlanMonthly(minutesPerMonth: number, billing: BillingCycle = 'annual') {
  const match =
    voiceLlmData.elevenlabs.plans.find((p) => p.agentMinutes >= minutesPerMonth) ??
    voiceLlmData.elevenlabs.plans[voiceLlmData.elevenlabs.plans.length - 1];
  const baseUsd = billing === 'annual' ? match.annualMonthlyUsd : match.monthlyUsd;
  const extraMinutes = Math.max(0, minutesPerMonth - match.agentMinutes);
  const overageRate = match.id === 'business' ? voiceLlmData.elevenlabs.businessLowLatencyRatePerMin : voiceLlmData.elevenlabs.agentsEffectiveRatePerMin;
  const overageUsd = extraMinutes * overageRate;
  return {
    monthlyUsd: Number((baseUsd + overageUsd).toFixed(2)),
    planName: `ElevenLabs ${match.name}`,
    includedMinutes: match.agentMinutes,
    overageMinutes: extraMinutes,
    effectivePerMin: minutesPerMonth > 0 ? Number(((baseUsd + overageUsd) / minutesPerMonth).toFixed(4)) : 0,
  };
}

export function calcLlmMonthly(
  modelId: string,
  requestsPerMonth: number,
  avgInputTokens: number,
  avgOutputTokens: number,
  cacheHitRatio = 0
) {
  const model = voiceLlmData.llmModels.find((m) => m.id === modelId) ?? voiceLlmData.llmModels[0];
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

export function calcKinstaMonthly(sites: number, monthlyVisits: number, billing: BillingCycle = 'annual') {
  const match =
    hostingData.kinsta.plans.find((p) => p.sites >= sites && p.visits >= monthlyVisits) ??
    hostingData.kinsta.plans[hostingData.kinsta.plans.length - 1];
  const baseUsd = billing === 'annual' ? match.annualMonthlyUsd : match.monthlyUsd;
  const extraSites = Math.max(0, sites - match.sites);
  const extraSiteUsd = extraSites * hostingData.kinsta.extraSiteAddonMonthlyUsd;
  return {
    monthlyUsd: Number((baseUsd + extraSiteUsd).toFixed(2)),
    planName: `Kinsta ${match.name}${extraSites > 0 ? ` +${extraSites} sites` : ''}`,
    includedSites: match.sites,
    includedVisits: match.visits,
  };
}

export function calcCloudwaysMonthly(sites: number, monthlyVisits: number) {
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
    planName: `Cloudways ${match.name}${serversNeeded > 1 ? ` x${serversNeeded}` : ''}`,
    serversNeeded,
  };
}

export function calcWpEngineMonthly(sites: number, monthlyVisits: number, billing: BillingCycle = 'annual') {
  const match =
    hostingData.wpengine.plans.find((p) => p.sites >= sites && p.visits >= monthlyVisits) ??
    hostingData.wpengine.plans[hostingData.wpengine.plans.length - 1];
  const baseUsd = billing === 'annual' ? match.annualMonthlyUsd : match.monthlyUsd;
  const scaleFactor = sites > match.sites || monthlyVisits > match.visits
    ? Math.max(Math.ceil(sites / match.sites), Math.ceil(monthlyVisits / match.visits))
    : 1;
  return {
    monthlyUsd: Number((baseUsd * scaleFactor).toFixed(2)),
    planName: `WP Engine ${match.name}${scaleFactor > 1 ? ` x${scaleFactor}` : ''}`,
    includedSites: match.sites * scaleFactor,
    includedVisits: match.visits * scaleFactor,
  };
}
