import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/validation";
import { getCurrentUser } from "@/lib/auth/session";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  if (await getCurrentUser()) redirect("/library");
  const sp = await searchParams;
  const next = safeNextPath(sp.next);
  return <LoginForm error={typeof sp.error === "string" ? sp.error : null} next={next} />;
}
