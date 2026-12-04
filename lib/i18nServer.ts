/** Server side: read the visitor's language from the sp_lang cookie. */
import { cookies } from "next/headers";
import { LANG_COOKIE, isLang, makeT, type Lang } from "@/lib/i18n";

/**
 * Only the nav and footer are translated so far, so the switcher is hidden and every page renders in English.
 * Set I18N_ON=1 (server env) to bring the switcher and the cookie back once full pages are translated.
 */
export const I18N_ON = process.env.I18N_ON === "1";

export async function getLang(): Promise<Lang> {
  if (!I18N_ON) return "en";
  const v = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(v) ? v : "en";
}

export async function getT() {
  return makeT(await getLang());
}
