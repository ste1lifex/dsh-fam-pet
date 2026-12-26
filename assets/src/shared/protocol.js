// dsh-fam-pet —— 前后端共享协议
//
// 宿主（lib/）与浏览器（assets/src/）都 import 这个文件：
//   · URL 前缀与 /state、/config 路径
//   · 协议版本（/state、/config 响应里带 schemaVersion/version）
//   · 设置默认值与归一化规则（宿主落盘、浏览器 localStorage 共用同一套 clamp）
//   · 醉度分级（前端按「激活会话的上下文占用 %」取档，宿主那套 token 折算只留作诊断）
//
// 该文件必须保持「纯数据 + 纯函数」：宿主直接 import，浏览器侧由 esbuild 打进 lib/client.js。

export const SCHEMA_VERSION = 1

export const URL_PREFIX = '/dsh-fam'
export const STATE_PATH = URL_PREFIX + '/state'
export const CONFIG_PATH = URL_PREFIX + '/config'
export const PING_PATH = URL_PREFIX + '/ping'

export const SIZE_MIN = 0.5
export const SIZE_MAX = 2.2
export const OPACITY_MIN = 0.25
export const BUBBLE_SCALE_MIN = 50
export const BUBBLE_SCALE_MAX = 200
export const BUBBLE_SCALE_BASE = 100
export const SNAP_STRENGTH_MIN = 0
export const SNAP_STRENGTH_MAX = 200

// ————————————————————— 醉度 —————————————————————
// 气泡与动画里的「醉度」直接等于**当前激活会话的上下文占用 %**（0–100），
// 和待机分档（<30 / 30–60 / >60）用同一套阈值，切会话立刻跟着变。
//
// 下面这套 token → 百分比 的折算保留给宿主：/state 与 .dshfam.json 里的 drunk 字段
// 仍按「今日 token 消耗」算，只作诊断/历史用途，前端显示不再读它。
export const DRUNK_K_DEFAULT = 20000000
export const DRUNK_K_MIN = 200000
export const DRUNK_K_MAX = 100000000

/** 醉度分级（前端按激活会话上下文使用量 % 取档，与待机/思考/Stage A→B→C 动作严格对齐）：
 *  <30%  (0 清醒 / 1 微醺) → 待机 Standby_B01、思考1 Result_A2、事件 Stage A
 *  30–60% (2 上头)         → 待机 Standby_B02、思考2 Result_B2、事件 Stage B
 *  >60%  (3 烂醉 / 4 狂醉) → 待机 Standby_C03、思考2 Result_B2、事件 Stage C
 */
export const DRUNK_STAGES = [
  { id: 'sober', at: 0, label: '清醒', en: 'Sober' },
  { id: 'tipsy', at: 15, label: '微醺', en: 'Tipsy' },
  { id: 'drunk', at: 30, label: '上头', en: 'Drunk' },
  { id: 'wasted', at: 61, label: '烂醉', en: 'Wasted' },
  { id: 'blackout', at: 80, label: '狂醉', en: 'Unhinged' },
]

/** 宿主侧：当日 token 消耗 → 醉度百分比（0–100，纯函数，永不 NaN）。
 *  仅为 /state.drunk 与落盘诊断保留，前端气泡与动画用的是上下文占用 %。 */
export function drunkPercent(tokens, k) {
  const t = Number(tokens)
  const kk = Number(k)
  if (!Number.isFinite(t) || t <= 0) return 0
  const scale = Number.isFinite(kk) && kk > 0 ? kk : DRUNK_K_DEFAULT
  const p = 100 * (1 - Math.exp(-t / scale))
  return Math.min(100, Math.max(0, Math.round(p * 10) / 10))
}

/** 百分比 → 阶段对象（返回 DRUNK_STAGES 里的一项）。 */
export function drunkStage(percent) {
  const p = Number(percent) || 0
  let stage = DRUNK_STAGES[0]
  for (const item of DRUNK_STAGES) {
    if (p >= item.at) stage = item
  }
  return stage
}

/** 阶段序号 0–4，前端用它挑摇摆强度。 */
export function drunkLevel(percent) {
  const p = Number(percent) || 0
  if (p >= DRUNK_STAGES[4].at) return 4
  if (p >= DRUNK_STAGES[3].at) return 3
  if (p >= DRUNK_STAGES[2].at) return 2
  if (p >= DRUNK_STAGES[1].at) return 1
  return 0
}

