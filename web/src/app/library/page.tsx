import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { GENRES } from "@/lib/sources/genres";
import { LibraryClient } from "./LibraryClient";

export const metadata: Metadata = { title: "Library" };

export default async function LibraryPage() {
  if (!(await getCurrentUser())) redirect("/login?next=/library");
  return <LibraryClient genres={[...GENRES]} />;
}
