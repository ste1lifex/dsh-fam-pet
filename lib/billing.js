// dsh-fam-pet —— 宿主：计费（纯函数）
//
// 内置价目单位：元 / 百万 token；数组下标 0=谷价 1=峰价，与 DeepSeek 峰谷计费一致。
// 键是模型名子串，按长度降序匹配（避免 "pro" 误伤别的模型）。
//
// 自定义供应商（settings.billing，结构见 protocol.js 的 normalizeBilling）：
//   · 先按 provider + 模型子串顺序匹配 custom 规则，命中即用该价目
//   · 不是 DeepSeek 官方 provider 又没命中时：fallback='zero' 不计费（默认），
//     fallback='deepseek' 才回退到内置价目
//   · peak='none' 时不分峰谷，一律取谷价（数组下标 0）

import { computePeriod, computeSchedulePeriod } from './period.js'
import { normalizeBilling } from '../assets/src/shared/protocol.js'

export const PRICES = {
  'deepseek-v4-pro': { hit: [0.15, 0.3], miss: [4.5, 9.0], out: [13.5, 27.0] },
  'deepseek-flash': { hit: [0.02, 0.04], miss: [1, 2], out: [4, 8] },
  'deepseek-v4-flash': { hit: [0.02, 0.04], miss: [1, 2], out: [4, 8] },
  'deepseek-v4-flash-vision-exp': { hit: [0.02, 0.04], miss: [1, 2], out: [4, 8] },
}

export const DEFAULT_PRICE = { hit: [0.02, 0.04], miss: [1, 2], out: [4, 8] }

export function priceFor(model) {
  const m = String(model || '').toLowerCase()
  for (const key of Object.keys(PRICES).sort((a, b) => b.length - a.length)) {
    if (m.indexOf(key) !== -1) return PRICES[key]
  }
  return DEFAULT_PRICE
}

/** 一条 assistant/message 的 token 总量（cache 计入输入侧）。 */
export function tokenCount(usage) {
  return (Number(usage.inputTokens) || 0)
    + (Number(usage.cacheReadTokens) || 0)
    + (Number(usage.outputTokens) || 0)
}

function isOfficialProvider(provider) {
  const p = String(provider || '').trim().toLowerCase()
  return p === '' || p.startsWith('deepseek')
}

function ruleHits(rule, provider, model) {
  const rp = String(rule.provider || '').trim().toLowerCase()
  if (rp && rp !== '*' && rp !== String(provider || '').trim().toLowerCase()) return false
  const rm = String(rule.model || '').trim().toLowerCase()
  if (rm && rm !== '*' && String(model || '').toLowerCase().indexOf(rm) === -1) return false
  return true
}

function priceAt(value, peak) {
  if (!Array.isArray(value)) return Number(value) || 0
  const v = peak ? value[1] : value[0]
  return Number.isFinite(Number(v)) ? Number(v) : Number(value[0]) || 0
}


/** 按设置算一个时刻的峰/谷：deepseek=北京时间官方规则，none=永远谷价，custom=schedule 自定义时段/时区。 */
export function effectivePeriod(ts, billing) {
  return periodOf(normalizeBilling(billing), ts)
}

function periodOf(cfg, ts) {
  if (cfg.peak === 'none') return 'valley'
  if (cfg.peak === 'custom') return computeSchedulePeriod(ts, cfg.schedule)
  return computePeriod(ts)
}

/**
 * 一条 usage 的花费（元）。
 * options = { provider, billing }，都可省略；省略时就是旧行为：DeepSeek 内置价目 + 北京时间峰谷。
 */
export function costOf(usage, model, ts, options) {
  const opts = options || {}
  const cfg = normalizeBilling(opts.billing)
  const provider = opts.provider
  let rule = null
  for (const item of cfg.custom) {
    if (ruleHits(item, provider, model)) { rule = item; break }
  }
  let price
  let div = 1e6
  if (rule) {
    price = rule
    div = rule.unit === 'thousand' ? 1e3 : 1e6
  } else if (isOfficialProvider(provider) || cfg.fallback === 'deepseek') {
    price = priceFor(model)
  } else {
    return 0
  }
  const peak = periodOf(cfg, ts) === 'peak'
  const cache = Number(usage.cacheReadTokens) || 0
  const input = Number(usage.inputTokens) || 0
  const output = Number(usage.outputTokens) || 0
  return (cache / div) * priceAt(price.hit, peak)
    + (input / div) * priceAt(price.miss, peak)
    + (output / div) * priceAt(price.out, peak)
}
