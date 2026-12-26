// 纯函数测试：峰谷时段、计费、协议（醉度/设置归一化）、金额格式
// 跑法：node --test "tests/*.test.mjs"

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  computePeriod, nextPeriodChangeAt, bjDayKey, holidaysOutdated, HOLIDAY_VALLEY,
  computeSchedulePeriod, zonedParts,
} from '../lib/period.js'
import { costOf, priceFor, tokenCount, PRICES, DEFAULT_PRICE, effectivePeriod } from '../lib/billing.js'
import { cacheControlFor } from '../lib/routes.js'
import {
  drunkPercent, drunkStage, drunkLevel, DRUNK_STAGES,
  normalizeSettings, normalizeDialogues, normalizeBilling, normalizeSchedule, DEFAULT_SCHEDULE, formatMoney, SETTINGS_DEFAULTS,
  DRUNK_K_DEFAULT, SIZE_MIN, SIZE_MAX, BUBBLE_SCALE_MIN, BUBBLE_SCALE_MAX,
} from '../assets/src/shared/protocol.js'

// 北京时间 2026-12-10 是周四（工作日）
const BJ = (h, m = 0, day = 10) => Date.parse(`2026-12-${String(day).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+08:00`)

test('峰谷：工作日峰价窗口内是 peak', () => {
  assert.equal(computePeriod(BJ(9)), 'peak')
  assert.equal(computePeriod(BJ(11, 30)), 'peak')
  assert.equal(computePeriod(BJ(14)), 'peak')
  assert.equal(computePeriod(BJ(17, 59)), 'peak')
})

test('峰谷：午休/夜间/边界外是 valley', () => {
  assert.equal(computePeriod(BJ(8, 59)), 'valley')
  assert.equal(computePeriod(BJ(12)), 'valley')
  assert.equal(computePeriod(BJ(13, 59)), 'valley')
  assert.equal(computePeriod(BJ(18)), 'valley')
  assert.equal(computePeriod(BJ(2)), 'valley')
})

test('峰谷：周末全天 valley', () => {
  // 2026-12-12 周六、12-13 周日
  assert.equal(computePeriod(Date.parse('2026-12-12T10:00:00+08:00')), 'valley')
  assert.equal(computePeriod(Date.parse('2026-12-13T15:00:00+08:00')), 'valley')
})

test('峰谷：法定节假日全天 valley', () => {
  assert.ok(Object.keys(HOLIDAY_VALLEY).length > 10)
  // 2026-10-02 国庆，是周五
  assert.equal(computePeriod(Date.parse('2026-10-02T10:00:00+08:00')), 'valley')
})

test('峰谷：下一个切换点在未来且确实换了档', () => {
  const now = BJ(10)
  const next = nextPeriodChangeAt(now)
  assert.ok(next > now)
  assert.notEqual(computePeriod(next), computePeriod(now))
})

test('时段：节假日表覆盖 2026/2027，再往后会提示过期', () => {
  assert.equal(holidaysOutdated(BJ(12)), false)
  assert.equal(holidaysOutdated(Date.parse('2031-06-01T12:00:00+08:00')), true)
})

test('按天归零用的是北京时间的日期', () => {
  // 北京 2026-12-11 00:30 == UTC 2026-12-10 16:30
  assert.equal(bjDayKey(Date.parse('2026-12-10T16:30:00Z')), '2026-12-11')
  assert.equal(bjDayKey(Date.parse('2026-12-10T15:59:00Z')), '2026-12-10')
})

test('计费：峰价是谷价的两倍（价目表就是这么定的）', () => {
  const usage = { inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 }
  const peak = costOf(usage, 'deepseek-v4-flash', BJ(10))
  const valley = costOf(usage, 'deepseek-v4-flash', BJ(22))
  assert.ok(Math.abs(peak - valley * 2) < 1e-9)
  assert.equal(tokenCount(usage), 1_000_000)
})

test('计费：未知模型退到默认价目，且按最长前缀匹配', () => {
  assert.equal(priceFor('some-random-model'), DEFAULT_PRICE)
  assert.equal(priceFor('deepseek-v4-pro'), PRICES['deepseek-v4-pro'])
  // 'deepseek-v4-flash-vision-exp' 比 'deepseek-flash' 长，要优先命中
  assert.equal(priceFor('deepseek-v4-flash-vision-exp'), PRICES['deepseek-v4-flash-vision-exp'])
})

