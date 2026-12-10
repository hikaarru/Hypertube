"use client";

import { useT } from "@/components/I18n";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  const { t } = useT();
  return (
    <div className="center" style={{ textAlign: "center" }} role="alert">
      <h1>{t("common.error")}</h1>
      <button className="btn" type="button" onClick={() => reset()}>{t("common.retry")}</button>
    </div>
  );
}
