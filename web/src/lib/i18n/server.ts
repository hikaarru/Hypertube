import "server-only";
import { cookies } from "next/headers";
import { getCurrentUser } from "../auth/session";
import { DICTS, type Dict, type MessageKey } from "./dict";
import { isLang, type Lang } from "./languages";

export const LANG_COOKIE = "ht_lang";

/** Logged-in users: their saved preference. Visitors: the footer cookie. Default: English. */
export async function getLang(): Promise<Lang> {
  const user = await getCurrentUser();
  if (user && isLang(user.language)) return user.language;
  const c = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(c) ? c : "en";
}

export async function getT(): Promise<{ lang: Lang; dict: Dict; t: (k: MessageKey) => string }> {
  const lang = await getLang();
  const dict = DICTS[lang];
  return { lang, dict, t: (k) => dict[k] };
}
