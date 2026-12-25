/**
 * What to say when a one-by-one plan stops halfway: some steps are already onchain, so it is never "nothing happened".
 * Returns undefined when nothing was done yet, or when a sent transaction is still pending (its own message is better).
 */
export function stoppedAfter(plan: { label: string }[], done: number, e: unknown): string | undefined {
  if (done <= 0 || (e as { why?: string } | undefined)?.why === "pending") return undefined;
  const finished = plan.slice(0, done).map((c) => c.label).join(", ");
  const next = plan[done]?.label ?? "the next step";
  return `Stopped after ${done} of ${plan.length} steps. Done: ${finished}. Not done: ${next}. Check your balance before you try again.`;
}
