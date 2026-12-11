export function tabId(): string {
  let tab = sessionStorage.getItem("portal.tab");
  if (!tab) {
    tab = crypto.randomUUID();
    sessionStorage.setItem("portal.tab", tab);
  }
  return tab;
}
export function newTab() {
  actorId = "";
  sessionStorage.removeItem("portal.bound");
  sessionStorage.setItem("portal.tab", crypto.randomUUID());
}
let actorId = "";
export function setActor(id: string) {
  actorId = id;
  sessionStorage.setItem("portal.bound", "1");
}
/** Headers that pick this tab's session, for requests outside api(). */
export function portalHeaders(): Record<string, string> {
  return {
    "X-Portal-Tab": tabId(),
    ...(actorId ? { "X-Portal-Actor": actorId } : {}),
  };
}
export async function api<T>(
  url: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const multipart = body instanceof FormData;
  const r = await fetch(url, {
    method,
    headers: {
      ...portalHeaders(),
      ...(sessionStorage.getItem("portal.bound") ? { "X-Portal-Bound": "1" } : {}),
      ...(body && !multipart ? { "Content-Type": "application/json" } : {}),
    },
    body: multipart ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json();
  if (!r.ok)
    throw Object.assign(new Error(data.error || "Anfrage fehlgeschlagen."), {
      status: r.status,
    });
  return data;
}
export function message(e: unknown) {
  return e instanceof Error ? e.message : "Anfrage fehlgeschlagen.";
}
