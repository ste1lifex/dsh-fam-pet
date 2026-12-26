// 自定义余额查询：JSON 路径取值、认证头、减法、错误处理、设置归一化
import test from 'node:test'
import assert from 'node:assert/strict'
import { queryCustomBalance, readJsonPath, toAmount } from '../lib/customBalance.js'
import { normalizeBalance, normalizeBilling, normalizeSettings, SETTINGS_DEFAULTS } from '../assets/src/shared/protocol.js'

test('readJsonPath / toAmount', () => {
  const j = { data: { balance: '12.5', items: [{ v: 3 }] } }
  assert.equal(readJsonPath(j, 'data.balance'), '12.5')
  assert.equal(readJsonPath(j, 'data.items[0].v'), 3)
  assert.equal(readJsonPath(j, 'nope.x'), undefined)
  assert.equal(toAmount('12.5'), 12.5)
  assert.equal(toAmount('abc'), null)
  assert.equal(toAmount(null), null)
})

test('queryCustomBalance：bearer 认证 + jsonPath', async () => {
  let seen = null
  const fakeFetch = async (url, init) => {
    seen = { url, init }
    return { ok: true, status: 200, text: async () => JSON.stringify({ data: { balance: '42.5' } }) }
  }
  const r = await queryCustomBalance({
    url: 'https://api.x.com/bal', method: 'GET', auth: 'bearer', credential: 'SCNET_API_KEY',
    jsonPath: 'data.balance', currency: 'CNY',
  }, { fetch: fakeFetch, resolveCredential: async (name) => name === 'SCNET_API_KEY' ? 'sk-test' : null })
  assert.equal(r.ok, true)
  assert.equal(r.total, 42.5)
  assert.equal(r.currency, 'CNY')
  assert.equal(seen.init.headers.authorization, 'Bearer sk-test')
  assert.equal(seen.init.method, 'GET')
})

test('queryCustomBalance：custom header + subtractPath（OpenRouter 形态）', async () => {
  let seen = null
  const fakeFetch = async (url, init) => {
    seen = init
    return { ok: true, status: 200, text: async () => JSON.stringify({ data: { total_credits: 100, total_usage: 30.25 } }) }
  }
  const r = await queryCustomBalance({
    url: 'https://openrouter.ai/api/v1/credits', auth: 'header', headerName: 'x-api-key', credential: 'OPENROUTER_KEY',
    jsonPath: 'data.total_credits', subtractPath: 'data.total_usage', currency: 'USD',
  }, { fetch: fakeFetch, resolveCredential: async () => 'sk-or' })
  assert.equal(r.ok, true)
  assert.equal(r.total, 69.75)
  assert.equal(r.currency, 'USD')
  assert.equal(seen.headers['x-api-key'], 'sk-or')
  assert.equal(seen.headers.authorization, undefined)
})

test('queryCustomBalance：出错时给出原因而不是抛', async () => {
  const base = { url: 'https://x.test/bal', auth: 'none', jsonPath: 'balance' }
  assert.equal((await queryCustomBalance({ ...base, url: 'not a url' })).ok, false)
  assert.equal((await queryCustomBalance({ ...base, url: 'file:///etc/passwd' })).reason.includes('http'), true)
  const r1 = await queryCustomBalance({ ...base, auth: 'bearer', credential: '' }, { fetch: async () => ({ ok: true }) })
  assert.equal(r1.ok, false)
  const r2 = await queryCustomBalance(base, { fetch: async () => ({ ok: false, status: 401 }) })
  assert.equal(r2.ok, false); assert.match(r2.reason, /401/)
  const r3 = await queryCustomBalance(base, { fetch: async () => ({ ok: true, status: 200, text: async () => 'not json' }) })
  assert.equal(r3.ok, false)
  const r4 = await queryCustomBalance(base, { fetch: async () => ({ ok: true, status: 200, text: async () => '{"balance":"abc"}' }) })
  assert.equal(r4.ok, false)
  const r5 = await queryCustomBalance(base, { fetch: async () => { throw new Error('boom') } })
  assert.equal(r5.ok, false); assert.match(r5.reason, /boom/)
  const r6 = await queryCustomBalance({ ...base, auth: 'bearer', credential: 'NOPE' }, { fetch: async () => ({ ok: true }), resolveCredential: async () => null })
  assert.equal(r6.ok, false); assert.match(r6.reason, /凭证/)
})

test('normalizeBalance：默认关、间隔夹到 60–3600、非法值回落', () => {
  const d = normalizeBalance(null)
  assert.equal(d.enabled, false)
  assert.equal(d.auth, 'bearer')
  assert.equal(d.currency, 'CNY')
  assert.equal(d.intervalSec, 300)
  const n = normalizeBalance({ enabled: true, url: ' https://a.b/bal ', method: 'POST', auth: 'header', intervalSec: 5, currency: 'EUR' })
  assert.equal(n.enabled, true)
  assert.equal(n.url, 'https://a.b/bal')
  assert.equal(n.method, 'POST')
  assert.equal(n.auth, 'header')
  assert.equal(n.intervalSec, 60)
  assert.equal(n.currency, 'CNY')
  assert.equal(normalizeBalance({ intervalSec: 999999 }).intervalSec, 3600)
  // billing 里带着 balance，且 normalizeSettings 能一路带过来
  const b = normalizeBilling({ balance: { enabled: true, url: 'https://x' } })
  assert.equal(b.balance.enabled, true)
  const st = normalizeSettings({ billing: { balance: { enabled: true, url: 'https://x' } } }, SETTINGS_DEFAULTS)
  assert.equal(st.billing.balance.url, 'https://x')
  assert.equal(normalizeSettings({}, SETTINGS_DEFAULTS).billing.balance.enabled, false)
})
