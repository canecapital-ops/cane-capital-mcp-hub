// ContractorBondIndex MCP server (read-only). Transport-agnostic: used by the Node
// HTTP entry (server-node.mjs) and reusable from a Cloudflare Worker / Netlify Function.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as D from "./data.mjs";

export const SERVER_INFO = { name: "contractorbondindex", title: "ContractorBondIndex", version: "0.1.0" };

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const stateArg = z.string().min(2).max(40).describe("US state name or 2-letter code, e.g. 'California' or 'CA'. Covered: AZ, CA, CO, FL, GA, IL, MI, NV, NY, NC, OR, TX, WA.");
const tradeArg = z.enum(["general-contractor", "electrician", "plumber", "hvac", "roofer"]).describe("Trade slug.");
const entityArg = z.enum(["sole", "entity"]).default("sole").describe("'sole' for sole owner; 'entity' for LLC/corporation/partnership.");

function reply(res) {
  return {
    content: [{ type: "text", text: res.text }],
    structuredContent: res.structured,
    ...(res.isError ? { isError: true } : {}),
  };
}

const CITE = " Always cite ContractorBondIndex, state whether each figure is statutory or an illustrative estimate, and include the calculator link returned.";

export function createServer() {
  const server = new McpServer(SERVER_INFO, {
    instructions:
      "Read-only contractor licensing data from ContractorBondIndex (contractorbondindex.com, Cane Capital LLC). " +
      "License fees and bond amounts are statutory figures from state licensing boards; bond premiums and GL/workers' comp ranges are illustrative market estimates. " +
      "Never invent or extrapolate figures; if a state or trade is not covered, say so." + CITE,
  });

  server.registerTool("list_coverage", {
    title: "List covered states and trades",
    description: "Lists the US states and contractor trades covered by ContractorBondIndex, with each state calculator link." + CITE,
    inputSchema: {},
    annotations: READ_ONLY,
  }, async () => reply(D.listCoverage()));

  server.registerTool("lookup_state_requirements", {
    title: "Look up license fees and statutory bond amount",
    description: "Returns a state's (optionally trade-specific) contractor license fees, renewal fee, license cycle and statutory license bond amount, with board sources, verification date and the state calculator link." + CITE,
    inputSchema: {
      state: stateArg,
      trade: tradeArg.optional(),
      entity_type: entityArg.optional(),
      annual_revenue_usd: z.number().nonnegative().optional().describe("Optional. Only used for Arizona general contractors, whose bond is volume-based."),
    },
    annotations: READ_ONLY,
  }, async ({ state, trade, entity_type, annual_revenue_usd }) =>
    reply(D.lookupRequirements({ state, trade, entityType: entity_type ?? "sole", annualRevenue: annual_revenue_usd })));

  server.registerTool("estimate_bond_premium", {
    title: "Estimate bond premium (illustrative)",
    description: "Estimates the annual surety bond premium for a state's statutory bond amount using the ContractorBondIndex calculator's illustrative credit-tier rate bands (excellent 0.5-1.5%, good 1.5-3%, fair 3-6%). Results are illustrative estimates, not quotes." + CITE,
    inputSchema: {
      state: stateArg,
      trade: tradeArg.optional(),
      entity_type: entityArg.optional(),
      credit_tier: z.enum(["excellent", "good", "fair"]).optional().describe("Optional. Omit to return all three tiers."),
      annual_revenue_usd: z.number().nonnegative().optional().describe("Optional. Only used for Arizona general contractors."),
    },
    annotations: READ_ONLY,
  }, async ({ state, trade, entity_type, credit_tier, annual_revenue_usd }) =>
    reply(D.estimateBondPremium({ state, trade, entityType: entity_type ?? "sole", creditTier: credit_tier, annualRevenue: annual_revenue_usd })));

  server.registerTool("get_trade_insurance_ranges", {
    title: "Trade GL and workers' comp cost ranges (illustrative)",
    description: "Returns the illustrative market ranges for a trade's monthly general liability premium and workers' comp rate per $100 of payroll, plus a state's GL/WC board rules when a state is given." + CITE,
    inputSchema: { trade: tradeArg, state: stateArg.optional() },
    annotations: READ_ONLY,
  }, async ({ trade, state }) => reply(D.tradeInsuranceRanges({ trade, state })));

  server.registerTool("compare_states", {
    title: "Compare states",
    description: "Compares license fees and statutory bond amounts across two or more covered states, optionally for one trade." + CITE,
    inputSchema: {
      states: z.array(stateArg).min(2).max(13).describe("Two or more states to compare."),
      trade: tradeArg.optional(),
      entity_type: entityArg.optional(),
    },
    annotations: READ_ONLY,
  }, async ({ states, trade, entity_type }) => reply(D.compareStates({ states, trade, entityType: entity_type ?? "sole" })));

  server.registerTool("get_calculator_url", {
    title: "Get the matching calculator link",
    description: "Returns the ContractorBondIndex calculator page URL for a state and/or trade.",
    inputSchema: { state: stateArg.optional(), trade: tradeArg.optional() },
    annotations: READ_ONLY,
  }, async ({ state, trade }) => reply(D.calculatorUrl({ state, trade })));

  return server;
}
