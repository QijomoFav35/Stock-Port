/**
 * How many people signed in to Stock Port through Privy (email or wallet), from Privy's own API.
 * Kept by Privy, so it survives every restart. Off unless PRIVY_APP_SECRET is set (server only).
 * Cached for 10 minutes; pages of 100 users, capped at 50 pages.
 */
const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID || "cmxh6pgwt00ka0glbqooijgrv";

const TTL = 10 * 60_000;
const g = globalThis as unknown as { __privyUsers?: { n: number; at: number } };

export async function privyUserCount(): Promise<number | undefined> {
  const secret = process.env.PRIVY_APP_SECRET;
  if (!secret) return undefined;
  if (g.__privyUsers && Date.now() - g.__privyUsers.at < TTL) return g.__privyUsers.n;
  const auth = "Basic " + Buffer.from(`${PRIVY_APP_ID}:${secret}`).toString("base64");
  let n = 0;
  let cursor: string | undefined;
  try {
    for (let page = 0; page < 50; page++) {
      const u = new URL("https://api.privy.io/v1/users");
      u.searchParams.set("limit", "100");
      if (cursor) u.searchParams.set("cursor", cursor);
      const res = await fetch(u, { headers: { authorization: auth, "privy-app-id": PRIVY_APP_ID }, signal: AbortSignal.timeout(8_000), cache: "no-store" });
      if (!res.ok) throw new Error(`privy ${res.status}`);
      const j = (await res.json()) as { data?: unknown[]; next_cursor?: string | null };
      n += j.data?.length ?? 0;
      cursor = j.next_cursor ?? undefined;
      if (!cursor) break;
    }
    g.__privyUsers = { n, at: Date.now() };
    return n;
  } catch (e) {
    console.warn(`[privy-users] ${(e as Error).message}`);
    return g.__privyUsers?.n;
  }
}
