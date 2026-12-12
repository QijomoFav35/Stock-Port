/** Dev only: serves the compiled BasketVault creation code from build/ to the /deploy-basket-vault page. */
import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  if (process.env.NODE_ENV !== "development") return NextResponse.json({ error: "not_found" }, { status: 404 });
  try {
    const bin = (await readFile("build/contracts_BasketVault_sol_BasketVault.bin", "utf8")).trim();
    return NextResponse.json({ bytecode: `0x${bin}` });
  } catch {
    return NextResponse.json({ error: "Run npm run basketvault:build first" }, { status: 400 });
  }
}
