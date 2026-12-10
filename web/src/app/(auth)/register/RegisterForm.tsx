"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Field } from "@/components/Field";
import { useT } from "@/components/I18n";
import { OAuthButtons } from "@/components/OAuthButtons";
import { api } from "@/components/useApi";
import { registerSchema } from "@/lib/validation";

export function RegisterForm() {
  const { t } = useT();
  const router = useRouter();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    // Same schema as the server: instant feedback, the server still re-validates everything.
    const local = registerSchema.safeParse(data);
    if (!local.success) {
      const errs: Record<string, string> = {};
      for (const i of local.error.issues) errs[String(i.path[0])] ??= i.message;
      setFields(errs);
      return;
    }
    setBusy(true);
    setMsg(null);
    const r = await api("/api/auth/register", { method: "POST", json: data });
    setBusy(false);
    if (r.ok) {
      router.replace("/library");
      router.refresh();
      return;
    }
    setFields(r.fields);
    if (r.status === 429) setMsg(t("common.tooMany"));
    else if (r.status !== 422 && r.status !== 409) setMsg(t("common.error"));
  }

  return (
    <div className="card auth-card">
      <h1>{t("auth.registerTitle")}</h1>
      {msg && <div className="notice error" role="alert">{msg}</div>}
      <form onSubmit={onSubmit} noValidate>
        <Field label={t("auth.email")} name="email" type="email" autoComplete="email" required maxLength={254} error={fields.email} />
        <Field label={t("auth.username")} name="username" autoComplete="username" required maxLength={20} error={fields.username} />
        <div className="grid-2">
          <Field label={t("auth.firstName")} name="first_name" autoComplete="given-name" required maxLength={50} error={fields.first_name} />
          <Field label={t("auth.lastName")} name="last_name" autoComplete="family-name" required maxLength={50} error={fields.last_name} />
        </div>
        <Field label={t("auth.password")} name="password" type="password" autoComplete="new-password" required maxLength={128}
          hint={t("auth.passwordHint")} error={fields.password} />
        <button className="btn primary block" type="submit" disabled={busy}>{busy ? t("common.loading") : t("auth.register")}</button>
      </form>
      <div className="divider">{t("auth.or")}</div>
      <OAuthButtons />
      <p className="small muted" style={{ marginTop: 16 }}>
        {t("auth.haveAccount")} <Link href="/login">{t("nav.login")}</Link>
      </p>
    </div>
  );
}
