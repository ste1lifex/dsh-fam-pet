// dsh-fam-pet —— 像素/墨水风气泡
//
// 视觉照着游戏本体 HUD 来：深紫墨底 + 粉色描边 + 硬投影 + 一个指着她的小尾巴，
// 外面套一层轻微的贴纸歪斜。文字分三档：标题（她 + 状态）、正文（台词）、脚注（钱/醉度）。
//
// 定位：挂在桌宠正上方；上方放不下就翻到下方。用 position:fixed，
// 因为桌宠本体是 fixed 的，气泡跟着它走，不参与页面布局。

import { clamp } from '../core/env.js'
import { createUsage, USAGE_CSS } from './usage.js'

const STYLE_ID = 'dshfam-bubble-style'

export const BUBBLE_CSS = USAGE_CSS('#dshfam-bubble') + `
#dshfam-bubble{position:fixed;z-index:2147481990;pointer-events:none;
  font:1em/1.5 ui-sans-serif,system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
  color:#f7e9f0;transform-origin:50% 100%;will-change:transform,opacity}
#dshfam-bubble[data-pos="below"]{transform-origin:50% 0}
#dshfam-bubble .panel{position:relative;background:linear-gradient(180deg,#2b1d33 0%,#1a1120 100%);
  border:2px solid #f0a2c0;border-radius:13px;
  box-shadow:0 3px 0 rgba(0,0,0,.5),0 12px 26px rgba(0,0,0,.42),inset 0 0 0 1px rgba(255,255,255,.06);
  padding:.66em .92em .75em;min-width:10em;max-width:22.3em;
  transform:rotate(-.7deg)}
#dshfam-bubble .head{display:flex;align-items:center;gap:.5em;margin-bottom:.25em}
#dshfam-bubble .name{font-weight:700;font-size:.96em;letter-spacing:.04em;color:#ffd3e4}
#dshfam-bubble .tag{font-size:.87em;line-height:1;padding:.18em .45em;border-radius:5px;
  background:#43172c;color:#ff9ec0;border:1px solid #a33a5f;white-space:nowrap}
#dshfam-bubble .text{font-size:1em;line-height:1.55;color:#f9eef4;
  word-break:break-word;white-space:pre-wrap}
#dshfam-bubble .foot{margin-top:.42em;padding-top:.42em;border-top:1px dashed #6b3f57;
  font:.87em/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#c9a7bb;
  display:grid;grid-template-columns:auto auto;gap:.1em .9em;justify-content:start;
  font-variant-numeric:tabular-nums}
#dshfam-bubble .foot b{color:#ff85ac;font-weight:700}
#dshfam-bubble .tail{position:absolute;left:50%;width:0;height:0;
  border:7px solid transparent;transform:translateX(-50%)}
#dshfam-bubble[data-pos="above"] .tail{border-top-color:#f0a2c0;bottom:-15px}
#dshfam-bubble[data-pos="below"] .tail{border-bottom-color:#f0a2c0;top:-15px}
#dshfam-bubble .meter{margin-top:.5em;height:5px;border-radius:3px;background:#341c2b;
  border:1px solid #5a3350;overflow:hidden}
#dshfam-bubble .meter i{display:block;height:100%;background:linear-gradient(90deg,#ff5f9e,#ffb1cd);
  transition:width .4s ease}
#dshfam-bubble[data-state="in"] .panel{animation:dshfam-pop .17s ease-out}
#dshfam-bubble[data-state="out"]{opacity:0;transition:opacity .18s ease}
@keyframes dshfam-pop{from{transform:rotate(-.7deg) scale(.9);opacity:.3}
  to{transform:rotate(-.7deg) scale(1);opacity:1}}
`

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return
  const el = document.createElement('style')
  el.id = STYLE_ID
  el.textContent = BUBBLE_CSS
  document.head.appendChild(el)
}

