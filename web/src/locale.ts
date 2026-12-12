export type PortalLanguage = 'de' | 'en'
export function language(): PortalLanguage {
  return typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'de'
}
export function t(de: string, en: string) {
  return language() === 'en' ? en : de
}
