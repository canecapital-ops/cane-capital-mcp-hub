// Combined Node HTTP server hosting all 5 Cane Capital LLC read-only MCP plugins
// on a single service for Railway Free ($0). Each plugin's tools and data are unchanged.
import { createServer as createHttpServer } from "node:http";

import { handleFetch as handleContractorBond } from "../plugins/contractorbondindex/src/handler.mjs";
import { SERVER_INFO as contractorBondInfo } from "../plugins/contractorbondindex/src/server.mjs";
import { DATASET_SHA256 as contractorBondSha, dataset as contractorBondDataset } from "../plugins/contractorbondindex/src/data.mjs";

import { handleFetch as handleHireCost } from "../plugins/hirecostindex/src/handler.mjs";
import { SERVER_INFO as hireCostInfo } from "../plugins/hirecostindex/src/server.mjs";
import { DATASET_SHA256 as hireCostSha, dataset as hireCostDataset } from "../plugins/hirecostindex/src/data.mjs";

import { handleFetch as handleEntityFee } from "../plugins/entityfeeindex/src/handler.mjs";
import { SERVER_INFO as entityFeeInfo } from "../plugins/entityfeeindex/src/server.mjs";
import { DATASET_SHA256 as entityFeeSha, dataset as entityFeeDataset } from "../plugins/entityfeeindex/src/data.mjs";

import { handleFetch as handleStackCost } from "../plugins/stackcostindex/src/handler.mjs";
import { SERVER_INFO as stackCostInfo } from "../plugins/stackcostindex/src/server.mjs";
import { DATASET_SHA256 as stackCostSha, dataset as stackCostDataset } from "../plugins/stackcostindex/src/data.mjs";

import { handleFetch as handleFleetCost } from "../plugins/fleetcostindex/src/handler.mjs";
import { SERVER_INFO as fleetCostInfo } from "../plugins/fleetcostindex/src/server.mjs";
import { DATASET_SHA256 as fleetCostSha, dataset as fleetCostDataset } from "../plugins/fleetcostindex/src/data.mjs";

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "0.0.0.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
};

const PLUGINS = {
  contractorbondindex: {
    slug: "contractorbondindex",
    site: "https://contractorbondindex.com",
    repo: "https://github.com/canecapital-ops/contractorbondindex-mcp",
    handleFetch: handleContractorBond,
    server: contractorBondInfo,
    dataset: {
      sha256: contractorBondSha,
      dateModified: contractorBondDataset.dateModified,
      records: contractorBondDataset.recordCount,
    },
  },
  hirecostindex: {
    slug: "hirecostindex",
    site: "https://hirecostindex.com",
    repo: "https://github.com/canecapital-ops/hirecostindex-mcp",
    handleFetch: handleHireCost,
    server: hireCostInfo,
    dataset: {
      sha256: hireCostSha,
      dateModified: hireCostDataset.dateModified,
      records: hireCostDataset.recordCount,
    },
  },
  entityfeeindex: {
    slug: "entityfeeindex",
    site: "https://entityfeeindex.com",
    repo: "https://github.com/canecapital-ops/entityfeeindex-mcp",
    handleFetch: handleEntityFee,
    server: entityFeeInfo,
    dataset: {
      sha256: entityFeeSha,
      dateModified: entityFeeDataset.dateModified,
      records: entityFeeDataset.recordCount,
    },
  },
  stackcostindex: {
    slug: "stackcostindex",
    site: "https://stackcostindex.com",
    repo: "https://github.com/canecapital-ops/stackcostindex-mcp",
    handleFetch: handleStackCost,
    server: stackCostInfo,
    dataset: {
      sha256: stackCostSha,
      dateModified: stackCostDataset.dateModified,
      records: stackCostDataset.recordCount,
    },
  },
  fleetcostindex: {
    slug: "fleetcostindex",
    site: "https://fleetcostindex.com",
    repo: "https://github.com/canecapital-ops/fleetcostindex-mcp",
    handleFetch: handleFleetCost,
    server: fleetCostInfo,
    dataset: {
      sha256: fleetCostSha,
      dateModified: fleetCostDataset.dateModified,
      records: fleetCostDataset.recordCount,
    },
  },
};

