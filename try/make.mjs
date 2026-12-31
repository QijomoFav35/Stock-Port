import { mkdirSync, writeFileSync } from "node:fs";
mkdirSync("pages", { recursive: true });
const rows = Array.from({ length: 80 }, (_, i) => `<p style="background:${i % 2 ? "#0a7" : "#fd0"}">row ${i} row ${i} row ${i} row ${i}</p>`).join("");
const base = `*{box-sizing:border-box}html{background:#16202a}body{margin:0;font:20px system-ui}p{margin:0;padding:12px}.t{position:sticky;top:0;z-index:9;background:#22c;color:#fff;padding:16px;height:76px}.n{position:fixed;left:0;right:0;bottom:0;z-index:9;background:#c22;color:#fff;padding:16px;height:64px}`;
const strips = `.t::before,.n::after{content:"";position:absolute;left:0;right:0;height:160px;background:inherit}.t::before{bottom:100%}.n::after{top:100%}`;
const env = `.t{padding-top:calc(16px + env(safe-area-inset-top));height:auto}.n{height:auto;padding-bottom:calc(16px + env(safe-area-inset-bottom))}`;
const v = {
  a_plain: ["", base],
  b_strips: ["", base + strips],
  c_cover: [",viewport-fit=cover", base + env],
  d_cover_strips: [",viewport-fit=cover", base + env + strips],
  e_layer: ["", base + strips + ".t::before,.n::after{will-change:transform}"],
};
for (const [k, [m, css]] of Object.entries(v))
  writeFileSync(`pages/${k}.html`, `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1${m}"><style>${css}</style><div class=t>top ${k}</div>${rows}<div class=n id=n></div><i id=e style="position:fixed;visibility:hidden;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)"></i><script>setInterval(()=>{const c=getComputedStyle(e);n.textContent="env "+c.paddingTop+" "+c.paddingBottom+" h "+innerHeight+" y "+Math.round(scrollY)+" top "+Math.round(document.querySelector(".t").getBoundingClientRect().top)},300)</script>`);
