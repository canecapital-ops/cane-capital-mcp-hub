# Cane Capital MCP Hub

Single-service Node.js Streamable HTTP MCP hub hosting all five read-only Cane Capital LLC digital-property plugins on separate paths so they fit on one Railway Free service.

## Endpoints

- `GET /health` — Hub health and metadata for all five datasets
- `POST /contractorbondindex/mcp` — [ContractorBondIndex](https://github.com/canecapital-ops/contractorbondindex-mcp)
- `POST /hirecostindex/mcp` — [HireCostIndex](https://github.com/canecapital-ops/hirecostindex-mcp)
- `POST /entityfeeindex/mcp` — [EntityFeeIndex](https://github.com/canecapital-ops/entityfeeindex-mcp)
- `POST /stackcostindex/mcp` — [StackCostIndex](https://github.com/canecapital-ops/stackcostindex-mcp)
- `POST /fleetcostindex/mcp` — [FleetCostIndex](https://github.com/canecapital-ops/fleetcostindex-mcp)

Each plugin's `/<slug>/health` endpoint is also exposed. All endpoints are stateless, read-only, require no authentication, and serve primary-source data unchanged from their individual MIT repositories.

## Local Run & Test

```bash
npm install
npm test
npm start
```

## License

MIT — Cane Capital LLC
