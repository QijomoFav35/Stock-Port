"use client";
/** Client side: the language chosen on the server and its translations, shared with client components through context. */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { makeT, makeTr, type Lang, type Phrases, type T, type Tr } from "@/lib/i18n";

const plain = makeTr();
const Ctx = createContext<{ lang: Lang; t: T; tr: Tr }>({ lang: "en", t: makeT(plain), tr: plain });

export function LangProvider({ lang, phrases, children }: { lang: Lang; phrases?: Phrases; children: ReactNode }) {
  const value = useMemo(() => {
    const tr = makeTr(phrases);
    return { lang, t: makeT(tr), tr };
  }, [lang, phrases]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLang = () => useContext(Ctx);
export const useT = () => useContext(Ctx).t;
export const useTr = () => useContext(Ctx).tr;
