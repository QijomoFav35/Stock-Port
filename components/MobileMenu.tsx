"use client";
/**
 * Phones: the fifth tab. A hamburger inside a small pill at the bottom right. On tap the menu card grows out of that
 * corner, the top and bottom bars fold away and the middle one turns into a minus. The icon stays under the thumb, so
 * the same spot closes it. All of it is CSS on transform and opacity: it stays smooth while the page is busy.
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Icon from "@/components/Icon";
import { useT } from "@/components/LangProvider";
import { hubOf } from "@/lib/hubs";
import { MENU, menuHref } from "@/lib/menu";
import { useTr } from "@/components/LangProvider";

export default function MobileMenu({ path }: { path: string }) {
  const tr = useTr();
  const t = useT();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const on = menuHref(path);

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    // The keyboard goes into the menu and stays there until it closes, never to the page behind it.
    const stops = () => [...(box.current?.querySelectorAll<HTMLElement>("a[href], button") ?? [])];
    stops()[0]?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
      if (e.key !== "Tab") return;
      const all = stops();
      const at = all.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (at <= 0 ? all.length - 1 : at - 1) : (at + 1) % all.length;
      e.preventDefault();
      all[next]?.focus();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open]);

  return (
    <div ref={box} {...(open && { role: "dialog", "aria-modal": true, "aria-label": t("nav.more") })} className={`menu-tab${(on && !hubOf(path)) || open ? " on" : ""}${open ? " open" : ""}`}>
      {open && <div className="menu-scrim" role="presentation" onClick={() => setOpen(false)} />}
      <div className="menu-card">
        <nav id="phone-menu" className="menu-body" aria-label={t("nav.more")}>
          {MENU.map((g) => (
            <div key={g.title} role="group" aria-label={t(g.title)}>
              <div className="menu-title">{t(g.title)}</div>
              <div className="menu-grid">
                {g.items.map((i) => (
                  <Link key={i.href} href={i.href} prefetch={open ? null : false} className={on === i.href ? "on" : undefined} aria-current={path === i.href ? "page" : undefined} onClick={() => setOpen(false)}>
                    <Icon name={i.icon} size={20} />
                    <span>{t(i.label)}</span>
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </div>
      <div className="menu-pill">
        <button ref={btn} type="button" className="menu-btn" aria-label={open ? tr("Close menu") : t("nav.more")} aria-expanded={open} aria-controls="phone-menu" onClick={() => setOpen((v) => !v)}>
          <span className="burger" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </button>
      </div>
      <span className="menu-label" aria-hidden="true">
        {t("nav.more")}
      </span>
    </div>
  );
}
