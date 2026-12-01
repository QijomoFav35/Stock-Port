/** GET /api/crews: the crew board. GET /api/crews?slug=brett: one crew (or crew: null). */
import { NextResponse, type NextRequest } from "next/server";
import { getCrewBoard } from "@/lib/crewBoard";
import { isSlug } from "@/lib/crews";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const board = await getCrewBoard();
    const slug = req.nextUrl.searchParams.get("slug");
    if (slug !== null) {
      const crew = isSlug(slug) ? (board.crews.find((c) => c.slug === slug) ?? null) : null;
      return NextResponse.json({ ok: true, crew, live: board.live });
    }
    return NextResponse.json({ ok: true, ...board }, { headers: { "cache-control": "public, max-age=60" } });
  } catch (e) {
    console.error("[crews]", e);
    return NextResponse.json({ ok: false, message: "Couldn't read the crew board right now." }, { status: 502 });
  }
}
