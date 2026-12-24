/** The largest message any API route reads. A basket order or a chat is a few kB. */
export const MAX_BODY = 256_000;

/** request.json() with a limit. It stops reading at the limit, so a giant message never fills the server's memory. */
export async function readJson(req: Request, max = MAX_BODY): Promise<unknown> {
  return JSON.parse(await readText(req, max));
}
export async function readText(req: Request, max = MAX_BODY): Promise<string> {
  if (Number(req.headers.get("content-length") ?? 0) > max) throw new RangeError("too large");
  const reader = req.body?.getReader();
  if (!reader) return "";
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      void reader.cancel().catch(() => {});
      throw new RangeError("too large");
    }
    parts.push(value);
  }
  return Buffer.concat(parts).toString("utf8");
}
