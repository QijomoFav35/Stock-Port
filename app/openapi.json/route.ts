/**
 * GET /openapi.json: the paid endpoints as an OpenAPI 3.1 document, the format x402scan and other agent directories
 * read to list a server. Lists only what can be paid right now: no paths while x402 is switched off.
 */
import { NextResponse } from "next/server";
import { PAYWALL_PRICE } from "@/lib/paywall";
import { X402_ON } from "@/lib/x402";
import { BRIEF_DESCRIPTION, BRIEF_SCHEMA, SITE_URL } from "@/lib/briefInfo";

export const dynamic = "force-dynamic";

export function GET() {
  const paths = X402_ON
    ? {
        "/api/brief": {
          get: {
            operationId: "gapBrief",
            summary: BRIEF_DESCRIPTION,
            tags: ["tokenized-stocks", "base"],
            security: [],
            parameters: [],
            "x-payment-info": {
              price: { mode: "fixed", currency: "USD", amount: (Number(PAYWALL_PRICE) / 1e6).toFixed(6) },
              protocols: [{ x402: {} }],
            },
            responses: {
              "200": { description: "The brief", content: { "application/json": { schema: BRIEF_SCHEMA } } },
              "402": { description: "Payment Required: USDC on Base, x402 exact scheme" },
            },
          },
        },
      }
    : {};
  const doc = {
    openapi: "3.1.0",
    info: {
      title: "Stock Port",
      version: "1.0.0",
      description: "Tokenized stocks on Base: pool price vs reference price, stock and basket trades, loans against stocks.",
      contact: { name: "Stock Port", email: "support@stockport.pro", url: SITE_URL },
      "x-guidance": `GET /api/brief is paid over x402 in USDC on Base: call it once to read the 402, then pay and retry. Trading tools are free at ${SITE_URL}/api/mcp (MCP, Streamable HTTP, no key). They return unsigned Base transactions for the user's own wallet. Not for users in the US, UK or other restricted regions.`,
    },
    servers: [{ url: SITE_URL }],
    externalDocs: { description: "Connect an agent", url: `${SITE_URL}/agents` },
    paths,
  };
  return NextResponse.json(doc, { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" } });
}
