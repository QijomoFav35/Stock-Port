/** Files under /.well-known/agent-skills/ (and the older /.well-known/skills/). */
import { NextResponse, type NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { SKILL, SKILL_ABOUT, SKILL_NAME, text } from "@/lib/agentGuide";

export async function GET(req: NextRequest, { params }: { params: Promise<{ file: string[] }> }) {
  const file = (await params).file.join("/");
  if (file === `${SKILL_NAME}/SKILL.md`) return text(SKILL);
  if (file !== "index.json") return new NextResponse("Not found", { status: 404 });
  return NextResponse.json(SKILL_INDEX(req.nextUrl.pathname.includes("agent-skills")), { headers: { "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
}

const SKILL_INDEX = (current: boolean) =>
  current
    ? {
        $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
        skills: [{ name: SKILL_NAME, type: "skill-md", description: SKILL_ABOUT, url: `/.well-known/agent-skills/${SKILL_NAME}/SKILL.md`, digest: `sha256:${createHash("sha256").update(SKILL).digest("hex")}` }],
      }
    : { skills: [{ name: SKILL_NAME, description: SKILL_ABOUT, files: ["SKILL.md"] }] };
