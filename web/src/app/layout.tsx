import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { I18nProvider } from "@/components/I18n";
import { getCurrentUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { avatarUrl } from "@/lib/upload";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Hypertube", template: "%s · Hypertube" },
  description: "Public-domain films streamed while they download over BitTorrent.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0d0f14" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await headers(); // every page is rendered per request (session, CSP nonce)
  const [{ lang, dict }, user] = await Promise.all([getT(), getCurrentUser()]);
  return (
    <html lang={lang}>
      <body>
        <I18nProvider lang={lang} dict={dict}>
          <Header user={user ? { id: user.id, username: user.username, avatar: avatarUrl(user.avatar_path) } : null} />
          <main id="main">
            <div className="container">{children}</div>
          </main>
          <Footer lang={lang} />
        </I18nProvider>
      </body>
    </html>
  );
}
