/**
 * Legal filter for archive.org: only items that carry an explicit license, and either
 * a public-domain mark on a film from 1963 or earlier, or a Creative Commons BY-family license.
 * A denylist removes known false public-domain claims (renewed copyrights).
 */
export const ARCHIVE_LEGAL_QUERY =
  "mediatype:movies AND collection:feature_films AND " +
  "((licenseurl:*publicdomain* AND year:[1890 TO 1963]) OR licenseurl:*licenses\\/by*)";

const DENY_TITLES = [
  /^dracula\b/i,
  /^frankenstein\b/i,
  /^the mummy\b/i,
  /^king kong\b/i,
  /^the wizard of oz\b/i,
  /^gone with the wind\b/i,
  /^casablanca\b/i,
];
const DENY_IDS = new Set<string>([]);

export function isDenied(identifier: string, title: string): boolean {
  return DENY_IDS.has(identifier) || DENY_TITLES.some((re) => re.test(title.trim()));
}

export function licenseOk(licenseUrl: string | null | undefined, year: number | null): boolean {
  if (!licenseUrl) return false;
  if (/creativecommons\.org\/licenses\/by/i.test(licenseUrl)) return true;
  return /publicdomain/i.test(licenseUrl) && year !== null && year >= 1890 && year <= 1963;
}
