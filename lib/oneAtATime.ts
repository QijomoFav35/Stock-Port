/**
 * Sends from one server wallet go out one after the other. Loan Guard, Weekend Stop and the paid APIs can share a key,
 * and two sends at the same moment would take the same transaction number, so one of them would fail.
 */
const last = ((globalThis as unknown as { __sends?: Map<string, Promise<unknown>> }).__sends ??= new Map());

export function oneAtATime<T>(wallet: string, send: () => Promise<T>): Promise<T> {
  const turn = (last.get(wallet) ?? Promise.resolve()).then(send, send);
  last.set(wallet, turn.catch(() => undefined));
  return turn;
}
