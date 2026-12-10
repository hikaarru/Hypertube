"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { Field } from "@/components/Field";
import { useT } from "@/components/I18n";
import { api } from "@/components/useApi";
import { LANGUAGES } from "@/lib/i18n/languages";

type U = { id: string; username: string; email: string; first_name: string; last_name: string; language: string; avatar: string | null; has_password: boolean };
type Client = { client_id: string; name: string; created_at: string };

function Msg({ m }: { m: { ok: boolean; text: string } | null }) {
  return m ? <div className={`notice ${m.ok ? "ok" : "error"}`} role={m.ok ? "status" : "alert"}>{m.text}</div> : null;
}

function useForm() {
  const [fields, setFields] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  return { fields, setFields, msg, setMsg, busy, setBusy };
}

export function SettingsClient({ user }: { user: U }) {
  const { t } = useT();
  const router = useRouter();
  const profile = useForm();
  const pic = useForm();
  const pwd = useForm();
  const apiF = useForm();
  const [avatar, setAvatar] = useState(user.avatar);
  const [clients, setClients] = useState<Client[]>([]);
  const [secret, setSecret] = useState<{ client_id: string; client_secret: string } | null>(null);

  useEffect(() => {
    void api<Client[]>("/api/oauth/clients").then((r) => r.ok && setClients(r.data));
  }, []);

  async function patch(f: ReturnType<typeof useForm>, init: { json?: unknown; body?: FormData }) {
    f.setBusy(true);
    f.setMsg(null);
    f.setFields({});
    const r = await api<{ profile_picture_url: string | null; language?: string }>(`/api/users/${user.id}`, { method: "PATCH", ...init });
    f.setBusy(false);
    if (r.ok) {
      f.setMsg({ ok: true, text: t("common.saved") });
      return r.data;
    }
    f.setFields(r.fields);
    f.setMsg({ ok: false, text: r.status === 429 ? t("common.tooMany") : Object.values(r.fields)[0] ?? r.message });
    return null;
  }

  async function saveProfile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const changed: Record<string, string> = {};
    for (const k of ["username", "email", "first_name", "last_name", "language"] as const) {
      if (fd[k] !== undefined && fd[k] !== user[k]) changed[k] = fd[k];
    }
    if (!Object.keys(changed).length) return profile.setMsg({ ok: true, text: t("common.saved") });
    if (changed.email && fd.current_password) changed.current_password = fd.current_password;
    const r = await patch(profile, { json: changed });
    if (r) router.refresh(); // header, language and names everywhere
  }

  async function uploadAvatar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const file = (form.elements.namedItem("avatar") as HTMLInputElement).files?.[0];
    const url = (form.elements.namedItem("profile_picture_url") as HTMLInputElement).value.trim();
    if (file) {
      if (file.size > 2 * 1024 * 1024) return pic.setMsg({ ok: false, text: t("settings.avatarHint") });
      const body = new FormData();
      body.set("avatar", file);
      const r = await patch(pic, { body });
      if (r) setAvatar(r.profile_picture_url);
    } else if (url) {
      const r = await patch(pic, { json: { profile_picture_url: url } });
      if (r) setAvatar(r.profile_picture_url);
    }
    form.reset();
  }

  async function savePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const password = fd.get("password");
    if (!password) return;
    const json: Record<string, unknown> = { password };
    if (fd.get("current_password")) json.current_password = fd.get("current_password");
    if (await patch(pwd, { json })) form.reset();
  }

  async function createClient(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    apiF.setBusy(true);
    const r = await api<{ client_id: string; client_secret: string; name: string }>("/api/oauth/clients", {
      method: "POST",
      json: { name: new FormData(form).get("name") },
    });
    apiF.setBusy(false);
    if (r.ok) {
      setSecret(r.data);
      setClients((c) => [...c, { client_id: r.data.client_id, name: r.data.name, created_at: new Date().toISOString() }]);
      apiF.setFields({});
      form.reset();
    } else apiF.setFields(r.fields);
  }

  async function deleteClient(id: string) {
    const r = await api(`/api/oauth/clients/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (r.ok) setClients((c) => c.filter((x) => x.client_id !== id));
  }

  return (
    <div className="settings">
      <h1>{t("settings.title")}</h1>

      <section className="card">
        <h2>{t("settings.profile")}</h2>
        <Msg m={profile.msg} />
        <form onSubmit={saveProfile} noValidate>
          <div className="grid-2">
            <Field label={t("auth.firstName")} name="first_name" defaultValue={user.first_name} maxLength={50} error={profile.fields.first_name} />
            <Field label={t("auth.lastName")} name="last_name" defaultValue={user.last_name} maxLength={50} error={profile.fields.last_name} />
          </div>
          <Field label={t("auth.username")} name="username" defaultValue={user.username} maxLength={20} error={profile.fields.username} />
          <Field label={t("auth.email")} name="email" type="email" defaultValue={user.email} maxLength={254} error={profile.fields.email} />
          {user.has_password && (
            <Field label={t("settings.currentPassword")} name="current_password" type="password" autoComplete="current-password"
              maxLength={128} hint={t("settings.currentPasswordEmail")} error={profile.fields.current_password} />
          )}
          <div className="field">
            <label htmlFor="language">{t("settings.language")}</label>
            <select id="language" name="language" className="input" defaultValue={user.language}>
              {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
            </select>
            <span className="muted small">{t("settings.languageHint")}</span>
          </div>
          <button className="btn primary" type="submit" disabled={profile.busy}>{t("common.save")}</button>
        </form>
      </section>

      <section className="card">
        <h2>{t("settings.avatar")}</h2>
        <Msg m={pic.msg} />
        <div className="profile-head" style={{ marginBottom: 14 }}>
          <Avatar src={avatar} name={user.username} className="lg" />
          <span className="muted small">{t("settings.avatarHint")}</span>
        </div>
        <form onSubmit={uploadAvatar} noValidate>
          <div className="field">
            <label htmlFor="avatar">{t("settings.upload")}</label>
            <input id="avatar" name="avatar" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="input" />
          </div>
          <Field label={t("settings.avatarUrl")} name="profile_picture_url" type="url" placeholder="https://…" maxLength={2048}
            error={pic.fields.profile_picture_url} />
          <button className="btn primary" type="submit" disabled={pic.busy}>{t("common.save")}</button>
        </form>
      </section>

      <section className="card">
        <h2>{t("settings.password")}</h2>
        <Msg m={pwd.msg} />
        <form onSubmit={savePassword} noValidate>
          {user.has_password && (
            <Field label={t("settings.currentPassword")} name="current_password" type="password" autoComplete="current-password"
              maxLength={128} error={pwd.fields.current_password} />
          )}
          <Field label={t("auth.newPassword")} name="password" type="password" autoComplete="new-password" maxLength={128}
            hint={t("auth.passwordHint")} error={pwd.fields.password} />
          <button className="btn primary" type="submit" disabled={pwd.busy}>{t("common.save")}</button>
        </form>
      </section>

      <section className="card">
        <h2>{t("settings.api")}</h2>
        <p className="muted">{t("settings.apiLead")}</p>
        {secret && (
          <div className="secret" role="status">
            <p className="small" style={{ marginTop: 0 }}>{t("settings.apiSecretOnce")}</p>
            <div className="mono">client_id: {secret.client_id}</div>
            <div className="mono">client_secret: {secret.client_secret}</div>
          </div>
        )}
        {clients.length === 0 ? <p className="muted small">{t("settings.apiNone")}</p> : clients.map((c) => (
          <div key={c.client_id} className="client-row">
            <span><strong>{c.name}</strong> <span className="mono muted">{c.client_id}</span></span>
            <button type="button" className="btn sm danger" onClick={() => deleteClient(c.client_id)}>{t("common.delete")}</button>
          </div>
        ))}
        <form onSubmit={createClient} noValidate style={{ marginTop: 14 }}>
          <Field label={t("settings.apiName")} name="name" maxLength={60} error={apiF.fields.name} />
          <button className="btn" type="submit" disabled={apiF.busy}>{t("settings.apiCreate")}</button>
        </form>
      </section>
    </div>
  );
}
