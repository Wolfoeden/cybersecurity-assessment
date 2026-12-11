export async function api<T>(
  url: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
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
