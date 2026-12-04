const INTERNAL_ORIGIN = "https://lu360.invalid";

export function getAuthLandingUrl(nextPath: string) {
  return `/auth/landing?next=${encodeURIComponent(nextPath)}`;
}

export function getSafeNextDestination(nextPath: string | string[] | undefined) {
  if (
    typeof nextPath !== "string" ||
    !nextPath.startsWith("/") ||
    nextPath.startsWith("//") ||
    nextPath.includes("\\")
  ) {
    return null;
  }

  try {
    const url = new URL(nextPath, INTERNAL_ORIGIN);
    if (url.origin !== INTERNAL_ORIGIN || url.pathname.startsWith("//")) {
      return null;
    }

    if (url.pathname === "/signin" || url.pathname === "/auth/landing") {
      return null;
    }

    return {
      pathname: url.pathname,
      path: `${url.pathname}${url.search}${url.hash}`,
    };
  } catch {
    return null;
  }
}
