/** Dev only: serves the compiled Squads creation code from build/ to the /deploy-squads page. */
import { readFile } from "node:fs/promises";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  if (process.env.NODE_ENV !== "development") return NextResponse.json({ error: "not_found" }, { status: 404 });
  try {
    const bin = (await readFile("build/contracts_Squads_sol_Squads.bin", "utf8")).trim();
    return NextResponse.json({ bytecode: `0x${bin}` });
  } catch {
    return NextResponse.json({ error: "Run npm run squads:build first" }, { status: 400 });
  }
}