test('计费：cache 命中按 hit 价，output 按 out 价', () => {
  const p = PRICES['deepseek-v4-flash']
  const cost = costOf({ cacheReadTokens: 1e6, inputTokens: 0, outputTokens: 0 }, 'deepseek-v4-flash', BJ(22))
  assert.ok(Math.abs(cost - p.hit[0]) < 1e-9)
  const out = costOf({ inputTokens: 0, cacheReadTokens: 0, outputTokens: 1e6 }, 'deepseek-v4-flash', BJ(22))
  assert.ok(Math.abs(out - p.out[0]) < 1e-9)
})

test('醉度：单调递增、0 起步、封顶 100、K 处约 63%', () => {
  assert.equal(drunkPercent(0), 0)
  assert.equal(drunkPercent(-5), 0)
  assert.equal(drunkPercent(NaN), 0)
  let prev = -1
  for (const t of [1e5, 1e6, 4e6, 8e6, 2e7, 1e9]) {
    const p = drunkPercent(t, DRUNK_K_DEFAULT)
    assert.ok(p > prev, '应当单调递增')
    prev = p
  }
  assert.ok(drunkPercent(1e12, DRUNK_K_DEFAULT) <= 100)
  // 1-e^-1 = 63.2%，与默认 K 具体取值无关
  const atK = drunkPercent(DRUNK_K_DEFAULT, DRUNK_K_DEFAULT)
  assert.ok(atK > 60 && atK < 66, 'K 处应在 63% 附近，实际 ' + atK)
})

test('醉度：阶段边界与等级', () => {
  assert.equal(drunkStage(0).id, 'sober')
  assert.equal(drunkStage(DRUNK_STAGES[1].at).id, 'tipsy')
  assert.equal(drunkStage(95).id, 'blackout')
  assert.equal(drunkLevel(0), 0)
  assert.equal(drunkLevel(DRUNK_STAGES[2].at), 2)
  assert.equal(drunkLevel(100), 4)
})

test('设置归一化：越界值被夹回合法区间', () => {
  const s = normalizeSettings({
    size: 99, bubbleScale: 9999, snapStrength: -50, opacity: 0, volume: 5,
    lowThreshold: -1, drunkK: 1, idleChatterMinutes: 99999, idleChatterChance: 3,
    mirror: 'sideways', bubble: 'yes', sound: 1,
  }, SETTINGS_DEFAULTS)
  assert.equal(s.size, SIZE_MAX)
  assert.equal(s.bubbleScale, BUBBLE_SCALE_MAX)
  assert.equal(s.snapStrength, 0)
  assert.equal(s.opacity, 0.25)
  assert.equal(s.volume, 1)
  assert.equal(s.lowThreshold, 0)
  assert.equal(s.drunkK, 200000)
  assert.equal(s.idleChatterMinutes, 1440)
  assert.equal(s.idleChatterChance, 1)
  assert.equal(s.mirror, SETTINGS_DEFAULTS.mirror)
  assert.equal(s.bubble, SETTINGS_DEFAULTS.bubble)
  assert.equal(s.sound, SETTINGS_DEFAULTS.sound)
})

test('设置归一化：空补丁等于默认值，且不改入参', () => {
  const raw = { size: 1.5 }
  const s = normalizeSettings(raw, SETTINGS_DEFAULTS)
  assert.equal(s.size, 1.5)
  assert.deepEqual(raw, { size: 1.5 })
  assert.equal(normalizeSettings(null).size, SETTINGS_DEFAULTS.size)
})

test('设置归一化：镜像只认三个值', () => {
  for (const v of ['auto', 'always', 'never']) {
    assert.equal(normalizeSettings({ mirror: v }).mirror, v)
  }
  assert.equal(normalizeSettings({ mirror: 'nope' }).mirror, SETTINGS_DEFAULTS.mirror)
})

test('台词归一化：去空行、去首尾空格、截断超长、单池上限 40', () => {
  const many = Array.from({ length: 60 }, (_, i) => 'line ' + i)
  const out = normalizeDialogues({ idle: ['  你好  ', '', '   ', 'x'.repeat(500)], idle2: many, bogus: ['a'] })
  assert.deepEqual(out.idle.slice(0, 2), ['你好', 'x'.repeat(200)])
  assert.equal(out.idle.length, 2)
  assert.equal(out.idle2, undefined, '未知池名应被丢弃')
  assert.equal(out.bogus, undefined)
})

