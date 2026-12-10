"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LANGUAGES } from "@/lib/i18n/languages";
import { useT } from "./I18n";
import { api } from "./useApi";

export function Footer({ lang }: { lang: string }) {
  const { t } = useT();
  const router = useRouter();
  const [pending, start] = useTransition();

  async function change(language: string) {
    const r = await api("/api/auth/language", { method: "PUT", json: { language } });
    if (r.ok) start(() => router.refresh());
  }

  return (
    <footer className="site-footer">
      <div className="container row">
        <span>© {new Date().getFullYear()} Hypertube. {t("footer.sources")}</span>
        <label className="small">
          {t("footer.language")}{" "}
          <select
            className="input"
            style={{ width: "auto", display: "inline-block", padding: "4px 8px" }}
            value={lang}
            disabled={pending}
            onChange={(e) => change(e.target.value)}
            data-testid="lang-select"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>{l.label}</option>
            ))}
          </select>
        </label>
      </div>
    </footer>
  );
}
