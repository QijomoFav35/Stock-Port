"use client";
/**
 * Phones: the fifth tab. A hamburger inside a small pill at the bottom right. On tap the top and bottom bars fade and
 * collapse, the middle bar spins a full turn into a minus, and the pill springs up into the menu card. The icon stays
 * under the thumb, so the same spot closes it.
 *
 * Motion's layout code loads on its own, on phones only. Until it arrives the menu works without the animation.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, LazyMotion, MotionConfig } from "motion/react";
import * as m from "motion/react-m";
import Icon from "@/components/Icon";
import { useT } from "@/components/LangProvider";
import { MENU, menuHref } from "@/lib/menu";

const PHONE = "(max-width: 720px)";
const SPRING = { type: "spring", stiffness: 420, damping: 34, mass: 0.9 } as const;
const SPIN = { type: "spring", stiffness: 240, damping: 20 } as const;

function onPhone(run: () => void) {
  const q = window.matchMedia(PHONE);
  if (q.matches) run();
  else q.addEventListener("change", run, { once: true });
}

function Bars({ open, live }: { open: boolean; live: boolean }) {
  if (!live) {
    return (
      <span className={`burger${open ? " minus" : ""}`} aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
    );
  }
  const edge = (y: number) => ({ initial: false as const, animate: open ? { opacity: 0, y, scaleX: 0.2 } : { opacity: 1, y: 0, scaleX: 1 }, transition: { duration: 0.16 } });
  return (
    <span className="burger" aria-hidden="true">
      <m.span {...edge(6)} />
      <m.span initial={false} animate={{ rotate: open ? 360 : 0 }} transition={SPIN} />
      <m.span {...edge(-6)} />
    </span>
  );
}

export default function MobileMenu({ path }: { path: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [live, setLive] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const on = menuHref(path);

  // One promise for LazyMotion: it resolves once the animation code is here, which never happens on desktop.
  const [features] = useState(() => () =>
    new Promise<typeof import("@/lib/motionFeatures").default>((done) =>
      onPhone(() =>
        void import("@/lib/motionFeatures")
          .then((x) => {
            done(x.default);
            setLive(true);
          })
          .catch(() => undefined),
      ),
    ),
  );

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open]);

  return (
    <LazyMotion features={features}>
      <MotionConfig reducedMotion="user" transition={SPRING}>
        <div className={`menu-tab${on || open ? " on" : ""}`}>
          {open && <div className="menu-scrim" role="presentation" onClick={() => setOpen(false)} />}
          <m.div layout className={`menu-pill${open ? " open" : ""}`} style={{ borderRadius: open ? 26 : 16 }}>
            <AnimatePresence mode="popLayout" initial={false}>
              {open && (
                <m.nav
                  key="menu"
                  id="phone-menu"
                  layout="position"
                  className="menu-body"
                  aria-label={t("nav.more")}
                  initial={live ? { opacity: 0, y: 14 } : false}
                  animate={{ opacity: 1, y: 0, transition: { delay: 0.08, duration: 0.2 } }}
                  exit={{ opacity: 0, transition: { duration: 0.08 } }}
                >
                  {MENU.map((g) => (
                    <div key={g.title} role="group" aria-label={t(g.title)}>
                      <div className="menu-title">{t(g.title)}</div>
                      <div className="menu-grid">
                        {g.items.map((i) => (
                          <Link key={i.href} href={i.href} prefetch={false} className={on === i.href ? "on" : undefined} aria-current={path === i.href ? "page" : undefined} onClick={() => setOpen(false)}>
                            <Icon name={i.icon} size={20} />
                            <span>{t(i.label)}</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  ))}
                </m.nav>
              )}
            </AnimatePresence>
            <m.button ref={btn} layout="position" type="button" className="menu-btn" aria-label={t("nav.more")} aria-expanded={open} aria-controls={open ? "phone-menu" : undefined} onClick={() => setOpen((v) => !v)}>
              <Bars open={open} live={live} />
            </m.button>
          </m.div>
          <span className="menu-label" aria-hidden="true">
            {t("nav.more")}
          </span>
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}