// ————————————————————— 峰谷（DeepSeek 计价时段）—————————————————————
// 峰价：工作日 09:00–12:00、14:00–18:00（北京时间）。
// 谷价：其余时间、周末与法定节假日全天。桌宠把峰价喊成「打烊前」，谷价喊成「happy hour」。
export const PERIOD_LABELS = {
  peak: { zh: '峰价', en: 'Peak' },
  valley: { zh: '谷价', en: 'Valley' },
}

// ————————————————————— 设置页低频项 —————————————————————
export const LOW_THRESHOLD_DEFAULT = 10
export const IDLE_CHATTER_MINUTES_DEFAULT = 12
export const IDLE_CHATTER_CHANCE_DEFAULT = 0.5

export const DIALOGUE_KEYS = [
  'idle', 'think', 'happy', 'sad', 'drunk',
  'lowBalance', 'credited', 'peakTime', 'valleyTime',
  'turnEnd', 'turnInterrupted', 'error', 'compaction', 'toolSuccess', 'toolFail',
  'interact', 'interactSober', 'interactTipsy', 'interactDrunk', 'interactWasted',
  'blackout',
]

export function normalizeDialogues(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object') return out
  for (const key of DIALOGUE_KEYS) {
    const list = raw[key]
    if (!Array.isArray(list)) continue
    const rows = list
      .map((item) => String(item == null ? '' : item).trim())
      .filter(Boolean)
      .slice(0, 40)
      .map((item) => item.slice(0, 200))
    if (rows.length) out[key] = rows
  }
  return out
}

// ————————————————————— 计费（自定义供应商） —————————————————————

/** 单个价格：>=0 的数，或 [谷价, 峰价] 两元数组；非法返回 null。 */
function normalizePriceValue(v) {
  const num = (x) => {
    const n = Number(x)
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 1e6) : null
  }
  if (Array.isArray(v)) {
    const a = num(v[0])
    const b = v.length > 1 ? num(v[1]) : a
    return a === null || b === null ? null : [a, b]
  }
  return num(v)
}

export const DEFAULT_SCHEDULE = Object.freeze({
  tz: 'Asia/Shanghai',
  windows: [['09:00', '12:00'], ['14:00', '18:00']],
  weekendsValley: true,
  cnHolidays: true,
})

function normHHMM(v) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v == null ? '' : v).trim())
  if (!m) return null
  const h = Number(m[1]); const mi = Number(m[2])
  if (h > 24 || mi > 59 || (h === 24 && mi > 0)) return null
  return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0')
}

/** 自定义峰谷时段：tz（IANA 名或 UTC±HH:MM）、windows（[['09:00','12:00'], …]）、周末/中国法定节假日是否全天谷价。 */
export function normalizeSchedule(raw) {
  const out = {
    tz: DEFAULT_SCHEDULE.tz,
    windows: DEFAULT_SCHEDULE.windows.map(function (w) { return w.slice() }),
    weekendsValley: true,
    cnHolidays: true,
  }
  if (!raw || typeof raw !== 'object') return out
  if (typeof raw.tz === 'string' && raw.tz.trim()) out.tz = raw.tz.trim().slice(0, 64)
  if (Array.isArray(raw.windows)) {
    const list = []
    for (const w of raw.windows) {
      if (!Array.isArray(w) || w.length < 2) continue
      const a = normHHMM(w[0]); const b = normHHMM(w[1])
      if (!a || !b || a === b) continue
      list.push([a, b])
      if (list.length >= 8) break
    }
    if (list.length) out.windows = list
  }
  if (typeof raw.weekendsValley === 'boolean') out.weekendsValley = raw.weekendsValley
  if (typeof raw.cnHolidays === 'boolean') out.cnHolidays = raw.cnHolidays
  return out
}

export const BALANCE_DEFAULTS = Object.freeze({
  enabled: false,
  url: '',
  method: 'GET',
  auth: 'bearer',
  credential: '',
  headerName: 'x-api-key',
  jsonPath: '',
  subtractPath: '',
  currency: 'CNY',
  intervalSec: 300,
})

