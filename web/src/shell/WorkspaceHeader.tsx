'use client'

import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Building2, ChevronDown, Compass, LogOut, Mail, Monitor, Moon, Settings2, Sun, UserRound } from 'lucide-react'
import { projectLink } from './project-link'
import './workspace.css'

export type Role = 'p' | 'c'
type Lang = 'de' | 'en'
type Look = 'system' | 'light' | 'dark'
type Surface = 'projects' | 'assessments' | 'profile' | 'settings' | 'messages'
type Props = {
  logo: ReactNode
  role: Role
  surface: Surface
  name?: string
  email?: string
  tab?: string | null
  canAssess?: boolean
  hasMessages?: boolean
  onLogout?: () => void
  accountOnly?: boolean
  children?: ReactNode
  prefs: ReturnType<typeof usePreferences>
}

function load() {
  let lang: Lang = 'de', theme: Look = 'system'
  try {
    lang = localStorage.getItem('portal-language') === 'en' ? 'en' : 'de'
    const look = localStorage.getItem('portal-theme')
    if (look === 'dark' || look === 'light') theme = look
  } catch { /* private browsing can disable storage */ }
  return { lang, theme }
}
function apply({ lang, theme }: ReturnType<typeof load>) {
  const html = document.documentElement
  html.lang = lang
  html.dataset.theme = html.dataset.portalTheme = theme
}
export function usePreferences(ssr = false) {
  const [values, set] = useState<ReturnType<typeof load>>(() => {
    if (ssr) return { lang: 'de', theme: 'system' }
    const value = load()
    apply(value)
    return value
  })
  useEffect(() => {
    const sync = () => { const next = load(); apply(next); set(next) }
    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === 'portal-theme' || e.key === 'portal-language') sync()
    }
    sync()
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  function update(partial: Partial<ReturnType<typeof load>>) {
    const next = { ...values, ...partial }
    apply(next); set(next)
    try {
      localStorage.setItem('portal-language', next.lang)
      localStorage.setItem('portal-theme', next.theme)
    } catch { /* the current document still updates */ }
  }
  return { ...values, update, t: (de:string, en:string) => values.lang === 'en' ? en : de }
}

export function Preferences({prefs, role, tab}: Pick<Props, 'prefs'|'tab'> & {role?:Role}) {
  const { t, lang, theme, update } = prefs
  return <div className="xp-prefs">
    {role && <fieldset className="xp-mode"><legend>{t('Arbeitsbereich','Workspace')}</legend>
      <div className="xp-choices">
        {(['p','c'] as const).map(r=>{
          const firm = r === 'c'
          const label = firm ? t('Unternehmen','Company') : t('Pionier','Pioneer')
          const content = <>{firm ? <Building2 size={15}/> : <Compass size={15}/>}{label}</>
          return role === r
            ? <span key={r} aria-current="true">{content}</span>
            : <a key={r} href={projectLink('/projekte?bereich='+(firm ? 'unternehmen' : 'pioniere'),tab ?? null)}>{content}</a>
        })}
      </div>
      <p>{role==='p' ? t('Sie suchen Projekte und bewerben sich.','You find projects and apply.') : t('Sie schreiben Projekte aus und beauftragen Assessments.','You post projects and request assessments.')}</p>
    </fieldset>}
    <fieldset><legend>{t('Sprache','Language')}</legend><div className="xp-choices">
      {(['de','en'] as const).map(l => <button key={l} type="button" lang={l} onClick={() => update({lang:l})} aria-pressed={lang === l}>{l === 'de' ? 'Deutsch' : 'English'}</button>)}
    </div></fieldset>
    <fieldset><legend>{t('Darstellung','Appearance')}</legend><div className="xp-choices">
      {([['system',Monitor,t('Grün','Green')],['light',Sun,t('Hell','Light')],['dark',Moon,t('Dunkel','Dark')]] as const).map(([v,Icon,label]) =>
        <button key={v} type="button" aria-pressed={theme === v} onClick={() => update({theme:v})}><Icon size={16} aria-hidden />{label}</button>)}
    </div></fieldset>
  </div>
}

