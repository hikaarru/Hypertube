"use client";

import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

/** Server (and hydration) render a stable UTC string; afterwards the browser shows its own locale. */
export function LocalTime({ iso, lang, dateOnly = false }: { iso: string; lang: string; dateOnly?: boolean }) {
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const opts: Intl.DateTimeFormatOptions = dateOnly ? { dateStyle: "long" } : { dateStyle: "medium", timeStyle: "short" };
  const text = hydrated
    ? new Intl.DateTimeFormat(lang, opts).format(new Date(iso))
    : dateOnly ? iso.slice(0, 10) : `${iso.slice(0, 16).replace("T", " ")} UTC`;
  return <time dateTime={iso}>{text}</time>;
}
