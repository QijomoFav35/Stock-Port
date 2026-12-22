/** Inputs of the paid routes. A wrong one is refused in words, before any payment is taken. */
import { agentSymbol } from "@/lib/agentTrade";
import { UNIVERSE } from "@/lib/baskets";
import { NoAnswer } from "@/lib/paidRoute";

export function paidSymbol(raw: string): (typeof UNIVERSE)[number] {
  try {
    return agentSymbol(raw) as (typeof UNIVERSE)[number];
  } catch (e) {
    throw new NoAnswer((e as Error).message, 400);
  }
}
