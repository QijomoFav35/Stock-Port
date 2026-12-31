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
  f_tall: ["", base + `.t{top:-160px;margin-top:-160px;padding-top:176px;height:236px}.n{bottom:-160px;height:224px}`],
  g_shadow: ["", base + `.t{box-shadow:0 -80px 0 #22c,0 -160px 0 #22c}.n{box-shadow:0 64px 0 #c22,0 128px 0 #c22}`],
  h_scroll: ["", base + `body{position:relative}.s{position:absolute;left:0;right:0;height:160px;z-index:8;animation:m linear both;animation-timeline:scroll(root)}.s1{top:-160px;background:#22c}.s2{top:100vh;background:#c22}@keyframes m{to{transform:translateY(var(--max))}}`],
  i_js: ["", base + `body{position:relative}.s{position:absolute;left:0;right:0;height:160px;z-index:8;will-change:transform}.s1{top:-160px;background:#22c}.s2{top:0;background:#c22}`],
};
const more = {
  h_scroll: `<div class="s s1"></div><div class="s s2"></div><script>document.documentElement.style.setProperty("--max",document.documentElement.scrollHeight-innerHeight+"px")</script>`,
  i_js: `<div class="s s1" id=s1></div><div class="s s2" id=s2></div><script>const f=()=>{s1.style.transform="translateY("+scrollY+"px)";s2.style.transform="translateY("+(scrollY+innerHeight)+"px)"};f();addEventListener("scroll",f,{passive:true})</script>`,
};
for (const [k, [m, css]] of Object.entries(v))
  writeFileSync(`pages/${k}.html`, `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1${m}"><style>${css}</style><div class=t>top ${k}</div>${rows}<div class=n id=n></div><i id=e style="position:fixed;visibility:hidden;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)"></i>${more[k] ?? ""}<script>setInterval(()=>{const c=getComputedStyle(e);n.textContent="env "+c.paddingTop+" "+c.paddingBottom+" h "+innerHeight+" y "+Math.round(scrollY)+" top "+Math.round(document.querySelector(".t").getBoundingClientRect().top)},300)</script>`);
