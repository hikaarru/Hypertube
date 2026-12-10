import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { avatarUrl } from "@/lib/upload";
import { SettingsClient } from "./SettingsClient";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const u = await getCurrentUser();
  if (!u) redirect("/login?next=/settings");
  return (
    <SettingsClient
      user={{
        id: u.id,
        username: u.username,
        email: u.email,
        first_name: u.first_name,
        last_name: u.last_name,
        language: u.language,
        avatar: avatarUrl(u.avatar_path),
        has_password: u.has_password,
      }}
    />
  );
}
