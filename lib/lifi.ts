/** LI.FI's API, server only. LIFI_API_KEY (optional) raises the limit from 75 quotes per two hours for the whole site. */
const API = "https://li.quest/v1";

export class LifiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function lifi<T>(path: string, params: Record<string, string>, timeout = 20_000): Promise<T> {
  const key = process.env.LIFI_API_KEY?.trim();
  const res = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, {
    headers: key ? { "x-lifi-api-key": key } : {},
    signal: AbortSignal.timeout(timeout),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new LifiError(res.status, j.message ?? `LI.FI ${res.status}`);
  return j as T;
}
