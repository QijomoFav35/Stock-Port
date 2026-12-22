/** GET /AGENTS.md: the guide an AI agent reads to set itself up (lib/agentGuide.ts). */
import { GUIDE, text } from "@/lib/agentGuide";

export const dynamic = "force-static";
export const GET = () => text(GUIDE);
