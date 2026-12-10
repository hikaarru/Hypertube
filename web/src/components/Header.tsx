"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Avatar } from "./Avatar";
import { useT } from "./I18n";

type Props = { user: { id: string; username: string; avatar: string | null } | null };

export function Header({ user }: Props) {
  const { t } = useT();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const cur = (p: string) => (pathname === p || pathname.startsWith(`${p}/`) ? "page" : undefined);

  return (
    <header className="site-header">
      <div className="container bar">
        <Link href={user ? "/library" : "/"} className="brand" aria-label="Hypertube home">
          <span className="logo" aria-hidden="true">H</span>
          <span>Hypertube</span>
        </Link>
        <button
          type="button"
          className="btn sm nav-toggle"
          aria-expanded={open}
          aria-controls="main-nav"
          onClick={() => setOpen((o) => !o)}
        >
          {t("nav.menu")}
        </button>
        <nav id="main-nav" className={`nav${open ? " open" : ""}`} onClick={() => setOpen(false)}>
          {user ? (
            <>
              <Link href="/library" aria-current={cur("/library")}>{t("nav.library")}</Link>
              <Link href={`/users/${user.id}`} aria-current={cur(`/users/${user.id}`)}>{t("nav.profile")}</Link>
              <Link href="/settings" aria-current={cur("/settings")}>{t("nav.settings")}</Link>
              {/* One click, from every page: a real form POST, works even without JavaScript. */}
              <form action="/api/auth/logout" method="post">
                <button type="submit" className="link" data-testid="logout">{t("nav.logout")}</button>
              </form>
              <Avatar src={user.avatar} name={user.username} className="avatar-sm" />
            </>
          ) : (
            <>
              <Link href="/login" aria-current={cur("/login")}>{t("nav.login")}</Link>
              <Link href="/register" aria-current={cur("/register")}>{t("nav.register")}</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
