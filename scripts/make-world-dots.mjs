/**
 * Builds lib/worldDots.ts: the dots of the home page map. One dot per 2 degrees of land, minus every country the site
 * blocks (BLOCKED_COUNTRIES in lib/geo.ts), Antarctica, Crimea and the Donetsk and Luhansk area.
 * Run it again when the blocklist changes. The map data (Natural Earth, public domain) isn't an app dependency:
 *   npm i --no-save world-atlas@2 topojson-client@3 d3-geo@3 && node --experimental-strip-types scripts/make-world-dots.mjs
 */
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { BLOCKED_COUNTRIES } from "../lib/geo.ts";

const require = createRequire(process.env.GEO_DEPS ? `${process.env.GEO_DEPS}/x.js` : import.meta.url);
const { feature } = require("topojson-client");
const { geoContains, geoBounds } = require("d3-geo");
const world = require("world-atlas/countries-50m.json");

/** Two-letter code to the number the map data uses. */
const NUMBER = { US: "840", PR: "630", GU: "316", VI: "850", AS: "016", MP: "580", UM: "581", GB: "826", CU: "192", IR: "364", KP: "408", SY: "760" };
const out = new Set(["010"]);
for (const c of BLOCKED_COUNTRIES) {
  if (!NUMBER[c]) throw new Error(`Add the map number for ${c}`);
  out.add(NUMBER[c]);
}
const inBox = (lon, lat, [w, s, e, n]) => lon >= w && lon <= e && lat >= s && lat <= n;
const HOLES = [[32.4, 44.2, 36.8, 46.2], [36.8, 46.8, 40.3, 50.2]];
const land = feature(world, world.objects.countries).features.map((f) => ({ f, b: geoBounds(f), skip: out.has(f.id) }));

const STEP = 2;
const rows = [];
let dots = 0;
for (let lat = 78; lat >= -56; lat -= STEP) {
  const n = Math.round((360 / STEP) * Math.cos((lat * Math.PI) / 180));
  let bits = "";
  for (let i = 0; i < n; i++) {
    const lon = -180 + ((i + 0.5) * 360) / n;
    const hit = land.find(({ f, b }) => lat >= b[0][1] && lat <= b[1][1] && (b[0][0] > b[1][0] || (lon >= b[0][0] && lon <= b[1][0])) && geoContains(f, [lon, lat]));
    const on = hit && !hit.skip && !HOLES.some((h) => inBox(lon, lat, h));
    if (on) dots++;
    bits += on ? "1" : "0";
  }
  rows.push(`${n}:${bits.padEnd(Math.ceil(n / 4) * 4, "0").match(/.{4}/g).map((x) => parseInt(x, 2).toString(16)).join("")}`);
}
writeFileSync(
  new URL("../lib/worldDots.ts", import.meta.url),
  `/** Made by scripts/make-world-dots.mjs, don't edit by hand. Land dots by latitude row, from 78 north down in steps of 2: "dots in the row:bits in hex". */\nexport const WORLD_ROWS =\n  "${rows.join(" ")}";\n`,
);
console.log(`${dots} dots`);
