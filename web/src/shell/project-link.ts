export const validTab = (value: string | null | undefined) =>
  value && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value) ? value : undefined
/** A non-secret selector. DEV still requires the device's HttpOnly cookie. */
export function projectLink(url: string, tab?: string | null) {
  if (!/^\/(?:api\/)?projekte(?:\/|\?|$)/.test(url)) return url
  const key = validTab(tab === undefined && typeof window !== 'undefined'
    ? new URLSearchParams(location.search).get('tab') : tab)
  if (!key) return url
  const target = new URL(url, 'https://dev.x-portal.eu')
  target.searchParams.set('tab', key)
  return target.pathname + target.search + target.hash
}
