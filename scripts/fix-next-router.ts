/**
 * Corrects a mistake in the Next.js 15.5 router (still there in 15.5.31), before every build and `npm run dev`.
 *
 * A page's data can arrive after the visitor has already pressed Back or opened another page. The router then put that
 * page on screen anyway, under the address of the page the visitor was on. With this, late data is used only while the
 * visitor is still on the page that asked for it. A page whose data was dropped asks again when it is opened next.
 *
 * It edits two files of the installed package, and running it twice changes nothing. When an update of Next.js changes
 * those lines the build stops here. Run `npm ci && npm run check-back`: if that passes, Next.js fixed it, so delete this file
 * and its line in next.config.ts.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MARK = "/* stockport: late page data */";

const SAME_PAGE = `${MARK}
function samePage(a, b) {
    if (!a || !b || String(a[0]) !== String(b[0])) return false;
    const keys = Object.keys(a[1]);
    return keys.length === Object.keys(b[1]).length && keys.every((k)=>samePage(a[1][k], b[1][k]));
}
`;

type Edit = [find: string | RegExp, replace: string];

const EDITS: Record<string, Edit[]> = {
  "router-reducer/reducers/server-patch-reducer.js": [
    [/(?:export )?function serverPatchReducer\(state, action\) \{\n/, `${SAME_PAGE}$&    if (!samePage(action.previousTree, state.tree)) {\n        action.onDropped();\n        return state;\n    }\n`],
  ],
  "layout-router.js": [
    ["let lazyData = cacheNode.lazyData;", `${MARK}\n        let lazyData = cacheNode.lazyData?.dropped ? null : cacheNode.lazyData;`],
    [/previousTree: fullTree,\n/, `$&                        onDropped: ()=>{\n                            request.dropped = true;\n                        },\n`],
    [/cacheNode\.lazyData = lazyData = /, "const request = cacheNode.lazyData = lazyData = "],
  ],
};

export function fixNextRouter(root = process.cwd()) {
  for (const build of ["dist/client/components", "dist/esm/client/components"]) {
    for (const [name, edits] of Object.entries(EDITS)) {
      const file = join(root, "node_modules/next", build, name);
      if (!existsSync(file)) throw new Error(`fix-next-router: ${file} is missing. Read scripts/fix-next-router.ts.`);
      let code = readFileSync(file, "utf8");
      if (code.includes(MARK)) continue;
      for (const [find, replace] of edits) {
        if (code.split(find).length !== 2) throw new Error(`fix-next-router: Next.js changed ${name}. Read scripts/fix-next-router.ts.`);
        code = code.replace(find, replace);
      }
      writeFileSync(file, code);
    }
  }
}
