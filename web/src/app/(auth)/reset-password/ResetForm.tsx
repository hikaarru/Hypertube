"use client";

import Link from "next/link";
import { useState } from "react";
import { Field } from "@/components/Field";
import { useT } from "@/components/I18n";
import { api } from "@/components/useApi";

export function ResetForm({ token }: { token: string }) {
  const { t } = useT();
  const [done, setDone] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const r = await api("/api/auth/reset", { method: "POST", json: { token, password: new FormData(e.currentTarget).get("password") } });
    setBusy(false);
    if (r.ok) setDone(true);
    else if (r.status === 422) {
      setFields(r.fields);
      if (r.fields.token) setErr(r.fields.token);
    } else setErr(r.status === 429 ? t("common.tooMany") : t("common.error"));
  }

  return (
    <div className="card auth-card">
      <h1>{t("auth.resetTitle")}</h1>
      {done ? (
        <div className="notice ok" role="status">
          {t("auth.resetDone")} <Link href="/login">{t("nav.login")}</Link>
        </div>
      ) : (
        <>
          {err && <div className="notice error" role="alert">{err}</div>}
          <form onSubmit={onSubmit} noValidate>
            <Field label={t("auth.newPassword")} name="password" type="password" autoComplete="new-password" required
              maxLength={128} hint={t("auth.passwordHint")} error={fields.password} />
            <button className="btn primary block" type="submit" disabled={busy}>{busy ? t("common.loading") : t("auth.resetSubmit")}</button>
          </form>
        </>
      )}
    </div>
  );
}
