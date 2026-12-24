/** Pages that belong together, so the bars light up the right tab wherever you are inside a hub. */
const HUBS: Record<string, string[]> = {
  "/baskets": ["/baskets", "/swap", "/perps"],
  "/borrow": ["/borrow", "/loop", "/earn", "/protect"],
  "/dashboard": ["/dashboard"],
};

/** The hub a page is in, by the address of its first tab. */
export const hubOf = (path: string) => Object.keys(HUBS).find((h) => HUBS[h].some((p) => path === p || path.startsWith(p + "/")));
