"use client";

import { useState } from "react";
import { Field } from "@/components/Field";
import { useT } from "@/components/I18n";
import { api } from "@/components/useApi";

export default function ForgotPasswordPage() {
  const { t } = useT();
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const r = await api("/api/auth/forgot", { method: "POST", json: { email: new FormData(e.currentTarget).get("email") } });
    setBusy(false);
    if (r.ok) setSent(true);
    else if (r.status === 429) setErr(t("common.tooMany"));
    else if (r.status === 422) setFields(r.fields);
    else setErr(t("common.error"));
  }

  return (
    <div className="card auth-card">
      <h1>{t("auth.forgotTitle")}</h1>
      {sent ? (
        <div className="notice ok" role="status">{t("auth.forgotSent")}</div>
      ) : (
        <>
          <p className="muted">{t("auth.forgotLead")}</p>
          {err && <div className="notice error" role="alert">{err}</div>}
          <form onSubmit={onSubmit} noValidate>
            <Field label={t("auth.email")} name="email" type="email" autoComplete="email" required maxLength={254} error={fields.email} />
            <button className="btn primary block" type="submit" disabled={busy}>{busy ? t("common.loading") : t("auth.sendLink")}</button>
          </form>
        </>
      )}
    </div>
  );
}
