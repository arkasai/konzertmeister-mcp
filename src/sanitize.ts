type Json = Record<string, unknown>;

// The API embeds full organisation objects, which include tokens, billing data and private links.
const ORG_KEYS = new Set(["org", "group", "ownerParentOrg", "membershipSubOrgs"]);
const DROPPED_KEYS = new Set(["privateLinkURL", "checkinQrCodeImageUrl"]);

function pickOrg(org: unknown): unknown {
  if (Array.isArray(org)) return org.map(pickOrg);
  if (!org || typeof org !== "object") return org;
  const { id, name, parentName } = org as Json;
  return { id, name, parentName };
}

export function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, entry]) => !DROPPED_KEYS.has(key) && entry !== null)
      .map(([key, entry]) => [key, ORG_KEYS.has(key) ? pickOrg(entry) : sanitize(entry)]),
  );
}