test('台词归一化：上限 40 句', () => {
  const many = Array.from({ length: 60 }, (_, i) => 'line ' + i)
  const out = normalizeDialogues({ idle: many })
  assert.equal(out.idle.length, 40)
})

test('金额格式：小额 3 位、常规 2 位、大额 1 位、美元用 $', () => {
  assert.equal(formatMoney(0.0123, 'CNY'), '¥0.012')
  assert.equal(formatMoney(0.5846, 'CNY'), '¥0.58')
  assert.equal(formatMoney(12.345, 'CNY'), '¥12.35')
  assert.equal(formatMoney(1234.5, 'CNY'), '¥1234.5')
  assert.equal(formatMoney(1.5, 'USD'), '$1.50')
  assert.equal(formatMoney(NaN), '—')
  assert.equal(formatMoney(-0.5), '-¥0.50')
  assert.equal(formatMoney(-0.05), '-¥0.050')
})

test('气泡缩放常量：50–200 之间', () => {
  assert.ok(BUBBLE_SCALE_MIN < BUBBLE_SCALE_MAX)
  assert.equal(normalizeSettings({ bubbleScale: BUBBLE_SCALE_MIN - 1 }).bubbleScale, BUBBLE_SCALE_MIN)
  assert.ok(SIZE_MIN < SIZE_MAX)
})

test('静态资源缓存策略：动画/海报长缓存，台词库保持 no-store', () => {
  const LONG = 'public, max-age=31536000, immutable'
  assert.equal(cacheControlFor('pet/deal.webm'), LONG)
  assert.equal(cacheControlFor('pet/poster.png'), LONG)
  assert.equal(cacheControlFor('pet/NOTICE.md'), LONG)
  assert.equal(cacheControlFor('lines.json'), 'no-store')
})

test('设置：穿屏彩蛋开关（scoot）默认开启，可按布尔值归一化', () => {
  assert.equal(SETTINGS_DEFAULTS.scoot, true)
  assert.equal(normalizeSettings({ scoot: false }).scoot, false)
  assert.equal(normalizeSettings({ scoot: true }).scoot, true)
  assert.equal(normalizeSettings({ scoot: 'yes' }).scoot, SETTINGS_DEFAULTS.scoot)
})

test('设置：气泡驻留时长与常驻开关归一化', () => {
  assert.equal(SETTINGS_DEFAULTS.bubbleDwell, 0)
  assert.equal(SETTINGS_DEFAULTS.bubblePersist, false)
  assert.equal(normalizeSettings({ bubbleDwell: 7 }).bubbleDwell, 7)
  assert.equal(normalizeSettings({ bubbleDwell: -3 }).bubbleDwell, 0)
  assert.equal(normalizeSettings({ bubbleDwell: 999 }).bubbleDwell, 60)
  assert.equal(normalizeSettings({ bubbleDwell: 'x' }).bubbleDwell, 0)
  assert.equal(normalizeSettings({ bubblePersist: true }).bubblePersist, true)
  assert.equal(normalizeSettings({ bubblePersist: 'yes' }).bubblePersist, false)
})

// ————————————— 自定义供应商计费 —————————————

test('自定义价目：按 provider + 模型子串命中，数字=全天同价', () => {
  const billing = {
    peak: 'deepseek', fallback: 'zero',
    custom: [{ provider: 'openai', model: 'gpt-4o', hit: 1, miss: 2, out: 10, unit: 'million' }],
  }
  const u = { inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 1_000_000 }
  assert.equal(costOf(u, 'gpt-4o-2026-01', BJ(10), { provider: 'openai', billing }), 12)
  assert.equal(costOf(u, 'gpt-4o', BJ(22), { provider: 'openai', billing }), 12)
  // 别的 provider 不命中 → fallback zero
  assert.equal(costOf(u, 'gpt-4o', BJ(10), { provider: 'anthropic', billing }), 0)
})

test('自定义价目：unit=thousand 与 [谷, 峰] 两元数组', () => {
  const billing = {
    peak: 'deepseek', fallback: 'zero', custom: [
      { provider: '', model: 'claude', hit: [0.1, 0.2], miss: [1, 2], out: [5, 10], unit: 'thousand' },
    ],
  }
  const u = { inputTokens: 2000, cacheReadTokens: 0, outputTokens: 1000 }
  assert.equal(costOf(u, 'claude-sonnet-4', BJ(10), { provider: 'any', billing }), 14)
  assert.equal(costOf(u, 'claude-sonnet-4', BJ(22), { provider: 'any', billing }), 7)
})

