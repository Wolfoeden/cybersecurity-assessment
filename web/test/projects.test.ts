import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import Fastify from 'fastify'
import {projectLink} from '../src/shell/project-link.ts'
import {projectRoutes} from '../server/projects.ts'
import {protectCaseSession, sameLogin} from '../server/existing.ts'
import type {Session} from '@supabase/supabase-js'

test('only clear a project provider cookie when it belongs to the closed login',t=>{
  const prior=process.env.PORTAL_CASE_SESSION_KEY
  t.after(()=>{if(prior) process.env.PORTAL_CASE_SESSION_KEY=prior;else delete process.env.PORTAL_CASE_SESSION_KEY})
  process.env.PORTAL_CASE_SESSION_KEY='a1'.repeat(32)
  const hash='e3'.repeat(32)
  const encrypted=protectCaseSession({access_token:'account-a'} as Session,hash)
  const cookie=(access_token:string)=>'base64-'+Buffer.from(JSON.stringify({access_token})).toString('base64url')
  assert.equal(sameLogin(encrypted,hash,cookie('account-a')),true)
  assert.equal(sameLogin(encrypted,hash,cookie('account-b')),false)
  assert.equal(sameLogin(encrypted,hash,'base64-broken'),false)
})

test('only internal project paths receive the tab selector',()=>{
  const id=randomUUID()
  assert.equal(projectLink('/projekte?bereich=meine',id),'/projekte?bereich=meine&tab='+id)
  assert.equal(projectLink('/api/projekte/datei?id=one',id),'/api/projekte/datei?id=one&tab='+id)
  assert.equal(projectLink('/projekte',null),'/projekte')
  assert.equal(projectLink('https://example.com/projekte',id),'https://example.com/projekte')
  assert.equal(projectLink('/projekte','bogus'),'/projekte')
})

test('project handoff stays in the requested tab and does not forward shared login cookies',async t=>{
  const app=Fastify()
  const origin=new URL('https://dev.x-portal.eu')
  const id=randomUUID()
  projectRoutes(app, async req=>(req.query as {tab:string}).tab===id ? [['auth','this-tab']] : null,origin)
  const original=globalThis.fetch
  t.after(async()=>{globalThis.fetch=original;await app.close()})
  let calls=0
  globalThis.fetch=async (url,options)=>{
    calls++
    const headers=new Headers(options?.headers)
    assert.equal(new URL(String(url)).host,'127.0.0.1:3012')
    assert.equal(headers.get('cookie'),'auth=this-tab')
    assert.equal(headers.get('authorization'),null)
    assert.equal(headers.get('x-forwarded-host'),origin.host)
    return new Response('ok',{headers:{'set-cookie':'shared=other','content-type':'text/plain'}})
  }
  const route='/api/projekte?tab='+id
  for(const [url,status] of [['/api/projekte',400],['/api/projekte?tab='+randomUUID(),401],['/api/projekte/invalid?tab='+id,404]] as const){
    const res=await app.inject({method:'GET',url})
    assert.equal(res.statusCode,status)
  }
  const stale=await app.inject({method:'POST',url:route,headers:{origin:'https://example.org'},payload:{}})
  assert.equal(stale.statusCode,403)
  const conflict=await app.inject({method:'GET',url:route,headers:{'x-portal-tab':randomUUID()}})
  assert.equal(conflict.statusCode,400)
  assert.equal(calls,0)
  const ok=await app.inject({method:'GET',url:route,headers:{authorization:'Bearer unused',cookie:'shared=other'}})
  assert.equal(ok.statusCode,200)
  assert.equal(ok.body,'ok')
  assert.equal(ok.headers['set-cookie'],undefined)
  assert.equal(calls,1)
})