export function createBubble(opts) {
  const anchorRect = opts.anchorRect // () => DOMRect | null
  const settings = opts.settings

  ensureStyle()

  const root = document.createElement('div')
  root.id = 'dshfam-bubble'
  root.dataset.pos = 'above'
  root.dataset.state = 'out'
  root.style.opacity = '0'
  root.style.display = 'none'

  const panel = document.createElement('div')
  panel.className = 'panel'
  root.appendChild(panel)

  const tail = document.createElement('div')
  tail.className = 'tail'
  panel.appendChild(tail)

  const head = document.createElement('div')
  head.className = 'head'
  panel.appendChild(head)

  const nameEl = document.createElement('span')
  nameEl.className = 'name'
  nameEl.textContent = '梵·醺儿'
  head.appendChild(nameEl)

  const tagEl = document.createElement('span')
  tagEl.className = 'tag'
  tagEl.style.display = 'none'
  head.appendChild(tagEl)

  const textEl = document.createElement('div')
  textEl.className = 'text'
  panel.appendChild(textEl)

  const meterEl = document.createElement('div')
  meterEl.className = 'meter'
  meterEl.style.display = 'none'
  meterEl.title = '醉度 = 当前激活会话的上下文使用量（%），越满越上头，触发上下文压缩会吐酒醒酒'
  const meterFill = document.createElement('i')
  meterEl.appendChild(meterFill)
  panel.appendChild(meterEl)

  const footEl = document.createElement('div')
  footEl.className = 'foot'
  footEl.style.display = 'none'
  panel.appendChild(footEl)
  const renderUsage = opts.usage && createUsage(panel, 'bubble')

  let hideTimer = 0
  let visible = false
  let current = null

  function mount() {
    if (root.parentNode) return
    ;(document.body || document.documentElement).appendChild(root)
  }

  function position() {
    const rect = anchorRect()
    if (!rect) return
    if (renderUsage) renderUsage(opts.usage(), settings)
    const scale = clamp(Number(settings.bubbleScale) / 100, 0.5, 2)
    // 字号改成 em：子元素都跟着这一处缩放，200% 时字才会真的变大
    root.style.fontSize = (12 * scale) + 'px'
    root.style.display = 'block'
    // 先量一次尺寸再定位
    const box = root.getBoundingClientRect()
    const gap = 10
    const spaceAbove = rect.top - gap
    const below = spaceAbove < box.height + 8
    root.dataset.pos = below ? 'below' : 'above'
    const top = below ? Math.min(window.innerHeight - box.height - 8, rect.bottom + gap)
      : Math.max(8, rect.top - gap - box.height)
    // 始终相对桌宠水平居中，仅在贴近左右视口边缘时夹回屏内，蠕动过屏时不会横跳
    const wanted = rect.left + rect.width / 2 - box.width / 2
    const left = clamp(wanted, 8, Math.max(8, window.innerWidth - box.width - 8))
    root.style.left = Math.round(left) + 'px'
    root.style.top = Math.round(top) + 'px'
    tail.style.left = Math.round(clamp(rect.left + rect.width / 2 - left, 14, box.width - 14)) + 'px'
  }

  function hide() {
    if (!visible) return
    visible = false
    current = null
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0 }
    root.dataset.state = 'out'
    root.style.opacity = '0'
    setTimeout(function () {
      if (!visible) root.style.display = 'none'
    }, 190)
  }

  function render(payload) {
    textEl.textContent = payload.text || ''
    if (payload.tag) {
      tagEl.textContent = payload.tag
      tagEl.style.display = ''
    } else {
      tagEl.style.display = 'none'
    }
    setMeter(payload.meter)
    if (payload.foot && !renderUsage) {
      footEl.style.display = ''
      footEl.innerHTML = payload.foot
    } else {
      footEl.style.display = 'none'
    }
  }

  function durationFor(text, extra) {
    const chars = String(text || '').length
    return clamp(2600 + chars * 128 + (extra || 0), 3200, 11000)
  }

  function show(payload) {
    mount()
    current = payload
    render(payload)
    position()
    root.style.display = 'block'
    // 触发一次 pop 动画
    root.dataset.state = 'in'
    root.style.opacity = '1'
    visible = true
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0 }
    // 常驻：不设隐藏定时器，直到下一次 show/hide 覆盖
    if (settings.bubblePersist) return 0
    const dwell = Number(settings.bubbleDwell)
    const ms = Number(payload.duration) > 0
      ? Number(payload.duration)
      : (Number.isFinite(dwell) && dwell > 0 ? Math.round(dwell * 1000) : durationFor(payload.text))
    hideTimer = setTimeout(hide, ms)
    return ms
  }

  // 设置变了（驻留时长/常驻）时按新规则重排隐藏定时器
  function retime() {
    if (!visible) return 0
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0 }
    if (settings.bubblePersist) return 0
    const dwell = Number(settings.bubbleDwell)
    const ms = Number.isFinite(dwell) && dwell > 0
      ? Math.round(dwell * 1000)
      : durationFor(current && current.text)
    hideTimer = setTimeout(hide, Math.max(600, ms))
    return ms
  }

  function extend(ms) {
    if (!visible || settings.bubblePersist) return
    if (hideTimer) clearTimeout(hideTimer)
    hideTimer = setTimeout(hide, Math.max(600, Number(ms) || 1200))
  }

  function follow() {
    if (!visible) return
    position()
  }

  function setMeter(value) {
    meterEl.style.display = value == null ? 'none' : ''
    meterFill.style.width = clamp(Number(value) || 0, 0, 100) + '%'
  }

  function setTag(text, meter) {
    if (meter !== undefined) setMeter(meter)
    if (!text) return
    tagEl.textContent = text
    tagEl.style.display = ''
  }

  function dispose() {
    hide()
    if (root.parentNode) root.parentNode.removeChild(root)
  }

  return {
    show,
    hide,
    follow,
    retime,
    extend,
    setTag,
    dispose,
    get visible() { return visible },
    get current() { return current },
  }
}
