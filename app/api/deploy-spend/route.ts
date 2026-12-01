/** Dev only: serves the compiled SpendAgent creation code from build/ to the /deploy-spend page. */
import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  if (process.env.NODE_ENV !== "development") return NextResponse.json({ error: "not_found" }, { status: 404 });
  try {
    const bin = (await readFile("build/contracts_SpendAgent_sol_SpendAgent.bin", "utf8")).trim();
    return NextResponse.json({ bytecode: `0x${bin}` });
  } catch {
    return NextResponse.json({ error: "Run npm run spend:build first" }, { status: 400 });
  }
}
