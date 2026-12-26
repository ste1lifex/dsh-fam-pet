// dsh-fam-pet —— 宿主：自定义余额查询（纯函数 + 可注入 fetch）
//
// 设置：settings.billing.balance（见 protocol.js 的 normalizeBalance）。
// 只支持最常见的形态：发一个 GET/POST → 拿 JSON → 按点路径取一个数值（可再减一个字段）。
// 凭证不落盘：按名字去 DSH 的 credentials 服务里取（就是模型设置里那个 API 密钥名）。

const MAX_BYTES = 64 * 1024
const TIMEOUT_MS = 8000

/** 'data.balance' / 'data.items[0].balance' → 沿着对象取值；取不到返回 undefined。 */
export function readJsonPath(obj, path) {
  const raw = String(path == null ? '' : path).trim()
  if (!raw) return undefined
  const parts = raw.replace(/\[(\d+)\]/g, '.$1').split('.').map((x) => x.trim()).filter(Boolean)
  let cur = obj
  for (const key of parts) {
    if (cur === null || cur === undefined) return undefined
    cur = cur[key]
  }
  return cur
}

/** 数值或纯数字字符串 → number；其它 → null。 */
export function toAmount(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}

/**
 * 查一次自定义余额。返回 { ok:true, total, currency } 或 { ok:false, reason }。
 * deps = { fetch (可选), resolveCredential(name) → Promise<string|null> }
 */
export async function queryCustomBalance(cfg, deps) {
  const c = cfg && typeof cfg === 'object' ? cfg : {}
  const d = deps || {}
  const fail = (reason) => ({ ok: false, reason: String(reason).slice(0, 200) })

  let url
  try { url = new URL(String(c.url || '').trim()) } catch (err) { return fail('URL 无效') }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return fail('只支持 http/https')

  const headers = { accept: 'application/json' }
  if (c.auth !== 'none') {
    const name = String(c.credential || '').trim()
    if (!name) return fail('没填凭证名')
    let token = null
    try { token = d.resolveCredential ? await d.resolveCredential(name) : null } catch (err) { token = null }
    if (!token) return fail('DSH 凭证里找不到 ' + name + '（模型设置里那个 API 密钥配了吗？）')
    if (c.auth === 'header') headers[String(c.headerName || 'x-api-key')] = token
    else headers.authorization = 'Bearer ' + token
  }

  const method = c.method === 'POST' ? 'POST' : 'GET'
  const init = { method, headers, redirect: 'follow' }
  if (method === 'POST') {
    headers['content-type'] = 'application/json'
    init.body = '{}'
  }
  try {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') init.signal = AbortSignal.timeout(TIMEOUT_MS)
  } catch (err) { /* 没有就算了 */ }

  const fetchImpl = d.fetch || globalThis.fetch
  if (typeof fetchImpl !== 'function') return fail('这个 Node 没有 fetch')

  let res
  try {
    res = await fetchImpl(url.toString(), init)
  } catch (err) {
    return fail('请求失败：' + String((err && err.message) || err))
  }
  if (!res || !res.ok) return fail('HTTP ' + (res ? res.status : '???'))

  let text = ''
  try { text = await res.text() } catch (err) { return fail('读响应失败') }
  if (text.length > MAX_BYTES) return fail('响应太大（>' + MAX_BYTES + ' 字节）')
  let json
  try { json = JSON.parse(text) } catch (err) { return fail('返回的不是 JSON') }

  const main = toAmount(readJsonPath(json, c.jsonPath))
  if (main === null) return fail('字段「' + (c.jsonPath || '(空)') + '」不是数字')
  let total = main
  if (c.subtractPath) {
    const sub = toAmount(readJsonPath(json, c.subtractPath))
    if (sub === null) return fail('减去字段「' + c.subtractPath + '」不是数字')
    total = main - sub
  }
  return { ok: true, total: Math.round(total * 1e6) / 1e6, currency: c.currency === 'USD' ? 'USD' : 'CNY' }
}
