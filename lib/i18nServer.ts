/** Server side: read the visitor's language from the sp_lang cookie. */
import { cookies } from "next/headers";
import { LANG_COOKIE, isLang, makeT, type Lang } from "@/lib/i18n";

export async function getLang(): Promise<Lang> {
  const v = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(v) ? v : "en";
}

export async function getT() {
  return makeT(await getLang());
}
