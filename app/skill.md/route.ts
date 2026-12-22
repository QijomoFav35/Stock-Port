/** GET /skill.md: the guide as an installable skill (lib/agentGuide.ts). */
import { SKILL, text } from "@/lib/agentGuide";

export const dynamic = "force-static";
export const GET = () => text(SKILL);
