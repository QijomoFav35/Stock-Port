/**
 * GET /openapi.json: the paid endpoints as an OpenAPI 3.1 document, the format x402scan and other agent directories
 * read to list a server. Lists only what can be paid right now: no paths while x402 is switched off.
 */
import { NextResponse } from "next/server";
import { SERVICES } from "@/lib/agentServices";
import { X402_ON } from "@/lib/x402";
import { SITE_URL } from "@/lib/briefInfo";

export const dynamic = "force-dynamic";

export function GET() {
  const paths = X402_ON
    ? Object.fromEntries(
        SERVICES.map((s) => [
          s.path,
          {
            get: {
              operationId: s.id,
              summary: s.name,
              description: s.description,
              tags: ["tokenized-stocks", "base"],
              security: [],
              parameters: Object.entries(s.params).map(([name, p]) => ({ name, in: "query", required: !!p.required, description: p.description, schema: { type: p.type }, ...(s.input[name] ? { example: s.input[name] } : {}) })),
              "x-payment-info": { price: { mode: "fixed", currency: "USD", amount: Number(s.usd).toFixed(6) }, protocols: [{ x402: {} }] },
              responses: {
                "200": { description: s.name, content: { "application/json": { schema: s.schema, example: s.example } } },
                "402": { description: "Payment Required: USDC on Base, x402 exact scheme" },
              },
            },
          },
        ]),
      )
    : {};
  const doc = {
    openapi: "3.1.0",
    info: {
      title: "Stock Port",
      version: "1.0.0",
      description: "Tokenized stocks on Base: pool price vs reference price, stock and basket trades, loans against stocks.",
      contact: { name: "Stock Port", email: "support@stockport.pro", url: SITE_URL },
      "x-guidance": `Every path here is a GET paid over x402 in USDC on Base: call it once to read the 402, then pay and repeat. You are charged only when an answer is ready. Trading is free at ${SITE_URL}/api/mcp (MCP, Streamable HTTP, no key): its tools return unsigned Base transactions that your own wallet signs. Setup and examples: ${SITE_URL}/AGENTS.md`,
    },
    servers: [{ url: SITE_URL }],
    externalDocs: { description: "Connect an agent", url: `${SITE_URL}/agents` },
    paths,
  };
  return NextResponse.json(doc, { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" } });
}
