/** GET /api/squads: the squad board. GET /api/squads?slug=brett: one squad (or squad: null). */
import { NextResponse, type NextRequest } from "next/server";
import { getSquadBoard } from "@/lib/squadBoard";
import { isSlug } from "@/lib/squads";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const board = await getSquadBoard();
    const slug = req.nextUrl.searchParams.get("slug");
    if (slug !== null) {
      const squad = isSlug(slug) ? (board.squads.find((c) => c.slug === slug) ?? null) : null;
      return NextResponse.json({ ok: true, squad, live: board.live });
    }
    return NextResponse.json({ ok: true, ...board }, { headers: { "cache-control": "public, max-age=60" } });
  } catch (e) {
    console.error("[squads]", e);
    return NextResponse.json({ ok: false, message: "Couldn't read the squad board right now." }, { status: 502 });
  }
}
