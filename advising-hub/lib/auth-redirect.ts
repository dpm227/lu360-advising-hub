const INTERNAL_ORIGIN = "https://lu360.invalid";

export function getAuthLandingUrl(nextPath: string) {
  return `/auth/landing?next=${encodeURIComponent(nextPath)}`;
}

export function getSafeNextPath(nextPath?: string) {
  if (
    !nextPath ||
    !nextPath.startsWith("/") ||
    nextPath.startsWith("//") ||
    nextPath.includes("\\")
  ) {
    return null;
  }

  try {
    const url = new URL(nextPath, INTERNAL_ORIGIN);
    if (url.origin !== INTERNAL_ORIGIN) {
      return null;
    }

    if (url.pathname === "/signin" || url.pathname === "/auth/landing") {
      return null;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}