/** 自定义余额查询设置（默认关闭；开启后不用 DeepSeek 账号余额）。 */
export function normalizeBalance(raw) {
  const out = { ...BALANCE_DEFAULTS }
  if (!raw || typeof raw !== 'object') return out
  if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled
  if (typeof raw.url === 'string') out.url = raw.url.trim().slice(0, 500)
  if (raw.method === 'POST' || raw.method === 'GET') out.method = raw.method
  if (raw.auth === 'none' || raw.auth === 'bearer' || raw.auth === 'header') out.auth = raw.auth
  if (typeof raw.credential === 'string') out.credential = raw.credential.trim().slice(0, 120)
  if (typeof raw.headerName === 'string' && raw.headerName.trim()) out.headerName = raw.headerName.trim().slice(0, 60)
  if (typeof raw.jsonPath === 'string') out.jsonPath = raw.jsonPath.trim().slice(0, 200)
  if (typeof raw.subtractPath === 'string') out.subtractPath = raw.subtractPath.trim().slice(0, 200)
  if (raw.currency === 'USD') out.currency = 'USD'
  if (raw.currency === 'CNY') out.currency = 'CNY'
  const sec = Number(raw.intervalSec)
  if (Number.isFinite(sec)) out.intervalSec = Math.min(3600, Math.max(60, Math.round(sec)))
  return out
}

export const BILLING_DEFAULTS = Object.freeze({ peak: 'deepseek', fallback: 'zero', custom: [] })

/**
 * 计费设置归一化。结构固定为 { peak, fallback, custom: [...] }，非法条目丢弃。
 * custom 规则：{ provider, model, hit, miss, out, unit }
 *   provider / model：不区分大小写的子串匹配；空串或 '*' = 任意
 *   hit / miss / out：元；数字 = 全天同价，[谷, 峰] 数组 = 跟峰谷规则走；hit 留空 = 按 miss 同价
 *   unit：'million'（元/百万 token，默认）| 'thousand'（元/千 token）
 * peak：'deepseek'（北京时间峰谷，默认）| 'none'（不分峰谷，一律按谷价）| 'custom'（用 schedule 自定义时段）
 * fallback：非 DeepSeek 官方 provider 且没命中规则时 —— 'zero'（不计费，默认）| 'deepseek'（回退内置价目）
 */
export function normalizeBilling(raw) {
  const out = { peak: BILLING_DEFAULTS.peak, fallback: BILLING_DEFAULTS.fallback, custom: [], schedule: normalizeSchedule(null), balance: normalizeBalance(null) }
  if (!raw || typeof raw !== 'object') return out
  if (raw.peak === 'deepseek' || raw.peak === 'none' || raw.peak === 'custom') out.peak = raw.peak
  out.schedule = normalizeSchedule(raw.schedule)
  out.balance = normalizeBalance(raw.balance)
  if (raw.fallback === 'zero' || raw.fallback === 'deepseek') out.fallback = raw.fallback
  const list = Array.isArray(raw.custom) ? raw.custom : []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const miss = normalizePriceValue(item.miss)
    const outPrice = normalizePriceValue(item.out)
    // 不少第三方不区分缓存命中：hit 留空就按 miss 同价
    const hitInput = item.hit === undefined || item.hit === null || item.hit === ''
    const hit = hitInput ? miss : normalizePriceValue(item.hit)
    if (hit === null || miss === null || outPrice === null) continue
    out.custom.push({
      provider: String(item.provider == null ? '' : item.provider).trim().slice(0, 80),
      model: String(item.model == null ? '' : item.model).trim().slice(0, 120),
      hit: hit,
      miss: miss,
      out: outPrice,
      unit: item.unit === 'thousand' ? 'thousand' : 'million',
    })
    if (out.custom.length >= 50) break
  }
  return out
}

