// dsh-fam-pet —— DSH 设置页里的「梵·醺儿桌宠」分区
//
// 只放低频项：余额阈值、闲时搭话节奏、台词库。
// 显示类设置（大小/透明度/气泡/吸附/镜像/音效）在桌宠右键面板里。
//
// 所有修改都写到宿主：PUT /dsh-fam/config → $DSH_HOME/.dshfam.json。
// 台词库改完立刻对下一次气泡生效，不需要刷新页面。

import { DIALOGUE_KEYS, normalizeDialogues, normalizeBilling } from '../shared/protocol.js'
import { CONFIG_URL } from '../core/env.js'
import { RELEASE_PAGE } from '../shared/updates.js'
import { BUILTIN, POOL_LABELS, mergeLines } from '../pet/lines.js'
import { MAX_BYTES, parsePools, planImport, readPools } from '../shared/dialogues.js'

const S = {
  wrap: { display: 'flex', flexDirection: 'column', gap: '14px', padding: '4px 2px 8px' },
  card: {
    border: '1px solid color-mix(in srgb, currentColor 18%, transparent)',
    borderRadius: '10px',
    padding: '12px 14px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  row: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
  label: { flex: '0 0 132px', fontSize: '12px', opacity: 0.78 },
  input: {
    width: '108px', padding: '4px 7px', fontSize: '12px', borderRadius: '6px',
    border: '1px solid color-mix(in srgb, currentColor 26%, transparent)',
    background: 'color-mix(in srgb, currentColor 5%, transparent)',
    color: 'inherit',
  },
  hint: { fontSize: '11.5px', lineHeight: 1.5, opacity: 0.62, flex: '1 1 100%', marginTop: '-4px' },
  select: {
    padding: '4px 7px', fontSize: '12px', borderRadius: '6px',
    border: '1px solid color-mix(in srgb, currentColor 26%, transparent)',
    background: 'color-mix(in srgb, currentColor 5%, transparent)',
    color: 'inherit',
  },
  textarea: {
    width: '100%', minHeight: '132px', resize: 'vertical', boxSizing: 'border-box',
    padding: '8px 10px', fontSize: '12px', lineHeight: 1.7, borderRadius: '8px',
    border: '1px solid color-mix(in srgb, currentColor 26%, transparent)',
    background: 'color-mix(in srgb, currentColor 5%, transparent)',
    color: 'inherit', fontFamily: 'inherit',
  },
  btn: {
    padding: '5px 14px', fontSize: '12px', borderRadius: '7px', cursor: 'pointer',
    border: '1px solid color-mix(in srgb, currentColor 30%, transparent)',
    background: 'color-mix(in srgb, currentColor 8%, transparent)',
    color: 'inherit',
  },
  btnPrimary: {
    padding: '5px 14px', fontSize: '12px', borderRadius: '7px', cursor: 'pointer',
    border: '1px solid #f0a2c0', background: '#8d2b52', color: '#fff3f8',
  },
  rule: {
    border: '1px solid color-mix(in srgb, currentColor 14%, transparent)',
    borderRadius: '8px',
    padding: '10px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  inputFlex: {
    flex: '1 1 150px', minWidth: '120px', padding: '4px 7px', fontSize: '12px', borderRadius: '6px',
    border: '1px solid color-mix(in srgb, currentColor 26%, transparent)',
    background: 'color-mix(in srgb, currentColor 5%, transparent)',
    color: 'inherit',
  },
  priceCell: { display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11px', opacity: 0.85 },
  checkRow: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' },
  dash: { flex: '0 0 auto', opacity: 0.7 },
  status: { fontSize: '11.5px', opacity: 0.7 },
  dirty: { fontSize: '11.5px', color: '#ffb457' },
  title: { fontSize: '12px', fontWeight: 700, opacity: 0.9 },
}

const FOCUS_CSS = `
#dshfam-settings input:focus-visible,#dshfam-settings select:focus-visible,
#dshfam-settings textarea:focus-visible,#dshfam-settings button:focus-visible{
  outline:1px solid #f0a2c0;outline-offset:1px}
/* 原生下拉菜单的 option 不会继承 select 的透明背景：深色主题下不设色就是白字白底 */
#dshfam-settings select{color-scheme:dark}
#dshfam-settings select option{background-color:#2a1d33;color:#f0e6f5}
`

function priceToText(v) {
  if (Array.isArray(v)) return '[' + v.join(', ') + ']'
  return v === undefined || v === null ? '' : String(v)
}

/** 价格输入框文本 → 数字 / [谷, 峰] 数组 / undefined（空）。非法值给 NaN，让 normalizeBilling 丢弃它。 */
function parsePriceInput(text) {
  const t = String(text == null ? '' : text).trim()
  if (!t) return undefined
  if (t.charAt(0) === '[') {
    try {
      const arr = JSON.parse(t)
      return Array.isArray(arr) ? arr : NaN
    } catch (e) { return NaN }
  }
  return Number(t)
}

function ruleToDraft(rule) {
  return {
    provider: rule.provider || '',
    model: rule.model || '',
    hit: priceToText(rule.hit),
    miss: priceToText(rule.miss),
    out: priceToText(rule.out),
    unit: rule.unit === 'thousand' ? 'thousand' : 'million',
  }
}

function draftToRule(d) {
  const out = {
    provider: String(d.provider || '').trim(),
    model: String(d.model || '').trim(),
    miss: parsePriceInput(d.miss),
    out: parsePriceInput(d.out),
    unit: d.unit === 'thousand' ? 'thousand' : 'million',
  }
  const hit = parsePriceInput(d.hit)
  if (hit !== undefined) out.hit = hit
  return out
}

const TIMEZONES = [
  ['Asia/Shanghai', '北京 · Asia/Shanghai（UTC+8）'],
  ['Asia/Tokyo', '东京 · Asia/Tokyo（UTC+9）'],
  ['Asia/Singapore', '新加坡 · Asia/Singapore（UTC+8）'],
  ['Asia/Kolkata', '印度 · Asia/Kolkata（UTC+5:30）'],
  ['Europe/London', '伦敦 · Europe/London（UTC+0/+1）'],
  ['Europe/Berlin', '柏林 · Europe/Berlin（UTC+1/+2）'],
  ['Europe/Moscow', '莫斯科 · Europe/Moscow（UTC+3）'],
  ['America/New_York', '纽约 · America/New_York（UTC-5/-4）'],
  ['America/Los_Angeles', '洛杉矶 · America/Los_Angeles（UTC-8/-7）'],
  ['Australia/Sydney', '悉尼 · Australia/Sydney（UTC+10/+11）'],
  ['UTC', 'UTC（UTC+0）'],
]

export function makeSettingsSection(React) {
  const h = React.createElement

  return function SettingsSection() {
    const [config, setConfig] = React.useState(null)
    const [update, setUpdate] = React.useState('')
    async function checkUpdates() {
      setUpdate('正在查询 GitHub…')
      try {
        const res = await fetch(CONFIG_URL, {
          method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Fam-Updates': '1' },
          body: JSON.stringify({ action: 'checkUpdates' }),
        })
        if (!res.ok) throw Error()
        setUpdate((await res.json()).message)
      } catch {
        setUpdate('检查失败，请稍后重试或查看发布页')
      }
    }
    const [draft, setDraft] = React.useState({})
    const [pool, setPool] = React.useState('idle')
    const [text, setText] = React.useState('')
    const [dirty, setDirty] = React.useState(false)
    const [paramStatus, setParamStatus] = React.useState('')
    const [billingRules, setBillingRules] = React.useState([])
    const [billingPeak, setBillingPeak] = React.useState('deepseek')
    const [billingFallback, setBillingFallback] = React.useState('zero')
    const [billingTz, setBillingTz] = React.useState('Asia/Shanghai')
    const [billingWindows, setBillingWindows] = React.useState([['09:00', '12:00'], ['14:00', '18:00']])
    const [billingWeekends, setBillingWeekends] = React.useState(true)
    const [billingHolidays, setBillingHolidays] = React.useState(true)
    const [dshModels, setDshModels] = React.useState([])
    const [balEnabled, setBalEnabled] = React.useState(false)
    const [balUrl, setBalUrl] = React.useState('')
    const [balMethod, setBalMethod] = React.useState('GET')
    const [balAuth, setBalAuth] = React.useState('bearer')
    const [balCredential, setBalCredential] = React.useState('')
    const [balHeaderName, setBalHeaderName] = React.useState('x-api-key')
    const [balJsonPath, setBalJsonPath] = React.useState('data.balance')
    const [balSubtractPath, setBalSubtractPath] = React.useState('')
    const [balCurrency, setBalCurrency] = React.useState('CNY')
    const [balInterval, setBalInterval] = React.useState(300)
    const [balStatus, setBalStatus] = React.useState('')
    const [billingStatus, setBillingStatus] = React.useState('')
    const [linesStatus, setLinesStatus] = React.useState('')
    const [busy, setBusy] = React.useState(false)
    const [defaults, setDefaults] = React.useState(BUILTIN)
    const picker = React.useRef(null)

    React.useEffect(function () {
      let alive = true
      Promise.all([
        fetch(CONFIG_URL, { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(Error())),
        fetch('/dsh-fam/assets/lines.json', { cache: 'no-store' }).then(r => r.json()).catch(() => null),
        fetch(CONFIG_URL.replace(/\/config$/, '/models'), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
      ]).then(function ([json, remote, modelsJson]) {
          if (!alive || !json) return
          if (modelsJson && Array.isArray(modelsJson.models)) setDshModels(modelsJson.models)
          setDefaults(mergeLines(BUILTIN, remote))
          setConfig(json)
          const s = json.settings || {}
          setDraft({
            lowThreshold: s.lowThreshold,
            idleChatterMinutes: s.idleChatterMinutes,
            idleChatterChance: s.idleChatterChance,
          })
          const bill = normalizeBilling(s.billing)
          setBillingPeak(bill.peak)
          setBillingFallback(bill.fallback)
          setBillingRules(bill.custom.map(ruleToDraft))
          setBillingTz(bill.schedule.tz)
          setBillingWindows(bill.schedule.windows.map(function (w) { return w.slice() }))
          setBillingWeekends(bill.schedule.weekendsValley)
          setBillingHolidays(bill.schedule.cnHolidays)
          const bb = bill.balance || {}
          setBalEnabled(!!bb.enabled)
          setBalUrl(bb.url || '')
          setBalMethod(bb.method || 'GET')
          setBalAuth(bb.auth || 'bearer')
          setBalCredential(bb.credential || '')
          setBalHeaderName(bb.headerName || 'x-api-key')
          setBalJsonPath(bb.jsonPath || '')
          setBalSubtractPath(bb.subtractPath || '')
          setBalCurrency(bb.currency || 'CNY')
          setBalInterval(bb.intervalSec || 300)
        })
        .catch(function () { if (alive) setParamStatus('读不到宿主配置（插件可能未启用）') })
      return function () { alive = false }
    }, [])

    React.useEffect(function () {
      const saved = (config && config.settings && config.settings.dialogues) || {}
      // 没被设置页覆盖过的池子，就把内置台词铺进来 —— 空框会让人以为「这里本来就没词」
      const override = saved && Array.isArray(saved[pool]) && saved[pool].length ? saved[pool] : null
      setText((override || defaults[pool] || []).join('\n'))
      setDirty(false)
    }, [pool, config, defaults])

    function save(patch, done) {
      setBusy(true)
      return fetch(CONFIG_URL, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...patch, linesRevision: config?.linesRevision }),
      })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error(r.status === 409 ? '另一页面已更新，请重新打开设置' : 'HTTP ' + r.status)) })
        .then(function (json) {
          setConfig(json)
          if (patch.settings?.dialogues) {
            window.dispatchEvent(new CustomEvent('dshfam-lines-saved', {
              detail: { linesRevision: json.linesRevision, settings: { dialogues: json.settings.dialogues } },
            }))
          }
          if (done) done('已保存 ✓')
        })
        .catch(function (err) {
          if (done) done('保存失败：' + (err && err.message))
        })
        .finally(function () { setBusy(false) })
    }

    function num(key, label, hint, step) {
      return h('div', { style: S.row, key: key },
        h('label', { style: S.label, htmlFor: 'dshfam-' + key }, label),
        h('input', {
          id: 'dshfam-' + key,
          style: S.input,
          type: 'number',
          step: step || 1,
          value: draft[key] === undefined ? '' : draft[key],
          onChange: function (e) {
            const raw = e.target.value
            setDraft(Object.assign({}, draft, { [key]: raw === '' ? '' : Number(raw) }))
          },
        }),
        h('span', { style: S.hint }, hint)
      )
    }

    function commitNumbers() {
      const patch = {}
      for (const key of ['lowThreshold', 'idleChatterMinutes', 'idleChatterChance']) {
        const v = draft[key]
        if (v !== '' && Number.isFinite(Number(v))) patch[key] = Number(v)
      }
      save({ settings: patch }, function (msg) { setParamStatus(msg) })
    }

    function addBillingRule() {
      setBillingRules(billingRules.concat([{ provider: '', model: '', hit: '', miss: '', out: '', unit: 'million' }]))
    }

    function updateBillingRule(index, key, value) {
      setBillingRules(billingRules.map(function (r, i) {
        return i === index ? Object.assign({}, r, { [key]: value }) : r
      }))
    }

    function removeBillingRule(index) {
      setBillingRules(billingRules.filter(function (_, i) { return i !== index }))
    }

    function addRuleFromModelIndex(idx) {
      const m = dshModels[Number(idx)]
      if (!m) return
      const dup = billingRules.some(function (r) {
        return String(r.provider || '').trim() === m.provider && String(r.model || '').trim() === m.id
      })
      if (dup) { setBillingStatus('这条模型已经有价目了'); return }
      setBillingRules(billingRules.concat([{ provider: m.provider, model: m.id, hit: '', miss: '', out: '', unit: 'million' }]))
      setBillingStatus('')
    }

    function addWindow() {
      setBillingWindows(billingWindows.concat([['09:00', '12:00']]))
    }
    function updateWindow(index, side, value) {
      setBillingWindows(billingWindows.map(function (w, i) {
        if (i !== index) return w
        const next = w.slice(); next[side] = value; return next
      }))
    }
    function removeWindow(index) {
      setBillingWindows(billingWindows.filter(function (_, i) { return i !== index }))
    }

    function billingDraft() {
      return normalizeBilling({
        peak: billingPeak, fallback: billingFallback,
        custom: billingRules.map(draftToRule),
        schedule: { tz: billingTz, windows: billingWindows, weekendsValley: billingWeekends, cnHolidays: billingHolidays },
        balance: {
          enabled: balEnabled, url: balUrl, method: balMethod, auth: balAuth, credential: balCredential,
          headerName: balHeaderName, jsonPath: balJsonPath, subtractPath: balSubtractPath,
          currency: balCurrency, intervalSec: Number(balInterval) || 300,
        },
      })
    }

    function commitBalance() {
      const billing = billingDraft()
      if (billing.balance.enabled && !billing.balance.url) {
        setBalStatus('启用时要填查询 URL')
        return
      }
      save({ settings: { billing: billing } }, setBalStatus)
    }

    async function testBalance() {
      setBalStatus('查询中…')
      try {
        const res = await fetch(CONFIG_URL.replace(/\/config$/, '/balance-test'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ balance: billingDraft().balance }),
        })
        const j = await res.json()
        if (j && j.ok) setBalStatus('✓ ' + (j.currency === 'USD' ? '$' : '¥') + j.total)
        else setBalStatus('失败：' + ((j && j.reason) || 'unknown'))
      } catch (err) { setBalStatus('请求失败') }
    }

    function commitBilling() {
      const custom = billingRules.map(draftToRule)
      const billing = billingDraft()
      if (billing.custom.length !== custom.length) {
        setBillingStatus('有价目没填对：每条至少要有「输入（未缓存）」和「输出」两个数字（或 [谷价, 峰价] 两元数组）')
        return
      }
      if (billingPeak === 'custom' && billing.schedule.windows.length !== billingWindows.length) {
        setBillingStatus('高峰时段没填对：每段要是 HH:MM，且开始早于结束')
        return
      }
      save({ settings: { billing: billing } }, function (msg) {
        setBillingStatus(msg)
        setBillingRules(billing.custom.map(ruleToDraft))
        setBillingTz(billing.schedule.tz)
        setBillingWindows(billing.schedule.windows.map(function (w) { return w.slice() }))
        setBillingWeekends(billing.schedule.weekendsValley)
        setBillingHolidays(billing.schedule.cnHolidays)
      })
    }

    /** 切换台词池前先问一句：未保存的修改会丢。 */
    function switchPool(next) {
      if (next === pool) return
      if (dirty) {
        const ok = typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm('「' + (POOL_LABELS[pool] || pool) + '」还有没保存的修改，切换会丢掉。继续吗？')
          : true
        if (!ok) return
      }
      setPool(next)
      setLinesStatus('')
    }

    function applyPool() {
      const list = text.split('\n').map(function (l) { return l.trim() }).filter(Boolean)
      try { readPools({ [pool]: list }) } catch (e) { setLinesStatus(e.message); return }
      const dialogues = {}
      dialogues[pool] = list
      save({ settings: { dialogues: dialogues } }, function (msg) {
        setLinesStatus(msg + '（' + list.length + ' 句）')
      })
    }

    function resetPool() {
      if (!window.confirm('将「' + POOL_LABELS[pool] + '」恢复为默认台词？当前修改会被清除。')) return
      const dialogues = {}
      dialogues[pool] = []
      save({ settings: { dialogues: dialogues } }, function (msg) {
        setLinesStatus(msg)
      })
    }

    const saved = (config && config.settings && config.settings.dialogues) || {}
    const savedCount = Object.keys(normalizeDialogues(saved)).length
    async function transfer(action, file) {
      if (dirty || busy || !config) return
      setBusy(true)
      try {
        const pools = mergeLines(defaults, saved)
        if (action === 'export') {
          const link = document.createElement('a')
          link.href = URL.createObjectURL(new Blob([JSON.stringify(pools, null, 2)], { type: 'application/json' }))
          link.download = 'lines.json'
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 30000)
          return
        }
        let incoming
        if (file) {
          if (file.size > MAX_BYTES) throw Error('文件不能超过 1 MB')
          incoming = parsePools(await file.text())
        } else {
          const send = action === 'sendLines'
          if (send && !window.confirm('更新本机发给桌面版的整本台词副本？不会直接改动桌面版。')) return
          const res = await fetch(CONFIG_URL, {
            method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Fam-Lines': '1' },
            body: JSON.stringify({ action, linesRevision: config.linesRevision, pools: send ? pools : undefined }),
          })
          const data = await res.json()
          if (!res.ok || !data.ok || data.settings) throw Error(data.error || '请更新 DSH 插件')
          if (send) return setLinesStatus('已发送，在桌面版台词库点「接收 DSH」即可')
          incoming = readPools(data.pools, true)
        }
        const { patch, changed } = planImport(defaults, saved, incoming)
        if (!changed.length) return setLinesStatus('没有需要更新的分类')
        if (!window.confirm('用' + (file ? '文件' : '桌面版') + '台词覆盖 DSH 的 ' + changed.length + ' 个分类？\n' + changed.map(k => POOL_LABELS[k]).join('、'))) return
        await save({ settings: { dialogues: patch } }, setLinesStatus)
      } catch (e) { setLinesStatus(e.message) }
      finally { setBusy(false) }
    }
    const locked = busy || dirty || !config
    const overridden = !!(saved && Array.isArray(saved[pool]) && saved[pool].length)
    const lineCount = text.split('\n').filter(function (l) { return l.trim() }).length

    return h('div', { id: 'dshfam-settings', style: S.wrap },
      h('style', { key: 'css' }, FOCUS_CSS),
      h('div', { style: S.card, key: 'updates' },
        h('div', { style: S.row },
          h('span', { style: S.title }, '梵·醺儿' + (config?.pluginVersion ? ' v' + config.pluginVersion : '')),
          h('button', { type: 'button', style: S.btn, disabled: !config || update === '正在查询 GitHub…', onClick: checkUpdates }, '检查更新'),
          h('a', { href: RELEASE_PAGE, target: '_blank', rel: 'noreferrer', style: S.btn }, '发布页')),
        h('div', { style: S.hint, 'aria-live': 'polite' }, update || '手动检查 GitHub 正式版，不会自动安装。')),

      h('div', { style: S.card, key: 'params' },
        h('div', { style: S.title }, '万魔殿酒局与计价'),
        h('div', { style: S.hint },
          '醉度直接同步当前激活会话的上下文使用量（%）：<30% 清醒/微醺（Standby_B01 · 思考 Result_A2）、30%–60% 上头（Standby_B02 · 思考 Result_B2）、>60% 烂醉/狂醉（Standby_C03），触发上下文压缩会自动吐酒醒酒。'),
        num('lowThreshold', '余额见底阈值（元）', '余额跌破这个数，醺儿就会催你续费（不然拿灵魂抵账哦）；默认 10。'),
        num('idleChatterMinutes', '闲时搭话间隔（分钟）', '0 = 安静陪你喝不主动开口；默认 12。'),
        num('idleChatterChance', '闲时搭话概率（0–1）', '到点了按这个概率开口撩你，默认 0.5。', 0.05),
        h('div', { style: S.row },
          h('button', { style: S.btnPrimary, type: 'button', disabled: locked, onClick: commitNumbers }, '保存参数'),
          h('span', { style: S.status }, paramStatus)
        )
      ),

      h('div', { style: S.card, key: 'billing' },
        h('div', { style: S.title }, '计费（自定义供应商）'),
        h('div', { style: S.hint },
          '默认按 DeepSeek 官方价目与北京时间峰谷计费。用中转 / 第三方 / 本地模型时，在下面给它加一条价目：按顺序匹配，首条命中生效。'),
        h('div', { style: S.row },
          h('label', { style: S.label, htmlFor: 'dshfam-billing-peak' }, '峰谷规则'),
          h('select', {
            id: 'dshfam-billing-peak', style: S.select, value: billingPeak,
            onChange: function (e) { setBillingPeak(e.target.value) },
          },
            h('option', { value: 'deepseek' }, 'DeepSeek 规则（北京时间 UTC+8）'),
            h('option', { value: 'none' }, '无峰谷（一律按谷价）'),
            h('option', { value: 'custom' }, '自定义时段…')
          )
        ),
        billingPeak === 'custom'
          ? h('div', { style: S.rule },
            h('div', { style: S.row },
              h('label', { style: S.label, htmlFor: 'dshfam-billing-tz' }, '时区'),
              h('select', {
                id: 'dshfam-billing-tz', style: S.select,
                value: TIMEZONES.some(function (t) { return t[0] === billingTz }) ? billingTz : '__custom__',
                onChange: function (e) { setBillingTz(e.target.value === '__custom__' ? '' : e.target.value) },
              },
                TIMEZONES.map(function (t) { return h('option', { key: t[0], value: t[0] }, t[1]) }),
                h('option', { value: '__custom__' }, '其他（手动输入）…')
              )
            ),
            TIMEZONES.some(function (t) { return t[0] === billingTz })
              ? null
              : h('input', {
                style: S.inputFlex, value: billingTz,
                placeholder: 'IANA 名（America/New_York）或 UTC+9、+05:30',
                'aria-label': '自定义时区',
                onChange: function (e) { setBillingTz(e.target.value) },
              }),
            h('div', { style: S.hint }, 'IANA 时区名（含夏令时）或固定偏移（UTC+8、+05:30）。'),
            h('div', { style: S.title }, '高峰时段'),
            billingWindows.map(function (w, i) {
              return h('div', { style: S.row, key: 'billing-win-' + i },
                h('input', {
                  type: 'time', style: S.input, value: w[0], 'aria-label': '时段 ' + (i + 1) + ' 开始',
                  onChange: function (e) { updateWindow(i, 0, e.target.value) },
                }),
                h('span', { style: S.dash, role: 'presentation' }, '–'),
                h('input', {
                  type: 'time', style: S.input, value: w[1], 'aria-label': '时段 ' + (i + 1) + ' 结束',
                  onChange: function (e) { updateWindow(i, 1, e.target.value) },
                }),
                h('button', { type: 'button', style: S.btn, onClick: function () { removeWindow(i) } }, '删除')
              )
            }),
            h('div', { style: S.row },
              h('button', { type: 'button', style: S.btn, disabled: busy || !config || billingWindows.length >= 8, onClick: addWindow }, '＋ 添加时段')
            ),
            h('label', { style: S.checkRow },
              h('input', { type: 'checkbox', checked: billingWeekends, onChange: function (e) { setBillingWeekends(e.target.checked) } }),
              ' 周末全天按谷价'
            ),
            h('label', { style: S.checkRow },
              h('input', { type: 'checkbox', checked: billingHolidays, onChange: function (e) { setBillingHolidays(e.target.checked) } }),
              ' 中国法定节假日全天按谷价'
            ),
            h('div', { style: S.hint }, '其余时段为谷价。DeepSeek 官方规则：北京时间（UTC+8）周一至周五 09:00–12:00、14:00–18:00 高峰（不含中国法定节假日），其余时段含周末、法定节假日全天为谷价（半价）。')
          )
          : null,
        h('div', { style: S.row },
          h('label', { style: S.label, htmlFor: 'dshfam-billing-fallback' }, '非官方且未匹配'),
          h('select', {
            id: 'dshfam-billing-fallback', style: S.select, value: billingFallback,
            onChange: function (e) { setBillingFallback(e.target.value) },
          },
            h('option', { value: 'zero' }, '不计费（按 0 元）'),
            h('option', { value: 'deepseek' }, '回退到 DeepSeek 内置价目')
          )
        ),
        h('div', { style: S.title }, '自定义价目'),
        dshModels.length
          ? h('div', { style: S.row },
            h('select', {
              style: S.select, value: '',
              'aria-label': '从 DSH 已配置的模型添加价目',
              onChange: function (e) { addRuleFromModelIndex(e.target.value) },
            },
              h('option', { value: '' }, '＋ 从 DSH 已配置的模型选…（' + dshModels.length + '）'),
              dshModels.map(function (m, i) {
                return h('option', { key: 'dshm-' + i, value: String(i) },
                  m.provider + ' · ' + (m.name && m.name !== m.id ? m.name + ' (' + m.id + ')' : m.id))
              })
            )
          )
          : null,
        billingRules.length === 0
          ? h('div', { style: S.hint }, '还没有自定义价目。非 DeepSeek 官方 provider 的调用会按上面的「非官方且未匹配」处理。')
          : null,
        billingRules.map(function (r, i) {
          return h('div', { key: 'billing-rule-' + i, style: S.rule },
            h('div', { style: S.row },
              h('input', {
                style: S.inputFlex, placeholder: 'Provider ID（如 openai；留空 = 任意）',
                'aria-label': '价目 ' + (i + 1) + ' 的 Provider', value: r.provider,
                onChange: function (e) { updateBillingRule(i, 'provider', e.target.value) },
              }),
              h('input', {
                style: S.inputFlex, placeholder: '模型名（如 gpt-4o；留空 = 任意）',
                'aria-label': '价目 ' + (i + 1) + ' 的模型', value: r.model,
                onChange: function (e) { updateBillingRule(i, 'model', e.target.value) },
              }),
              h('button', { type: 'button', style: S.btn, onClick: function () { removeBillingRule(i) } }, '删除')
            ),
            h('div', { style: S.row },
              h('label', { style: S.priceCell }, '输入（未缓存）',
                h('input', {
                  style: S.input, inputMode: 'decimal', value: r.miss,
                  'aria-label': '价目 ' + (i + 1) + ' 的未缓存输入价',
                  onChange: function (e) { updateBillingRule(i, 'miss', e.target.value) },
                })),
              h('label', { style: S.priceCell }, '缓存命中（可留空）',
                h('input', {
                  style: S.input, inputMode: 'decimal', value: r.hit,
                  'aria-label': '价目 ' + (i + 1) + ' 的缓存命中输入价',
                  onChange: function (e) { updateBillingRule(i, 'hit', e.target.value) },
                })),
              h('label', { style: S.priceCell }, '输出',
                h('input', {
                  style: S.input, inputMode: 'decimal', value: r.out,
                  'aria-label': '价目 ' + (i + 1) + ' 的输出价',
                  onChange: function (e) { updateBillingRule(i, 'out', e.target.value) },
                })),
              h('label', { style: S.priceCell }, '计价单位',
                h('select', {
                  style: S.select, value: r.unit,
                  onChange: function (e) { updateBillingRule(i, 'unit', e.target.value) },
                },
                  h('option', { value: 'million' }, '元 / 百万 token'),
                  h('option', { value: 'thousand' }, '元 / 千 token')
                ))
            )
          )
        }),
        h('div', { style: S.row },
          h('button', { type: 'button', style: S.btn, disabled: busy || !config, onClick: addBillingRule }, '＋ 添加价目')
        ),
        h('div', { style: S.hint },
          '缓存命中留空 = 按「输入」价计 —— 不少第三方不区分缓存。想按峰谷两档价，单价写 [谷价, 峰价]。价格单位是「元」。'),
        h('div', { style: S.row },
          h('button', { style: S.btnPrimary, type: 'button', disabled: busy || !config, onClick: commitBilling }, '保存计费设置'),
          h('span', { style: S.status, role: 'status' }, billingStatus)
        ),
        h('div', { style: S.hint },
          '只影响保存之后收到的新消息：今日花费是每条消息到达时按当时价目累加的，已记下的不会重算。第三方价目要真的被用到——会话的模型选择器得切到那个 provider 的模型。')
      ),

      h('div', { style: S.card, key: 'balance' },
        h('div', { style: S.title }, '余额查询（自定义供应商）'),
        h('div', { style: S.hint },
          '默认用 DeepSeek 账号的余额。第三方供应商如果有余额接口，在这里填它的查询方式——开启后会取代 DeepSeek 余额的显示。'),
        h('label', { style: S.checkRow },
          h('input', { type: 'checkbox', checked: balEnabled, onChange: function (e) { setBalEnabled(e.target.checked) } }),
          ' 启用自定义余额查询'
        ),
        h('div', { style: S.row },
          h('label', { style: S.label, htmlFor: 'dshfam-bal-url' }, '查询 URL'),
          h('input', {
            id: 'dshfam-bal-url', style: S.inputFlex, value: balUrl,
            placeholder: 'https://api.example.com/user/balance',
            onChange: function (e) { setBalUrl(e.target.value) },
          })
        ),
        h('div', { style: S.row },
          h('label', { style: S.label, htmlFor: 'dshfam-bal-method' }, '方法'),
          h('select', { id: 'dshfam-bal-method', style: S.select, value: balMethod, onChange: function (e) { setBalMethod(e.target.value) } },
            h('option', { value: 'GET' }, 'GET'), h('option', { value: 'POST' }, 'POST')),
          h('label', { style: S.label, htmlFor: 'dshfam-bal-auth' }, '认证'),
          h('select', { id: 'dshfam-bal-auth', style: S.select, value: balAuth, onChange: function (e) { setBalAuth(e.target.value) } },
            h('option', { value: 'bearer' }, 'Bearer'),
            h('option', { value: 'header' }, '自定义请求头'),
            h('option', { value: 'none' }, '无'))
        ),
        balAuth !== 'none'
          ? h('div', { style: S.row },
            h('label', { style: S.label, htmlFor: 'dshfam-bal-cred' }, '凭证名'),
            h('input', {
              id: 'dshfam-bal-cred', style: S.inputFlex, value: balCredential,
              placeholder: 'DEEPSEEK_API_KEY（DSH 模型设置里那个 API 密钥的名字）',
              onChange: function (e) { setBalCredential(e.target.value) },
            })
          )
          : null,
        balAuth === 'header'
          ? h('div', { style: S.row },
            h('label', { style: S.label, htmlFor: 'dshfam-bal-header' }, '请求头名'),
            h('input', {
              id: 'dshfam-bal-header', style: S.input, value: balHeaderName,
              onChange: function (e) { setBalHeaderName(e.target.value) },
            })
          )
          : null,
        h('div', { style: S.row },
          h('label', { style: S.label, htmlFor: 'dshfam-bal-path' }, '字段路径'),
          h('input', {
            id: 'dshfam-bal-path', style: S.inputFlex, value: balJsonPath,
            placeholder: 'data.balance',
            onChange: function (e) { setBalJsonPath(e.target.value) },
          })
        ),
        h('div', { style: S.row },
          h('label', { style: S.label, htmlFor: 'dshfam-bal-sub' }, '减去字段（可选）'),
          h('input', {
            id: 'dshfam-bal-sub', style: S.inputFlex, value: balSubtractPath,
            placeholder: '如 OpenRouter 的 data.total_usage',
            onChange: function (e) { setBalSubtractPath(e.target.value) },
          })
        ),
        h('div', { style: S.row },
          h('label', { style: S.label, htmlFor: 'dshfam-bal-currency' }, '货币'),
          h('select', { id: 'dshfam-bal-currency', style: S.select, value: balCurrency, onChange: function (e) { setBalCurrency(e.target.value) } },
            h('option', { value: 'CNY' }, '¥ CNY'), h('option', { value: 'USD' }, '$ USD')),
          h('label', { style: S.label, htmlFor: 'dshfam-bal-interval' }, '轮询间隔（秒）'),
          h('input', {
            id: 'dshfam-bal-interval', style: S.input, type: 'number', value: balInterval, min: 60, max: 3600,
            onChange: function (e) { setBalInterval(e.target.value) },
          })
        ),
        h('div', { style: S.hint },
          '凭证名 = DSH 模型设置里这个供应商的 API 密钥名（环境变量式，如 DEEPSEEK_API_KEY）；不会把 key 存进插件设置。' +
          '字段路径从返回的 JSON 里取值，如 data.balance 或 items[0].balance。'),
        h('div', { style: S.row },
          h('button', { style: S.btn, type: 'button', disabled: busy || !config, onClick: testBalance }, '测试查询'),
          h('button', { style: S.btnPrimary, type: 'button', disabled: busy || !config, onClick: commitBalance }, '保存余额设置'),
          h('span', { style: S.status, role: 'status' }, balStatus)
        )
      ),

      h('div', { style: S.card, key: 'lines' },
        h('div', { style: S.title }, '台词库'),
        h('div', { style: S.hint },
          '一行一句。可直接在这里调教醺儿的话术，或直接编辑 assets/lines.json（改完刷新页面即生效）。',
          savedCount ? ' 当前有 ' + savedCount + ' 个池子被设置页覆盖。' : ''),
        h('div', { style: S.row },
          h('label', { style: S.label, htmlFor: 'dshfam-pool' }, '选择池子'),
          h('select', {
            id: 'dshfam-pool',
            disabled: busy || !config,
            style: S.select,
            value: pool,
            onChange: function (e) { switchPool(e.target.value) },
          }, DIALOGUE_KEYS.map(function (key) {
            return h('option', { key: key, value: key }, (POOL_LABELS[key] || key) + '  ·  ' + key)
          })),
          h('span', { style: S.status }, overridden ? '已在本机覆盖' : '当前用内置台词')
        ),
        h('textarea', {
          style: S.textarea,
          disabled: busy || !config,
          value: text,
          spellCheck: false,
          'aria-label': '台词，一行一句',
          placeholder: '每行一句，空行会被忽略。',
          onChange: function (e) { setText(e.target.value); setDirty(true) },
        }),
        h('div', { style: S.row },
          h('button', { style: S.btnPrimary, type: 'button', disabled: busy || !config, onClick: applyPool }, '保存这个池子'),
          h('button', { style: S.btn, type: 'button', disabled: busy || !config, onClick: resetPool }, '恢复默认'),
          dirty ? h('span', { style: S.dirty }, '未保存') : null,
          h('span', { style: S.status }, '共 ' + lineCount + ' 句'),
          h('span', { style: S.status, role: 'status' }, linesStatus)
        ),
        h('div', { style: S.hint }, '每类最多 40 句，每句最多 200 字。请先保存，再发送整本台词库。同一 Windows 用户可在另一端确认接收，无需同时运行。'),
        h('div', { style: S.row },
          h('button', { style: S.btn, type: 'button', disabled: locked, onClick: () => transfer('sendLines') }, '发送到桌面版'),
          h('button', { style: S.btn, type: 'button', disabled: locked, onClick: () => transfer('receiveLines') }, '接收桌面版'),
          h('button', { style: S.btn, type: 'button', disabled: locked, onClick: () => transfer('export') }, '导出 JSON'),
          h('button', { style: S.btn, type: 'button', disabled: locked, onClick: () => picker.current.click() }, '导入 JSON'),
          h('input', { type: 'file', hidden: true, ref: picker, accept: '.json', onChange: e => {
            const file = e.target.files[0]
            e.target.value = ''
            if (file) transfer('import', file)
          } })
        )
      )
    )
  }
}
