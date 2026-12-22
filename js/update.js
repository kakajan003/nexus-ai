// Imports nothing: it has to work even when the other files do not fit together.
const GUARD_MS = 60000;

/** At most one automatic reload a minute, so a page that cannot recover does not loop. */
export function mayReload() {
  try {
    if (Date.now() - Number(sessionStorage.getItem("nexus-reload")) < GUARD_MS) return false;
    sessionStorage.setItem("nexus-reload", String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

/** Renews the browser's copies of our files first; a plain reload may keep old ones for 10 minutes. */
export async function reloadFresh() {
  const files = performance.getEntriesByType("resource").map((e) => new URL(e.name))
    .filter((u) => u.origin === location.origin && /\.(js|css)$/.test(u.pathname)).map((u) => u.pathname + u.search);
  await Promise.allSettled([location.pathname, ...new Set(files)].map((path) => fetch(path, { cache: "reload" })));
  location.reload();
}
