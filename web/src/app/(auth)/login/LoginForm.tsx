"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field } from "@/components/Field";
import { useT } from "@/components/I18n";
import { OAuthButtons } from "@/components/OAuthButtons";
import { api } from "@/components/useApi";
import type { MessageKey } from "@/lib/i18n/dict";

const OAUTH_ERRORS: Record<string, MessageKey> = {
  oauth_failed: "auth.oauthFailed",
  oauth_unavailable: "auth.oauthUnavailable",
  oauth_no_email: "auth.oauthNoEmail",
  too_many: "common.tooMany",
};

export function LoginForm({ error, next }: { error: string | null; next: string }) {
  const { t } = useT();
  const router = useRouter();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(error && OAUTH_ERRORS[error] ? t(OAUTH_ERRORS[error]) : null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    setMsg(null);
    const r = await api("/api/auth/login", { method: "POST", json: { username: fd.get("username"), password: fd.get("password") } });
    setBusy(false);
    if (r.ok) {
      router.replace(next);
      router.refresh();
      return;
    }
    setFields(r.fields);
    setMsg(r.status === 401 ? t("auth.badCredentials") : r.status === 429 ? t("common.tooMany") : r.status === 422 ? null : t("common.error"));
  }

  return (
    <div className="card auth-card">
      <h1>{t("auth.loginTitle")}</h1>
      {msg && <div className="notice error" role="alert">{msg}</div>}
      <form onSubmit={onSubmit} noValidate>
        <Field label={t("auth.usernameOrEmail")} name="username" autoComplete="username" required maxLength={20} error={fields.username} />
        <Field label={t("auth.password")} name="password" type="password" autoComplete="current-password" required maxLength={128} error={fields.password} />
        <button className="btn primary block" type="submit" disabled={busy}>{busy ? t("common.loading") : t("auth.login")}</button>
      </form>
      <p className="small"><Link href="/forgot-password">{t("auth.forgot")}</Link></p>
      <div className="divider">{t("auth.or")}</div>
      <OAuthButtons />
      <p className="small muted" style={{ marginTop: 16 }}>
        {t("auth.noAccount")} <Link href="/register">{t("nav.register")}</Link>
      </p>
    </div>
  );
}
