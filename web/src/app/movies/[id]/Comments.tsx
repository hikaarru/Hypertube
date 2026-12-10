"use client";

import Link from "next/link";
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { LocalTime } from "@/components/LocalTime";
import { useT } from "@/components/I18n";
import { api } from "@/components/useApi";

export type CommentItem = {
  id: string;
  comment: string;
  username: string;
  author_id: string;
  author_picture_url: string | null;
  date: string;
  updated_at: string;
};

export function Comments({ movieId, initial, me }: { movieId: string; initial: CommentItem[]; me: { id: string; username: string } }) {
  const { t, lang } = useT();
  const [items, setItems] = useState(initial);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  async function post(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return setErr(t("comments.placeholder"));
    setBusy(true);
    const r = await api<CommentItem>(`/api/movies/${movieId}/comments`, { method: "POST", json: { comment: body } });
    setBusy(false);
    if (r.ok) {
      setItems((list) => [r.data, ...list]);
      setText("");
      setErr(null);
    } else setErr(r.fields.comment ?? (r.status === 429 ? t("common.tooMany") : t("common.error")));
  }

  async function save(id: string, body: string) {
    const r = await api<CommentItem>(`/api/comments/${id}`, { method: "PATCH", json: { comment: body } });
    if (r.ok) {
      setItems((list) => list.map((c) => (c.id === id ? r.data : c)));
      setEditing(null);
    } else setErr(r.fields.comment ?? t("common.error"));
  }

  async function remove(id: string) {
    const r = await api(`/api/comments/${id}`, { method: "DELETE" });
    if (r.ok) setItems((list) => list.filter((c) => c.id !== id));
  }

  return (
    <section aria-labelledby="comments-title">
      <h2 id="comments-title">{t("comments.title")} <span className="muted">({items.length})</span></h2>
      <form onSubmit={post} className="card" style={{ marginBottom: 16, padding: 16 }} noValidate>
        <label htmlFor="new-comment" className="sr-only">{t("comments.placeholder")}</label>
        <textarea id="new-comment" className="input" value={text} maxLength={1000} placeholder={t("comments.placeholder")}
          onChange={(e) => setText(e.target.value)} data-testid="comment-input" />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8, gap: 10 }}>
          <span className="small muted">{text.length}/1000</span>
          <button className="btn primary" type="submit" disabled={busy}>{t("comments.post")}</button>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
      </form>
      <div className="comments" data-testid="comments">
        {items.length === 0 && <p className="muted">{t("comments.empty")}</p>}
        {items.map((c) => (
          <div key={c.id} className="comment" data-testid="comment">
            <Link href={`/users/${c.author_id}`} aria-label={c.username}><Avatar src={c.author_picture_url} name={c.username} /></Link>
            <div>
              <div className="head">
                <Link href={`/users/${c.author_id}`}><strong>{c.username}</strong></Link>
                <span className="small muted"><LocalTime iso={c.date} lang={lang} />{c.updated_at !== c.date ? ` · ${t("comments.edited")}` : ""}</span>
              </div>
              {editing?.id === c.id ? (
                <>
                  <textarea className="input" value={editing.text} maxLength={1000} aria-label={t("common.edit")}
                    onChange={(e) => setEditing({ id: c.id, text: e.target.value })} />
                  <div className="actions">
                    <button className="btn sm primary" type="button" onClick={() => save(c.id, editing.text)}>{t("common.save")}</button>
                    <button className="btn sm" type="button" onClick={() => setEditing(null)}>{t("common.cancel")}</button>
                  </div>
                </>
              ) : (
                <>
                  {/* Rendered as text by React: user content can never become HTML. */}
                  <p className="body">{c.comment}</p>
                  {c.author_id === me.id && (
                    <div className="actions">
                      <button className="btn sm" type="button" onClick={() => setEditing({ id: c.id, text: c.comment })}>{t("common.edit")}</button>
                      <button className="btn sm danger" type="button" onClick={() => remove(c.id)}>{t("common.delete")}</button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
