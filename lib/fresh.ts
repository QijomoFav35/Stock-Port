/**
 * Server memory for numbers that pages show. A visitor gets the saved value at once, and a value older than `fresh` is
 * renewed in the background. Only when there is none, or it is older than `max`, does the visitor wait.
 * Never use it for a check that protects a trade: those read live.
 */
type Entry = { at: number; value?: unknown; busy?: Promise<unknown> };
const kept = ((globalThis as unknown as { __kept?: Map<string, Entry> }).__kept ??= new Map());

export async function keep<T>(key: string, fresh: number, max: number, load: () => Promise<T>): Promise<T> {
  const e: Entry = kept.get(key) ?? { at: 0 };
  kept.set(key, e);
  const age = e.at ? Date.now() - e.at : Infinity;
  if (age < fresh) return e.value as T;
  e.busy ??= load()
    .then((value) => {
      e.value = value;
      e.at = Date.now();
      return value;
    })
    .finally(() => {
      e.busy = undefined;
    });
  if (age < max) {
    e.busy.catch(() => undefined);
    return e.value as T;
  }
  return e.busy as Promise<T>;
}
