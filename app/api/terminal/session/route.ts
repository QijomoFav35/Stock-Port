/**
 * Stock Port Terminal sign-in (lib/terminalAuth.ts).
 * GET    -> { wallet } of the current session, or { wallet: null }
 * POST   { wallet, issuedAt, nonce, signature } -> sets a 24h HttpOnly cookie when the signature matches the wallet
 * DELETE -> signs out
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { SESSION_COOKIE, sessionWallet, startSession } from "@/lib/terminalAuth";
import { readJson } from "@/lib/readJson";

export const dynamic = "force-dynamic";

const Body = z.object({
  wallet: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
  issuedAt: z.string().max(40),
  nonce: z.string().max(40),
  signature: z.string().regex(/^0x[a-fA-F0-9]+$/).max(20_000),
});

export async function GET(req: NextRequest) {
  return NextResponse.json({ wallet: sessionWallet(req.cookies.get(SESSION_COOKIE)?.value) ?? null });
}

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await readJson(req).catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad sign-in request." }, { status: 400 });
  const r = await startSession(parsed.data);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 403 });
  const res = NextResponse.json({ wallet: parsed.data.wallet });
  res.cookies.set(SESSION_COOKIE, r.cookie, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 24 * 3600 });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ wallet: null });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
