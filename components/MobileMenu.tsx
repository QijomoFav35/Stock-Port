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

export default function MobileMenu({ path }: { path: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const on = menuHref(path);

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
    <div className={`menu-tab${(on && !hubOf(path)) || open ? " on" : ""}${open ? " open" : ""}`}>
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
        <button ref={btn} type="button" className="menu-btn" aria-label={t("nav.more")} aria-expanded={open} aria-controls="phone-menu" onClick={() => setOpen((v) => !v)}>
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
