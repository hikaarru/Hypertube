"use client";

import { createContext, useContext } from "react";
import type { Dict, MessageKey } from "@/lib/i18n/dict";

const Ctx = createContext<{ lang: string; dict: Dict } | null>(null);

export function I18nProvider({ lang, dict, children }: { lang: string; dict: Dict; children: React.ReactNode }) {
  return <Ctx.Provider value={{ lang, dict }}>{children}</Ctx.Provider>;
}

export function useT(): { t: (k: MessageKey) => string; lang: string } {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("I18nProvider missing");
  return { t: (k) => ctx.dict[k], lang: ctx.lang };
}
