"use client";

import { useT } from "./I18n";

/**
 * Plain <a> on purpose: the OAuth flow must be a full top-level navigation to an API route that
 * redirects to the provider. A client-side <Link> would try to fetch it as an RSC payload.
 */
export function OAuthButtons() {
  const { t } = useT();
  return (
    /* eslint-disable @next/next/no-html-link-for-pages */
    <div className="oauth">
      <a className="btn block" href="/api/auth/42" data-testid="oauth-42">{t("auth.with42")}</a>
      <a className="btn block" href="/api/auth/github" data-testid="oauth-github">{t("auth.withGithub")}</a>
      <a className="btn block" href="/api/auth/google" data-testid="oauth-google">{t("auth.withGoogle")}</a>
    </div>
    /* eslint-enable @next/next/no-html-link-for-pages */
  );
}