test('peak:none 一律按谷价；非官方 provider 未命中默认 0 元', () => {
  const u = { inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 }
  const valley = costOf(u, 'deepseek-v4-flash', BJ(22))
  const flat = normalizeBilling({ peak: 'none' })
  assert.equal(costOf(u, 'deepseek-v4-flash', BJ(10), { provider: 'deepseek-official', billing: flat }), valley)
  assert.ok(costOf(u, 'deepseek-v4-flash', BJ(10), { provider: 'deepseek-official' }) > valley)
  // 未配自定义规则的非官方 provider：默认不按 DeepSeek 价计费
  assert.equal(costOf(u, 'some-unknown-model', BJ(10), { provider: 'openai' }), 0)
  // fallback 调回 deepseek 时沿用内置价目（旧行为）
  assert.ok(costOf(u, 'some-unknown-model', BJ(10), { provider: 'openai', billing: { fallback: 'deepseek' } }) > 0)
  // 没传 provider / 官方 provider 仍是内置价目
  assert.ok(costOf(u, 'deepseek-v4-flash', BJ(10)) > 0)
})

test('normalizeBilling：非法规则被丢弃、字段被规范', () => {
  const b = normalizeBilling({
    peak: 'weird', fallback: 'x', custom: [
      { provider: ' openai ', model: 'gpt-4o', hit: 1, miss: 2, out: 3 },
      { provider: 'bad', hit: -1, miss: 2, out: 3 },
      null, 'x', { hit: [1], miss: [1, 2], out: 3, unit: 'thousand' },
    ],
  })
  assert.equal(b.peak, 'deepseek')
  assert.equal(b.fallback, 'zero')
  assert.equal(b.custom.length, 2)
  assert.equal(b.custom[0].provider, 'openai')
  assert.equal(b.custom[0].unit, 'million')
  assert.deepEqual(b.custom[1].hit, [1, 1])
  assert.equal(b.custom[1].unit, 'thousand')
})

test('设置归一化：billing 会跟着设置走', () => {
  const out = normalizeSettings({
    billing: { peak: 'none', custom: [{ provider: 'x', model: 'm', hit: 1, miss: 2, out: 3 }] },
  }, SETTINGS_DEFAULTS)
  assert.equal(out.billing.peak, 'none')
  assert.equal(out.billing.custom.length, 1)
  const plain = normalizeSettings({}, SETTINGS_DEFAULTS)
  assert.equal(plain.billing.peak, 'deepseek')
  assert.equal(plain.billing.fallback, 'zero')
})

test('normalizeBilling：命中价留空按未缓存输入价算（第三方无缓存折扣）', () => {
  const b = normalizeBilling({ custom: [{ provider: 'x', model: 'm', miss: 2, out: 5 }] })
  assert.equal(b.custom.length, 1)
  assert.equal(b.custom[0].hit, 2)
  // 显式写 0 是合法的「免费命中」，不能被当成留空
  const z = normalizeBilling({ custom: [{ provider: 'x', model: 'm', hit: 0, miss: 2, out: 5 }] })
  assert.equal(z.custom[0].hit, 0)
  // 负价仍然是非法的
  assert.equal(normalizeBilling({ custom: [{ provider: 'x', model: 'm', hit: -1, miss: 2, out: 5 }] }).custom.length, 0)
})

// ————————————— 自定义峰谷时段（时区） —————————————

test('zonedParts：IANA 时区与 UTC 偏移都能算（北京时间 +8）', () => {
  const ts = Date.parse('2026-12-10T01:00:00Z')   // 北京 09:00 周四
  const bj = zonedParts(ts, 'Asia/Shanghai')
  assert.equal(bj.minutes, 9 * 60)
  assert.equal(bj.dow, 4)
  assert.equal(bj.date, '2026-12-10')
  assert.equal(zonedParts(ts, 'UTC+8').minutes, 9 * 60)
  assert.equal(zonedParts(ts, 'UTC').minutes, 60)
  assert.equal(zonedParts(ts, '-05:00').minutes, 20 * 60)   // 前一天 20:00
  assert.equal(zonedParts(ts, 'America/New_York').minutes, 20 * 60)
})

