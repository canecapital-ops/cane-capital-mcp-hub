// EntityFeeIndex MCP server (read-only).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as D from "./data.mjs";

export const SERVER_INFO = { name: "entityfeeindex", title: "EntityFeeIndex", version: "0.1.0" };
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const CITE = " Always cite EntityFeeIndex, state whether each figure is statutory or illustrative, include verification date and state sources, and include the calculator link returned.";

export function createServer() {
  const server = new McpServer(SERVER_INFO, {
    instructions:
      "Read-only statutory US LLC formation, foreign qualification, periodic report, and minimum franchise tax data from EntityFeeIndex (entityfeeindex.com, Cane Capital LLC). " +
      "Covers 18 US states: AZ, CA, CO, DE, FL, GA, IL, MI, NV, NJ, NY, NC, OH, PA, TX, VA, WA, WY. " +
      "Never invent fees or cover unlisted states." + CITE,
  });

  server.registerTool("list_coverage", {
    title: "List covered US states",
    description: "Lists all 18 US states covered by EntityFeeIndex with statutory formation fees, report frequencies, minimum franchise taxes, and calculator links." + CITE,
    inputSchema: {},
    annotations: READ_ONLY,
  }, async () => reply(D.listCoverage()));

  server.registerTool("lookup_state_llc_fees", {
    title: "Look up statutory LLC fees for a state",
    description: "Returns a state's statutory domestic LLC formation fee, foreign qualification fee, initial/recurring report fees, annual franchise/min tax, due schedule, late penalty, publication rules, and sources." + CITE,
    inputSchema: {
      state: z.string().min(2).max(40).describe("US state name or 2-letter code (AZ, CA, CO, DE, FL, GA, IL, MI, NV, NJ, NY, NC, OH, PA, TX, VA, WA, WY)."),
    },
    annotations: READ_ONLY,
  }, async ({ state }) => reply(D.lookupStateLlcFees({ state })));

  server.registerTool("calculate_llc_total_cost", {
    title: "Calculate 1-to-10-year LLC statutory cost",
    description: "Calculates Year-1 and multi-year (1–10 years) statutory LLC formation or foreign qualification cost for a covered US state, optionally adding a user-supplied illustrative registered agent annual cost." + CITE,
    inputSchema: {
      state: z.string().min(2).max(40).describe("US state name or 2-letter code."),
      mode: z.enum(["domestic", "foreign"]).default("domestic").describe("'domestic' for forming in-state; 'foreign' for foreign LLC qualification."),
      years: z.number().int().min(1).max(10).default(5).describe("Holding period in years (1 to 10)."),
      ra_annual_cost: z.number().nonnegative().optional().describe("Optional illustrative registered agent annual cost in USD (default 0)."),
      ra_first_year_free: z.boolean().optional().describe("Optional. If true, omits year-1 registered agent cost."),
    },
    annotations: READ_ONLY,
  }, async ({ state, mode, years, ra_annual_cost, ra_first_year_free }) =>
    reply(D.calculateLlcTotalCost({ state, mode, years, raAnnualCost: ra_annual_cost ?? 0, raFirstYearFree: ra_first_year_free ?? false })));

  server.registerTool("compare_states", {
    title: "Compare multi-year LLC costs across states",
    description: "Compares Year-1 and N-year statutory LLC formation or foreign qualification totals across 2 to 6 covered US states, sorted lowest to highest." + CITE,
    inputSchema: {
      states: z.array(z.string().min(2).max(40)).min(2).max(6).describe("2 to 6 covered US state names or 2-letter codes."),
      mode: z.enum(["domestic", "foreign"]).default("domestic").describe("'domestic' or 'foreign'."),
      years: z.number().int().min(1).max(10).default(5).describe("Holding period in years (1 to 10)."),
    },
    annotations: READ_ONLY,
  }, async ({ states, mode, years }) => reply(D.compareStates({ stateInputs: states, mode, years })));

  server.registerTool("get_calculator_url", {
    title: "Get EntityFeeIndex calculator URL",
    description: "Returns the live EntityFeeIndex calculator URL for a covered state, foreign qualification calculator, or LLC vs S-Corp calculator." + CITE,
    inputSchema: {
      state: z.string().min(2).max(40).optional().describe("Optional covered state name or 2-letter code."),
      calculator: z.enum(["state", "foreign", "llc-vs-scorp"]).optional().describe("Optional calculator selector."),
    },
    annotations: READ_ONLY,
  }, async ({ state, calculator }) => reply(D.getCalculatorUrl({ state, calculator })));

  return server;
}

function reply(res) {
  return {
    content: [{ type: "text", text: res.text }],
    structuredContent: res.structured,
    ...(res.isError ? { isError: true } : {}),
  };
}