// --- Added for ChatGPT directory submission: per-plugin domain-verification challenge and
// per-hostname / per-port plugin binding. Defaults are unchanged when none of these env vars are set.
//   OPENAI_CHALLENGE_<SLUG>   exact token served at /.well-known/openai-apps-challenge for that plugin's hostname/port
//   OPENAI_APPS_CHALLENGE     fallback token for any host/port that is not bound to a plugin
//   PLUGIN_PORTS              JSON map of extra listening ports to plugin slugs, e.g. {"8101":"contractorbondindex"}
const CHALLENGES = Object.fromEntries(
  Object.keys(PLUGINS).map((s) => [s, process.env["OPENAI_CHALLENGE_" + s.toUpperCase()]]).filter(([, v]) => v),
);
const PORT_PLUGINS = JSON.parse(process.env.PLUGIN_PORTS || "{}");
function pluginFromHost(host) {
  const first = String(host || "").split(":")[0].toLowerCase().split(".")[0];
  return PLUGINS[first] ? first : null;
}

function sendJson(res, status, payload) {
  res.writeHead(status, { ...CORS, "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload, null, 2));
}

export function createHubServer(boundSlug = null) {
  return createHttpServer(async (req, res) => {
    try {
      const origin = "http://" + (req.headers.host || HOST + ":" + PORT);
      const parsed = new URL(req.url || "/", origin);
      let pathname = parsed.pathname;
      const bound = boundSlug || pluginFromHost(req.headers.host);

      if (pathname === "/.well-known/openai-apps-challenge" && (req.method === "GET" || req.method === "HEAD")) {
        const token = (bound && CHALLENGES[bound]) || process.env.OPENAI_APPS_CHALLENGE;
        if (token) {
          res.writeHead(200, { ...CORS, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
          res.end(req.method === "HEAD" ? undefined : token);
        } else {
          res.writeHead(404, { ...CORS, "content-type": "text/plain; charset=utf-8" });
          res.end("Not found");
        }
        return;
      }
      if (bound && (pathname === "/mcp" || pathname.startsWith("/mcp/"))) pathname = "/" + bound + pathname;

      if (req.method === "OPTIONS") {
        res.writeHead(204, CORS);
        res.end();
        return;
      }

      if (pathname === "/" || pathname === "/health") {
        sendJson(res, 200, {
          service: "cane-capital-mcp-hub",
          status: "ok",
          transport: "streamable-http",
          auth: "none",
          plugins: Object.values(PLUGINS).map((p) => ({
            slug: p.slug,
            mcpPath: "/" + p.slug + "/mcp",
            healthPath: "/" + p.slug + "/health",
            site: p.site,
            repo: p.repo,
            server: p.server,
            dataset: p.dataset,
          })),
        });
        return;
      }

      const match = pathname.match(/^\/([a-z0-9-]+)(\/.*)?$/);
      if (match && PLUGINS[match[1]]) {
        const plugin = PLUGINS[match[1]];
        const subPath = match[2] && match[2].length > 0 ? match[2] : "/";
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = chunks.length ? Buffer.concat(chunks) : undefined;
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
        }
        const request = new Request(origin + subPath + parsed.search, {
          method: req.method,
          headers,
          body: ["GET", "HEAD"].includes(req.method) ? undefined : body,
        });
        const response = await plugin.handleFetch(request);
        res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
        res.end(Buffer.from(await response.arrayBuffer()));
        return;
      }

      sendJson(res, 404, {
        error: "Not found",
        health: "/health",
        endpoints: Object.keys(PLUGINS).map((s) => "/" + s + "/mcp"),
      });
    } catch (err) {
      sendJson(res, 500, { error: String(err?.message ?? err) });
    }
  });
}

if (import.meta.url === "file://" + process.argv[1]) {
  const server = createHubServer();
  for (const [port, slug] of Object.entries(PORT_PLUGINS)) {
    if (!PLUGINS[slug]) continue;
    createHubServer(slug).listen(Number(port), HOST, () => console.log("  port " + port + " -> /" + slug + "/mcp (host-bound)"));
  }
  server.listen(PORT, HOST, () => {
    console.log("Cane Capital MCP Hub listening on http://" + HOST + ":" + PORT);
    for (const s of Object.keys(PLUGINS)) {
      console.log("  -> /" + s + "/mcp");
    }
  });
}