test('computeSchedulePeriod：默认 DeepSeek 时段（北京）', () => {
  const s = DEFAULT_SCHEDULE
  const at = (h, day = 10) => Date.parse(`2026-12-${day}T${String(h).padStart(2, '0')}:00:00+08:00`)
  assert.equal(computeSchedulePeriod(at(10), s), 'peak')
  assert.equal(computeSchedulePeriod(at(13), s), 'valley')
  assert.equal(computeSchedulePeriod(at(15), s), 'peak')
  assert.equal(computeSchedulePeriod(at(18), s), 'valley')
  assert.equal(computeSchedulePeriod(at(10, 12), s), 'valley', '周六全天谷价')
  // 10-01 国庆节（周四）10:00 → 节假日谷价
  assert.equal(computeSchedulePeriod(Date.parse('2026-10-01T10:00:00+08:00'), s), 'valley')
})

test('computeSchedulePeriod：可改时段 / 周末 / 节假日 / 时区', () => {
  const base = { tz: 'Asia/Shanghai', windows: [['20:00', '22:00']], weekendsValley: true, cnHolidays: true }
  const at = (h) => Date.parse(`2026-12-10T${String(h).padStart(2, '0')}:00:00+08:00`)
  assert.equal(computeSchedulePeriod(at(21), base), 'peak')
  assert.equal(computeSchedulePeriod(at(10), base), 'valley')
  assert.equal(computeSchedulePeriod(at(21), { ...base, weekendsValley: false }), 'peak')
  assert.equal(computeSchedulePeriod(at(10), { ...base, weekendsValley: false }), 'valley', '周六 10:00 不在自定义窗口')
  // 周日 21:00 在窗口里，但周末谷价开启 → valley
  assert.equal(computeSchedulePeriod(Date.parse('2026-12-13T21:00:00+08:00'), base), 'valley')
  // 时区换成 UTC：北京 21:00 = UTC 13:00 → 不在 20-22 窗口
  assert.equal(computeSchedulePeriod(at(21), { ...base, tz: 'UTC' }), 'valley')
  assert.equal(computeSchedulePeriod(Date.parse('2026-12-10T21:00:00Z'), { ...base, tz: 'UTC' }), 'peak')
  // 节假日关掉：国庆 10:00 → 按窗口算（这里窗口设为 9-12）
  const hol = { tz: 'Asia/Shanghai', windows: [['09:00', '12:00']], weekendsValley: true, cnHolidays: false }
  assert.equal(computeSchedulePeriod(Date.parse('2026-10-01T10:00:00+08:00'), hol), 'peak')
  assert.equal(computeSchedulePeriod(Date.parse('2026-10-01T10:00:00+08:00'), { ...hol, cnHolidays: true }), 'valley')
})

test('effectivePeriod / costOf：custom 时段 + 时区能走到价目上', () => {
  const billing = normalizeBilling({
    peak: 'custom',
    schedule: { tz: 'UTC', windows: [['20:00', '22:00']], weekendsValley: true, cnHolidays: true },
    custom: [{ provider: 'x', model: 'm', hit: 1, miss: [1, 2], out: [2, 4] }],
  })
  const u = { inputTokens: 1_000_000, cacheReadTokens: 0, outputTokens: 0 }
  const tsPeak = Date.parse('2026-12-10T21:00:00Z')   // UTC 21:00，在窗口 → peak → miss 2
  const tsValley = Date.parse('2026-12-10T10:00:00Z')
  assert.equal(effectivePeriod(tsPeak, billing), 'peak')
  assert.equal(effectivePeriod(tsValley, billing), 'valley')
  assert.equal(costOf(u, 'm', tsPeak, { provider: 'x', billing }), 2)
  assert.equal(costOf(u, 'm', tsValley, { provider: 'x', billing }), 1)
})

test('normalizeSchedule：非法窗口丢弃、缺省回落到默认（9-12 / 14-18）', () => {
  const s = normalizeSchedule({ tz: ' UTC+9 ', windows: [['9:00', '12:00'], ['bad'], ['14:00', '14:00'], ['18:00', '20:00']], weekendsValley: false })
  assert.equal(s.tz, 'UTC+9')
  assert.deepEqual(s.windows, [['09:00', '12:00'], ['18:00', '20:00']])
  assert.equal(s.weekendsValley, false)
  const d = normalizeSchedule(null)
  assert.equal(d.tz, 'Asia/Shanghai')
  assert.deepEqual(d.windows, [['09:00', '12:00'], ['14:00', '18:00']])
  assert.equal(d.cnHolidays, true)
  assert.equal(normalizeBilling({ peak: 'custom' }).peak, 'custom')
  assert.equal(normalizeBilling({}).peak, 'deepseek')
})
