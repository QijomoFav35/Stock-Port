/**
 * Does the installed Next.js router ignore a page's data that arrives after the visitor left that page?
 * Tests the package as it is on disk: `npm ci && npm run check-back` tests Next.js itself, after a build it tests ours.
 */
import Module, { createRequire } from "node:module";

// Next.js only adds this reader of server answers while building. The check never reads one.
const load = Module._load;
Module._load = (name, ...rest) => (name.startsWith("react-server-dom-webpack/") ? {} : load(name, ...rest));
const { serverPatchReducer } = createRequire(import.meta.url)("next/dist/client/components/router-reducer/reducers/server-patch-reducer.js");

const tree = (...path) => ["", { children: path.reduceRight((below, s) => [s, below ? { children: below } : {}], null) }, undefined, undefined, true];
const markets = () => tree("markets", "__PAGE__");
const stock = () => tree("stocks", ["symbol", "tslac", "d"], "__PAGE__");
const state = (t) => ({
  tree: t, canonicalUrl: "/markets", nextUrl: "/markets", prefetchCache: new Map(), focusAndScrollRef: { segmentPaths: [] },
  pushRef: { pendingPush: false }, cache: { lazyData: null, rsc: "", prefetchRsc: null, head: null, prefetchHead: null, loading: null, parallelRoutes: new Map() },
});
const late = (onDropped) => ({
  type: "server-patch", previousTree: stock(), navigatedAt: 1, onDropped,
  serverResponse: { canonicalUrl: undefined, flightData: [{ pathToSegment: [], segmentPath: [], segment: "", tree: stock(), seedData: ["", "", {}, null, false], head: null, isHeadPartial: false, isRootRender: true }] },
});

let fails = 0;
const check = (name, ok) => { if (!ok) fails++; console.log(ok ? "ok  " : "FAIL", name); };

let dropped = 0;
const away = state(markets());
check("late data for a page you left is ignored", serverPatchReducer(away, late(() => dropped++)) === away);
check("the page it was for will ask again", dropped === 1);
const here = state(stock());
dropped = 0;
check("data for the page you are on is used", serverPatchReducer(here, late(() => dropped++)) !== here && dropped === 0);
console.log(`${fails} failed`);
process.exit(fails ? 1 : 0);
