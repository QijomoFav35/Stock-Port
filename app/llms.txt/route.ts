/** GET /llms.txt: a short index of the site for language models (lib/agentGuide.ts). */
import { LLMS, text } from "@/lib/agentGuide";

export const dynamic = "force-static";
export const GET = () => text(LLMS, "text/plain");
