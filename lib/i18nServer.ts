/** Server side: the visitor's language, from the sp_lang cookie or else the browser. */
import { cookies, headers } from "next/headers";
import { LANG_COOKIE, browserLang, isLang, makeT, makeTr, type Lang, type Phrases, type Tr } from "@/lib/i18n";
import { THEME_COOKIE, type Theme } from "@/lib/theme";
import es from "@/lib/lang/es.json";
import fr from "@/lib/lang/fr.json";
import pt from "@/lib/lang/pt.json";
import tr from "@/lib/lang/tr.json";
import zh from "@/lib/lang/zh.json";

const PHRASES: Record<Exclude<Lang, "en">, Phrases> = { es, fr, pt, tr, zh };
const made = new Map<Lang, Tr>();

export async function getLang(): Promise<Lang> {
  const chosen = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(chosen) ? chosen : browserLang((await headers()).get("accept-language"));
}

export const getTheme = async (): Promise<Theme> => ((await cookies()).get(THEME_COOKIE)?.value === "night" ? "night" : "day");

/** All translations of a language, for the browser. None for English. */
export const phrasesOf = (lang: Lang): Phrases | undefined => (lang === "en" ? undefined : PHRASES[lang]);

export async function getTr(): Promise<Tr> {
  const lang = await getLang();
  const old = made.get(lang);
  if (old) return old;
  const fresh = makeTr(phrasesOf(lang));
  made.set(lang, fresh);
  return fresh;
}

export async function getT() {
  return makeT(await getTr());
}