export const SETTINGS_DEFAULTS = Object.freeze({
  // —— 落盘在宿主（$DSH_HOME/.dshfam.json）——
  lowThreshold: LOW_THRESHOLD_DEFAULT,
  drunkK: DRUNK_K_DEFAULT,
  idleChatterMinutes: IDLE_CHATTER_MINUTES_DEFAULT,
  idleChatterChance: IDLE_CHATTER_CHANCE_DEFAULT,
  dialogues: {},
  billing: BILLING_DEFAULTS,
  // —— 只在本机 localStorage（这两项宿主也存一份，方便设置页展示）——
  mirror: 'auto',
  size: 1,
  bubble: true,
  bubbleTitle: true,
  bubbleUsage: true,
  bubbleDwell: 0,
  bubblePersist: false,
  topmost: true,
  scoot: true,
  bubbleScale: BUBBLE_SCALE_BASE,
  snapStrength: SNAP_STRENGTH_MAX,
  opacity: 1,
  sound: true,
  volume: 0.6,
})

/** 把外部传进来的设置补丁归一化到合法范围；非法字段保持 base 的值。不修改入参。 */
export function normalizeSettings(raw, base) {
  const out = { ...(base || SETTINGS_DEFAULTS) }
  if (!raw || typeof raw !== 'object') return out
  if (raw.mirror === 'auto' || raw.mirror === 'always' || raw.mirror === 'never') out.mirror = raw.mirror
  const size = Number(raw.size)
  if (Number.isFinite(size)) out.size = Math.min(SIZE_MAX, Math.max(SIZE_MIN, size))
  if (typeof raw.bubble === 'boolean') out.bubble = raw.bubble
  for (const key of ['bubbleTitle', 'bubbleUsage', 'bubblePersist', 'topmost', 'scoot']) {
    if (typeof raw[key] === 'boolean') out[key] = raw[key]
  }
  const bubbleDwell = Number(raw.bubbleDwell)
  if (Number.isFinite(bubbleDwell)) out.bubbleDwell = Math.min(60, Math.max(0, bubbleDwell))
  const bubbleScale = Number(raw.bubbleScale)
  if (Number.isFinite(bubbleScale)) {
    out.bubbleScale = Math.min(BUBBLE_SCALE_MAX, Math.max(BUBBLE_SCALE_MIN, bubbleScale))
  }
  const snapStrength = Number(raw.snapStrength)
  if (Number.isFinite(snapStrength)) {
    out.snapStrength = Math.min(SNAP_STRENGTH_MAX, Math.max(SNAP_STRENGTH_MIN, snapStrength))
  }
  const opacity = Number(raw.opacity)
  if (Number.isFinite(opacity)) out.opacity = Math.min(1, Math.max(OPACITY_MIN, opacity))
  if (typeof raw.sound === 'boolean') out.sound = raw.sound
  const volume = Number(raw.volume)
  if (Number.isFinite(volume)) out.volume = Math.min(1, Math.max(0, volume))
  const lowThreshold = Number(raw.lowThreshold)
  if (Number.isFinite(lowThreshold)) out.lowThreshold = Math.min(1000000, Math.max(0, lowThreshold))
  const drunkK = Number(raw.drunkK)
  if (Number.isFinite(drunkK)) out.drunkK = Math.min(DRUNK_K_MAX, Math.max(DRUNK_K_MIN, drunkK))
  const idleChatterMinutes = Number(raw.idleChatterMinutes)
  if (Number.isFinite(idleChatterMinutes)) out.idleChatterMinutes = Math.min(1440, Math.max(0, idleChatterMinutes))
  const idleChatterChance = Number(raw.idleChatterChance)
  if (Number.isFinite(idleChatterChance)) out.idleChatterChance = Math.min(1, Math.max(0, idleChatterChance))
  if (raw.dialogues && typeof raw.dialogues === 'object') {
    out.dialogues = { ...normalizeDialogues(out.dialogues), ...normalizeDialogues(raw.dialogues) }
    for (const key of DIALOGUE_KEYS) {
      if (Array.isArray(raw.dialogues[key]) && !raw.dialogues[key].length) delete out.dialogues[key]
    }
  }
  out.billing = raw.billing !== undefined ? normalizeBilling(raw.billing) : normalizeBilling(out.billing)
  return out
}

/** 金额格式化：小额给 3 位小数（一元以下的零钱要看得见），常规 2 位，大额 1 位。 */
export function formatMoney(value, currency) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  const unit = currency === 'USD' ? '$' : '¥'
  if (abs >= 100) return sign + unit + abs.toFixed(1)
  if (abs >= 0.1) return sign + unit + abs.toFixed(2)
  return sign + unit + abs.toFixed(3)
}
