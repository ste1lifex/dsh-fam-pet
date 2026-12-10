// dsh-fam-pet —— 右键设置面板
//
// 只放「想马上调一下」的显示项：大小、透明度、气泡、吸附、镜像、音效。
// 计价阈值、醉度灵敏度、台词库这些低频项在 DSH 设置页里（ui/settings-page.js）。
//
// 面板本身是 fixed 定位的小卡片，贴着桌宠左右两侧弹；点在面板上不算拖拽（drag.js 会问 contains）。

import { clamp } from '../core/env.js'

const STYLE_ID = 'dshfam-panel-style'

const CSS = `
#dshfam-panel{position:fixed;z-index:2147481985;width:236px;
  font:12px/1.45 ui-sans-serif,system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
  color:#ecd9e6;background:linear-gradient(180deg,#2b1d33,#1a1120);
  border:2px solid #f0a2c0;border-radius:14px;
  box-shadow:0 4px 0 rgba(0,0,0,.5),0 16px 32px rgba(0,0,0,.45);
  padding:10px 12px 11px;overflow:auto;max-height:min(72vh,520px)}
#dshfam-panel h4{margin:0 0 8px;font-size:12px;font-weight:700;color:#ffd3e4;
  display:flex;align-items:center;justify-content:space-between}
#dshfam-panel h4 em{font-style:normal;font-size:9.5px;color:#a9829a;font-weight:400}
#dshfam-panel .row{display:flex;align-items:center;gap:8px;margin:7px 0}
#dshfam-panel .row>label{flex:0 0 62px;color:#c9a7bb;font-size:11px}
#dshfam-panel .row>input[type=range]{flex:1;min-width:0;accent-color:#ff6f9e;height:16px}
#dshfam-panel .row>output{flex:0 0 38px;text-align:right;font:10.5px/1 ui-monospace,monospace;color:#ff9ec0}
#dshfam-panel .seg{display:flex;flex:1;gap:3px}
#dshfam-panel .seg button{flex:1;padding:3px 0;font-size:10.5px;cursor:pointer;
  background:#3a2438;color:#d8b9c9;border:1px solid #6b3f57;border-radius:6px}
#dshfam-panel .seg button[data-on="1"]{background:#8d2b52;color:#fff3f8;border-color:#f0a2c0}
#dshfam-panel .acts{display:flex;gap:6px;margin-top:10px}
#dshfam-panel .acts button{flex:1;padding:5px 0;font-size:11px;cursor:pointer;border-radius:7px;
  background:#3a2438;color:#eccfe0;border:1px solid #6b3f57}
#dshfam-panel .acts button:hover{background:#4b2c46}
#dshfam-panel .acts button.primary{background:#8d2b52;border-color:#f0a2c0;color:#fff3f8}
#dshfam-panel .switch{display:flex;align-items:center;gap:6px;flex:1;cursor:pointer;color:#d8b9c9}
#dshfam-panel .switch input{accent-color:#ff6f9e;margin:0}
#dshfam-panel .hint{font-size:11px;color:#b9a0ae;line-height:1.45;margin-top:8px}
#dshfam-panel .hint b{color:#ffc4da;font-weight:700}
#dshfam-panel button:focus-visible,#dshfam-panel input:focus-visible{
  outline:1px solid #ff9ec0;outline-offset:1px}
`

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return
  const el = document.createElement('style')
  el.id = STYLE_ID
  el.textContent = CSS
  document.head.appendChild(el)
}

function el(tag, css, props) {
  const node = document.createElement(tag)
  if (css) node.style.cssText = css
  if (props) Object.assign(node, props)
  return node
}