export function WorkspaceHeader({ logo, role, surface, name, email, tab, canAssess=false, hasMessages, onLogout, prefs, accountOnly, children }: Props) {
  const {t, lang} = prefs
  const [open, show] = useState<'account'|null>(null)
  const ref = useRef<HTMLElement>(null)
  const loggedIn = Boolean(name || email)
  const full = loggedIn && !accountOnly
  const company = role === 'c'
  const [unread, setUnread] = useState(hasMessages)
  useEffect(()=>{
    setUnread(hasMessages)
    if (!company || !full) return
    const controller = new AbortController()
    async function checkInbox(){
      try {
        const response = await fetch(projectLink('/api/projekte?unread=company',tab ?? null), {
          cache:'no-store',signal:controller.signal,
          headers:tab ? {'X-Portal-Tab':tab} : {},
        })
        if (response.ok) {
          const result = await response.json()
          if (!controller.signal.aborted && typeof result.unread === 'boolean') setUnread(result.unread)
        }
      } catch { /* An unavailable inbox must not interrupt an assessment. */ }
    }
    void checkInbox()
    window.addEventListener('focus',checkInbox)
    return ()=>{controller.abort();window.removeEventListener('focus',checkInbox)}
  },[company,full,tab,hasMessages])
  const inboxLabel = company && unread ? t('Nachrichten · Neue Bewerbung','Messages · New application') : t('Nachrichten','Messages')
  const initials = (name || email || '').split('@')[0].trim().split(/[.\s_-]+/).slice(0,2).map(p=>p[0]).join('').toUpperCase()
  const profileTitle = company ? t('Unternehmensprofil','Company profile') : t('Mein Profil','My profile')
  const pioneer = t('Pionier','Pioneer'), business = t('Unternehmen','Company')
  const settings = t('Einstellungen','Settings')
  const link = (query: string) => projectLink('/projekte?bereich='+query, tab)
  const url = (section: Surface, r = role) => {
    const firm = r === 'c'
    if (section === 'assessments') return '/?bereich='+r+'&liste=1'+(tab ? '&tab='+encodeURIComponent(tab) : '&from=projects')
    if (section === 'messages') return link((firm ? 'bewerbungen' : 'meine') + '&postfach=1')
    if (section === 'settings') return link('einstellungen&rolle='+r)
    if (section === 'profile') return link(firm ? 'firma' : 'profil')
    return link(firm ? 'unternehmen' : 'pioniere')
  }
  const who = t('Konto und Einstellungen','Account and settings')
  useEffect(()=>{
    function dismiss(e: PointerEvent) { if (!ref.current?.contains(e.target as Node)) show(null) }
    document.addEventListener('pointerdown', dismiss)
    return ()=>document.removeEventListener('pointerdown', dismiss)
  },[])
  return <header ref={ref} className="xp-top" onKeyDown={e=>{
    if (e.key === 'Escape' && open) {
      ref.current?.querySelector<HTMLButtonElement>('[aria-expanded=true]')?.focus()
      show(null)
    }
  }} onBlur={e=>{ if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) show(null) }}>
    <a className="xp-logo" href={full?url('projects'):'https://x-portal.eu/'} aria-label={t('XPORTAL Startseite','XPORTAL home')}>{logo}</a>
    {full && <>
      <span className="xp-divider"/>
      <span className="xp-role">{company?<Building2 size={16} />:<Compass size={16} />}{company?business:pioneer}</span>
      <nav className="xp-links" aria-label={t('Hauptmenü','Main navigation')}>
        <a href={url('projects')} aria-current={surface==='projects'?'page':undefined}>
          {company ? t('Ausschreibungen','Listings') : t('Projekte','Projects')}</a>
        {(company || canAssess) && <a href={url('assessments')} aria-current={surface==='assessments'?'page':undefined}>
          {company ? t('Assessments','Assessments') : t('Prüfwerkzeug','Assessor tools')}</a>}
        <a href={url('profile')} aria-label={profileTitle} aria-current={surface==='profile'?'page':undefined}>
          <span className="xp-profile-label">{profileTitle}</span><span className="xp-profile-short">{t('Profil','Profile')}</span>
        </a>
      </nav>
      <a className={'xp-mail'+(company&&unread?' xp-dot':'')} href={url('messages')} aria-label={inboxLabel} title={inboxLabel}><Mail size={19}/></a>
      <span className="xp-divider"/>
    </>}
    <button className="xp-person" type="button" title={who} aria-label={who} aria-expanded={open==='account'} onClick={()=>show(open==='account'?null:'account')}>
      {loggedIn?<span className="xp-initials">{initials||<UserRound size={17}/>}</span>:<><Settings2 size={17}/>{lang==='en'?'EN':'DE'}</>}<ChevronDown size={14}/>
    </button>
    {open==='account' && <div className="xp-pop">
      {loggedIn && <div className="xp-identity"><span className="xp-initials">{initials}</span><span>{name||email}{email && name && email!==name && <small>{email}</small>}</span></div>}
      {full && <><a href={url('profile')}>{company?<Building2 size={17}/>:<UserRound size={17}/>}{profileTitle}</a>
        <a href={url('settings')}><Settings2 size={17}/>{settings}</a></>}
      <Preferences prefs={prefs} role={full ? role : undefined} tab={tab}/>
      {loggedIn && <>
        <a href="/?wechsel=1" target="_blank" rel="noopener noreferrer"><ArrowUpRight size={17}/>{t('Anderes Konto in neuem Tab öffnen','Open another account in a new tab')}</a>
        <button type="button" onClick={()=>{ show(null);onLogout?.() }}><LogOut size={17}/>{t('Abmelden','Sign out')}</button>
      </>}
    </div>}
    {children}
  </header>
}
