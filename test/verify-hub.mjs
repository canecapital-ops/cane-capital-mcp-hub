// End-to-end verification of the combined Cane Capital MCP Hub over real HTTP.
import assert from "node:assert/strict";
import { createHubServer } from "../src/server.mjs";

const SLUGS = [
  "contractorbondindex",
  "hirecostindex",
  "entityfeeindex",
  "stackcostindex",
  "fleetcostindex",
];

let passed = 0;
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed++;
  } catch (err) {
    failed++;
    console.error("FAIL:", name, "->", err?.message || err);
  }
}

async function mcpPost(baseUrl, slug, body) {
  const res = await fetch(baseUrl + "/" + slug + "/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "accept": "application/json, text/event-stream",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, headers: res.headers, json, text };
}

const server = createHubServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const baseUrl = "http://127.0.0.1:" + port;

try {
  await check("GET /health returns 200 and lists all 5 plugins", async () => {
    const res = await fetch(baseUrl + "/health");
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, "ok");
    assert.equal(data.plugins.length, 5);
    for (const s of SLUGS) {
      assert.ok(data.plugins.some((p) => p.slug === s && p.mcpPath === "/" + s + "/mcp"), "missing " + s);
    }
  });

  await check("GET /unknown returns 404", async () => {
    const res = await fetch(baseUrl + "/does-not-exist");
    assert.equal(res.status, 404);
  });

  for (const slug of SLUGS) {
    await check(slug + ": GET /health returns 200", async () => {
      const res = await fetch(baseUrl + "/" + slug + "/health");
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.ok(data.server?.name, "missing server.name");
      assert.equal(data.auth, "none");
    });

    await check(slug + ": OPTIONS /mcp returns 204 CORS", async () => {
      const res = await fetch(baseUrl + "/" + slug + "/mcp", { method: "OPTIONS" });
      assert.equal(res.status, 204);
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
    });

    await check(slug + ": MCP initialize returns protocolVersion and serverInfo", async () => {
      const { status, json } = await mcpPost(baseUrl, slug, {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "hub-verify", version: "0.1.0" },
        },
      });
      assert.equal(status, 200);
      assert.ok(json?.result?.protocolVersion, "missing protocolVersion");
      assert.ok(json?.result?.serverInfo?.name, "missing serverInfo.name");
    });

    await check(slug + ": MCP tools/list returns tools including list_coverage", async () => {
      const { status, json } = await mcpPost(baseUrl, slug, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
        params: {},
      });
      assert.equal(status, 200);
      const tools = json?.result?.tools || [];
      assert.ok(tools.length >= 5, "expected >=5 tools, got " + tools.length);
      assert.ok(tools.some((t) => t.name === "list_coverage"), "missing list_coverage");
    });

    await check(slug + ": MCP tools/call list_coverage returns non-empty content", async () => {
      const { status, json } = await mcpPost(baseUrl, slug, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_coverage", arguments: {} },
      });
      assert.equal(status, 200);
      assert.ok(!json?.error, "unexpected error: " + JSON.stringify(json?.error));
      const content = json?.result?.content || [];
      assert.ok(content.length >= 1 && content[0].text?.length > 20, "empty tool output");
    });
  }
} finally {
  server.close();
}

console.log("Cane Capital MCP Hub verify: " + passed + "/" + (passed + failed) + " passed (" + failed + " failed)");
if (failed > 0) process.exit(1);
