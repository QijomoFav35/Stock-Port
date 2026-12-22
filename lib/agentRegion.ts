/**
 * Region rule for the agent routes. A person in a browser in a blocked region gets no trades, as everywhere on the site.
 * An agent calls from a server, so its IP says nothing about whose money it is; the caller has to state that the owner is
 * allowed instead. Browsers always send sec-fetch-site and pages can't remove it. Servers don't: sec-fetch-mode is no
 * proof, because Node's own fetch sends it too.
 */
import { GEO_HEADER, isTradingBlocked } from "@/lib/geo";

export const isBrowser = (h: Headers) => !!h.get("sec-fetch-site");
export const blockedBrowser = (h: Headers) => isTradingBlocked(h.get(GEO_HEADER)) && isBrowser(h);