export function createPanel(opts) {
  const getSettings = opts.getSettings
  const onChange = opts.onChange
  const onAction = opts.onAction
  const anchorRect = opts.anchorRect
  const mirrorText = opts.mirrorText || { auto: '自动', always: '总是', never: '从不' }

  ensureStyle()

  const root = el('div', null)
  root.id = 'dshfam-panel'
  root.style.display = 'none'

  const title = el('h4', null)
  title.textContent = '梵·醺儿'
  const titleNote = el('em', null)
  titleNote.textContent = '万魔殿吧台'
  title.appendChild(titleNote)
  root.appendChild(title)
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-label', '梵·醺儿设置')

  const controls = {}

  function slider(key, label, min, max, step, format) {
    const row = el('div', '')
    row.className = 'row'
    const lab = el('label', null)
    lab.textContent = label
    const input = el('input')
    input.type = 'range'
    input.min = String(min)
    input.max = String(max)
    input.step = String(step)
    const out = el('output')
    input.addEventListener('input', function () {
      const v = Number(input.value)
      out.value = format ? format(v) : String(v)
      onChange({ [key]: v })
    })
    row.appendChild(lab)
    row.appendChild(input)
    row.appendChild(out)
    root.appendChild(row)
    controls[key] = { input, out, format }
    return row
  }

  function toggle(key, label) {
    const row = el('div', '')
    row.className = 'row'
    const lab = el('label', null)
    lab.textContent = label
    const wrap = el('label', null)
    wrap.className = 'switch'
    const input = el('input')
    input.type = 'checkbox'
    input.addEventListener('change', function () {
      onChange({ [key]: !!input.checked })
    })
    const txt = el('span', null)
    txt.textContent = '开启'
    wrap.appendChild(input)
    wrap.appendChild(txt)
    row.appendChild(lab)
    row.appendChild(wrap)
    root.appendChild(row)
    controls[key] = { input, txt }
    return row
  }

  function segmented(key, label, options) {
    const row = el('div', '')
    row.className = 'row'
    const lab = el('label', null)
    lab.textContent = label
    const seg = el('div', '')
    seg.className = 'seg'
    const buttons = {}
    for (const value of options) {
      const b = el('button')
      b.type = 'button'
      b.textContent = mirrorText[value] || value
      b.dataset.value = value
      b.addEventListener('click', function () { onChange({ [key]: value }); sync() })
      seg.appendChild(b)
      buttons[value] = b
    }
    row.appendChild(lab)
    row.appendChild(seg)
    root.appendChild(row)
    controls[key] = { buttons }
    return row
  }

  slider('size', '大小', 0.5, 2.2, 0.05, function (v) { return Math.round(v * 100) + '%' })
  slider('opacity', '透明度', 0.25, 1, 0.05, function (v) { return Math.round(v * 100) + '%' })
  slider('bubbleScale', '气泡大小', 50, 200, 5, function (v) { return v + '%' })
  slider('snapStrength', '吸附强度', 0, 200, 10, function (v) { return v === 0 ? '关' : v + '%' })
  slider('volume', '音量', 0, 1, 0.05, function (v) { return Math.round(v * 100) + '%' })
  toggle('bubble', '显示气泡')
  toggle('sound', '音效')
  segmented('mirror', '镜像', ['auto', 'always', 'never'])

  const acts = el('div', '')
  acts.className = 'acts'
  const bBill = el('button')
  bBill.type = 'button'
  bBill.textContent = '报账'
  bBill.addEventListener('click', function () { onAction('bill') })
  const bResetPos = el('button')
  bResetPos.type = 'button'
  bResetPos.textContent = '归位'
  bResetPos.addEventListener('click', function () { onAction('resetPosition') })
  const bDone = el('button')
  bDone.type = 'button'
  bDone.className = 'primary'
  bDone.textContent = '完成'
  bDone.addEventListener('click', function () { close() })
  acts.appendChild(bBill)
  acts.appendChild(bResetPos)
  acts.appendChild(bDone)
  root.appendChild(acts)

  const hint = el('div', '')
  hint.className = 'hint'
  hint.innerHTML = '余额阈值、闲时搭话和台词库在 <b>DSH 设置 → 梵·醺儿</b> 里调哦，亲爱的。'
  root.appendChild(hint)

  function sync() {
    const s = getSettings()
    for (const key of ['size', 'opacity', 'bubbleScale', 'snapStrength', 'volume']) {
      const c = controls[key]
      if (!c) continue
      c.input.value = String(s[key])
      c.out.value = c.format ? c.format(Number(s[key])) : String(s[key])
    }
    for (const key of ['bubble', 'sound']) {
      const c = controls[key]
      if (!c) continue
      c.input.checked = !!s[key]
      c.txt.textContent = s[key] ? '开启' : '关闭'
    }
    const seg = controls.mirror
    if (seg) {
      for (const value of Object.keys(seg.buttons)) {
        seg.buttons[value].dataset.on = s.mirror === value ? '1' : '0'
      }
    }
  }

  let open = false

  function place() {
    const rect = anchorRect()
    if (!rect) return
    const box = root.getBoundingClientRect()
    const gap = 14
    let left = rect.right + gap
    if (left + box.width > window.innerWidth - 8) left = rect.left - gap - box.width
    left = clamp(left, 8, Math.max(8, window.innerWidth - box.width - 8))
    let top = rect.top + rect.height / 2 - box.height / 2
    top = clamp(top, 8, Math.max(8, window.innerHeight - box.height - 8))
    root.style.left = Math.round(left) + 'px'
    root.style.top = Math.round(top) + 'px'
  }

  function show() {
    if (!root.parentNode) (document.body || document.documentElement).appendChild(root)
    root.style.display = 'block'
    open = true
    sync()
    place()
  }

  function close() {
    open = false
    root.style.display = 'none'
  }

  function togglePanel() {
    if (open) close()
    else show()
  }

  function contains(target) {
    return !!(root && target && root.contains(target))
  }

  function dispose() {
    if (root.parentNode) root.parentNode.removeChild(root)
  }

  return {
    show,
    close,
    toggle: togglePanel,
    contains,
    sync,
    place,
    dispose,
    get isOpen() { return open },
  }
}
