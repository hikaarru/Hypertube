import Link from "next/link";
import { getT } from "@/lib/i18n/server";

export default async function NotFound() {
  const { t } = await getT();
  return (
    <div className="center" style={{ textAlign: "center" }}>
      <h1>{t("common.notFound")}</h1>
      <p className="muted">{t("common.notFoundLead")}</p>
      <Link className="btn" href="/">{t("common.backHome")}</Link>
    </div>
  );
}
