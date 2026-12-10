import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { LocalTime } from "@/components/LocalTime";
import { getCurrentUser } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { isUuid } from "@/lib/http";
import { getT } from "@/lib/i18n/server";
import { getUserRow, toPublicUser } from "@/lib/users";

type Props = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage({ params }: Props) {
  const viewer = await getCurrentUser();
  const { id } = await params;
  if (!viewer) redirect(`/login?next=/users/${id}`);
  if (!isUuid(id)) notFound();
  const row = await getUserRow(id);
  if (!row) notFound();
  // Same serializer as the API: the email is only included for the owner.
  const u = toPublicUser(row, viewer.id);
  const { t, lang } = await getT();
  const watched = await sql<{ id: string; title: string }[]>`
    SELECT m.id, m.title FROM watches w JOIN movies m ON m.id = w.movie_id
    WHERE w.user_id = ${id} AND NOT m.hidden ORDER BY w.watched_at DESC LIMIT 12`;

  return (
    <div className="settings">
      <div className="card profile-head">
        <Avatar src={u.profile_picture_url} name={u.username} className="lg" />
        <div>
          <h1 style={{ marginBottom: 4 }}>{u.first_name} {u.last_name}</h1>
          <p className="muted" style={{ margin: 0 }}>@{u.username}</p>
          {u.email && <p className="small" style={{ margin: "6px 0 0" }} data-testid="own-email">{u.email}</p>}
          <p className="small muted" style={{ margin: "6px 0 0" }}>{t("profile.member")} <LocalTime iso={u.created_at} lang={lang} dateOnly /></p>
          {viewer.id === u.id && <p style={{ marginTop: 10 }}><Link className="btn sm" href="/settings">{t("common.edit")}</Link></p>}
        </div>
      </div>
      {watched.length > 0 && (
        <div className="card">
          <h2 style={{ fontSize: "1.1rem" }}>{t("library.watched")}</h2>
          <ul>
            {watched.map((m) => <li key={m.id}><Link href={`/movies/${m.id}`}>{m.title}</Link></li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
