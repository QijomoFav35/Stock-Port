/** Small shared animations. Each one starts from what is on screen right now, so it can be interrupted at any moment. */
export const calm = () => typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const sizing = new WeakMap<Element, Animation>();

/** Opens or closes a box to its natural size, starting at `from` pixels. */
export function resize(el: HTMLElement, side: "height" | "width", from: number, to?: number, done?: () => void) {
  sizing.get(el)?.cancel();
  const target = to ?? el.getBoundingClientRect()[side];
  if (calm() || Math.abs(target - from) < 1) return done?.();
  const css = getComputedStyle(el);
  // Without border-box the padding and borders come on top of the number.
  const edges = side === "height" ? [css.paddingTop, css.paddingBottom, css.borderTopWidth, css.borderBottomWidth] : [css.paddingLeft, css.paddingRight, css.borderLeftWidth, css.borderRightWidth];
  const extra = css.boxSizing === "border-box" ? 0 : edges.reduce((sum, v) => sum + parseFloat(v), 0);
  const frame = (n: number) => ({ [side]: `${Math.max(0, n - extra)}px`, overflow: "clip" });
  const a = el.animate([frame(from), frame(target)], { duration: 260, easing: EASE });
  sizing.set(el, a);
  a.onfinish = () => {
    sizing.delete(el);
    done?.();
  };
}

type Tops = Map<Element, number>;
/** Where each row is on screen, a running animation included. */
export function rowTops(body: Element): Tops {
  const base = body.getBoundingClientRect().top;
  return new Map([...body.children].map((r) => [r, r.getBoundingClientRect().top - base]));
}
/** After the order changed: every row travels from its old place to its new one, and a new row fades in. */
export function settleRows(body: Element, before: Tops) {
  if (calm()) return;
  for (const r of body.children) for (const a of r.getAnimations()) if (a.id === "row") a.cancel();
  const base = body.getBoundingClientRect().top;
  for (const r of body.children) {
    const was = before.get(r);
    const by = was === undefined ? 0 : was - (r.getBoundingClientRect().top - base);
    if (was !== undefined && Math.abs(by) < 1) continue;
    r.animate(was === undefined ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${by}px)` }, { transform: "none" }], { id: "row", duration: 320, easing: EASE });
  }
}

/** What comes after a row of tabs moves in from the side of the tab that was picked. */
export function slideIn(els: Element[], dir: 1 | -1) {
  if (calm()) return;
  for (const el of els) {
    for (const a of el.getAnimations()) if (a.id === "slide") a.cancel();
    el.animate([{ transform: `translateX(${dir * 14}px)`, opacity: 0.5 }, { transform: "none", opacity: 1 }], { id: "slide", duration: 240, easing: EASE });
  }
}
