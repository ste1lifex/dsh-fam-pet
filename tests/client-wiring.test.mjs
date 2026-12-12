// 气泡与右键面板的接线测试（自带一个极简 DOM 桩，不引第三方依赖）
//
// 这里能验证的是「逻辑接线」：show 之后 DOM 变成什么样、滑杆改动会不会回调、面板能不能判断点击归属。
// 真实渲染效果（字体、阴影、动画）需要在浏览器里看，单测证明不了，交付说明里会写清楚。

import test from 'node:test'
import assert from 'node:assert/strict'

import { createBubble } from '../assets/src/ui/bubble.js'
import { createPanel } from '../assets/src/ui/panel.js'
import { startPet } from '../assets/src/main.js'
import { snapPosition, resolveAnchoredPos, defaultAnchoredPos } from '../assets/src/core/position.js'

// ————————————————————— 极简 DOM —————————————————————
function makeStyle() {
  const style = { cssText: '' }
  return style
}

function makeEl(tag) {
  const el = {
    tagName: String(tag || 'div').toUpperCase(),
    nodeType: 1,
    id: '',
    className: '',
    title: '',
    type: '',
    value: '',
    checked: false,
    textContent: '',
    innerHTML: '',
    dataset: {},
    style: makeStyle(),
    children: [],
    parentNode: null,
    listeners: {},
    rect: { left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 },
    appendChild(child) {
      child.parentNode = el
      el.children.push(child)
      return child
    },
    removeChild(child) {
      const i = el.children.indexOf(child)
      if (i >= 0) el.children.splice(i, 1)
      child.parentNode = null
      return child
    },
    insertBefore(child) {
      child.parentNode = el
      el.children.unshift(child)
      return child
    },
    setAttribute() {},
    removeAttribute() {},
    contains(node) {
      let cur = node
      while (cur) {
        if (cur === el) return true
        cur = cur.parentNode
      }
      return false
    },
    addEventListener(type, fn) {
      if (!el.listeners[type]) el.listeners[type] = []
      el.listeners[type].push(fn)
    },
    removeEventListener(type, fn) {
      const list = el.listeners[type]
      if (!list) return
      const i = list.indexOf(fn)
      if (i >= 0) list.splice(i, 1)
    },
    dispatch(type, event) {
      const list = el.listeners[type] || []
      for (const fn of list.slice()) fn(event || { type, stopPropagation() {}, preventDefault() {} })
    },
    getBoundingClientRect() {
      return el.rect
    },
    get offsetWidth() { return el.rect.width },
    get offsetHeight() { return el.rect.height },
  }
  return el
}

function makeDom() {
  const head = makeEl('head')
  const body = makeEl('body')
  const html = makeEl('html')
  html.classList = { add() {}, remove() {} }
  const all = []

  const document = {
    head,
    body,
    documentElement: html,
    createElement(tag) {
      const el = makeEl(tag)
      all.push(el)
      return el
    },
    getElementById(id) {
      const visit = (node) => {
        if (node.id === id) return node
        for (const child of node.children) {
          const hit = visit(child)
          if (hit) return hit
        }
        return null
      }
      return visit(body) || visit(head) || null
    },
    addEventListener() {},
    removeEventListener() {},
  }

  const window = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame(fn) { return setTimeout(fn, 0) },
    cancelAnimationFrame(id) { clearTimeout(id) },
  }
  return { document, window, head, body, all }
}

function withDom(fn) {
  const dom = makeDom()
  const prevDoc = globalThis.document
  const prevWin = globalThis.window
  globalThis.document = dom.document
  globalThis.window = dom.window
  try {
    return fn(dom)
  } finally {
    globalThis.document = prevDoc
    globalThis.window = prevWin
  }
}

const SETTINGS = { bubbleScale: 100, bubble: true }

test('桌面版接管时不闪现，交还时恢复原播放器，不补播历史事件', async (t) => {
  const dom = makeDom()
  const globals = ['window', 'document', 'fetch', 'Image', 'requestAnimationFrame', 'cancelAnimationFrame', 'setInterval']
  const saved = new Map(globals.map(k => [k, globalThis[k]]))
  let poll, active = true, seq = 0
  const create = dom.document.createElement
  dom.document.createElement = (tag) => {
    const node = create(tag)
    if (tag === 'video') {
      node.play = () => { node.paused = false }
      node.pause = () => { node.paused = true }
      node.load = () => {}
    }
    return node
  }
  dom.window.localStorage = { getItem() { return null }, setItem() {} }
  Object.assign(globalThis, {
    window: dom.window, document: dom.document, Image: class {},
    requestAnimationFrame: dom.window.requestAnimationFrame,
    cancelAnimationFrame: dom.window.cancelAnimationFrame,
    setInterval(fn, ms) { if (ms === 1000) poll = fn },
    async fetch() {
      return { ok: true, json: async () => ({
        desktopActive: active, work: { mode: 'idle' }, spend: { tokensToday: seq },
        tools: { ok: seq, fail: 0 }, compaction: { seq },
      }) }
    },
  })
  t.after(() => {
    dom.window.__dshFamPet?.dispose()
    for (const [k, value] of saved) globalThis[k] = value
  })
  startPet(dom.body)
  const api = dom.window.__dshFamPet
  const host = dom.document.getElementById('dsh-fam-pet')
  assert.equal(host.style.display, 'none')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(api.phase, 'desktop')
  active = false
  await poll()
  assert.equal(api.phase, 'running')
  api.openPanel()
  api.play('drink')
  api.play('bow')
  active = true
  await poll()
  assert.equal(api.phase, 'desktop')
  assert.equal(host.style.display, 'none')
  assert.equal(dom.document.getElementById('dshfam-panel').style.display, 'none')
  const videos = dom.all.filter(el => el.tagName === 'VIDEO')
  assert.equal(videos.length, 2)
  assert.ok(videos.every(video => video.paused))
  seq++
  await poll()
  active = false
  seq++
  await poll()
  assert.equal(host.style.display, '')
  assert.equal(api.machine.overlay, null)
  assert.deepEqual(api.machine.queued, [])
  assert.ok(videos.some(video => !video.paused))
  seq++
  await poll()
  assert.equal(api.machine.overlay, 'compaction')
})

// ————————————————————— 气泡 —————————————————————
test('气泡：show 之后挂到 body、显示文字与脚注', () => {
  withDom((dom) => {
    const rect = { left: 1000, top: 600, width: 236, height: 206, right: 1236, bottom: 806 }
    const bubble = createBubble({ settings: SETTINGS, anchorRect: () => rect })
    bubble.show({ text: '亲爱的，干杯。', tag: '微醺 · 谷价', foot: '今日 <b>¥0.01</b>', meter: 42 })
    assert.ok(bubble.visible)
    assert.equal(dom.document.getElementById('dshfam-bubble').style.display, 'block')
    const root = dom.document.getElementById('dshfam-bubble')
    // 面板里应能找到台词
    const texts = []
    const walk = (n) => { if (n.textContent) texts.push(n.textContent); n.children.forEach(walk) }
    walk(root)
    assert.ok(texts.includes('亲爱的，干杯。'), '台词应写进 DOM：' + texts.join('|'))
    assert.ok(texts.includes('微醺 · 谷价'), '标签应写进 DOM')
    bubble.dispose()
  })
})

test('气泡：始终相对桌宠水平居中，且不超出视口', () => {
  withDom((dom) => {
    // 锚点在视口右侧
    const rect = { left: 1024, top: 594, width: 236, height: 206, right: 1260, bottom: 800 }
    const bubble = createBubble({ settings: SETTINGS, anchorRect: () => rect })
    // 桩的 getBoundingClientRect 固定 200 宽
    bubble.show({ text: 'x' })
    const root = dom.document.getElementById('dshfam-bubble')
    const left = Number(String(root.style.left).replace('px', ''))
    assert.ok(left >= 8, '不能跑到视口左边外')
    assert.ok(left + 200 <= 1280, '不能溢出视口右边')
    // 水平居中：她的中心 (1024 + 118) - 气泡半宽 100 = 1042
    assert.equal(left, 1042)
    bubble.dispose()
  })
})

test('气泡：驻留时长与常驻开关决定自动隐藏的时长', () => {
  withDom((dom) => {
    const base = { mirror: 'auto', size: 1, bubble: true }
    const auto = createBubble({ settings: Object.assign({}, base), anchorRect: () => ({ left: 100, top: 400, width: 200, height: 200, right: 300, bottom: 600 }) })
    const autoMs = auto.show({ text: '亲爱的，干杯。' })
    assert.ok(autoMs > 1000, '默认按台词长度决定：' + autoMs)

    const fixed = createBubble({ settings: Object.assign({ bubbleDwell: 7 }, base), anchorRect: () => ({ left: 100, top: 400, width: 200, height: 200, right: 300, bottom: 600 }) })
    assert.equal(fixed.show({ text: '亲爱的，干杯。' }), 7000, '设置 7 秒后固定 7000ms')

    const stick = createBubble({ settings: Object.assign({ bubbleDwell: 7, bubblePersist: true }, base), anchorRect: () => ({ left: 100, top: 400, width: 200, height: 200, right: 300, bottom: 600 }) })
    assert.equal(stick.show({ text: '亲爱的，干杯。' }), 0, '常驻时不设定时器')
    assert.ok(stick.visible)
    stick.extend(10)
    assert.ok(stick.visible, '常驻时 extend 也不应启动隐藏')
    auto.dispose(); fixed.dispose(); stick.dispose()
  })
})

test('气泡：hide 之后停止显示，dispose 把节点摘掉', async () => {
  withDom((dom) => {
    const bubble = createBubble({ settings: SETTINGS, anchorRect: () => ({ left: 100, top: 400, width: 200, height: 200, right: 300, bottom: 600 }) })
    bubble.show({ text: 'hi', duration: 10 })
    assert.ok(bubble.visible)
    bubble.hide()
    assert.equal(bubble.visible, false)
    bubble.dispose()
    assert.equal(dom.body.children.filter((c) => c.id === 'dshfam-bubble').length, 0)
  })
})

test('气泡：不再带齿轮（设置面板只剩右键入口）', () => {
  withDom((dom) => {
    const bubble = createBubble({
      settings: SETTINGS,
      anchorRect: () => ({ left: 100, top: 400, width: 200, height: 200, right: 300, bottom: 600 }),
    })
    bubble.show({ text: 'hi' })
    const root = dom.document.getElementById('dshfam-bubble')
    const buttons = []
    const walk = (n) => { if (n.tagName === 'BUTTON') buttons.push(n); n.children.forEach(walk) }
    walk(root)
    assert.equal(buttons.length, 0, '气泡里不应该再有按钮')
    bubble.dispose()
  })
})

// ————————————————————— 右键面板 —————————————————————
function makePanel(dom, overrides) {
  const settings = Object.assign({ size: 1, opacity: 1, bubbleScale: 100, bubbleDwell: 0, bubblePersist: false, snapStrength: 200, volume: 0.6, bubble: true, sound: true, mirror: 'auto' }, overrides || {})
  const changes = []
  const actions = []
  const panel = createPanel({
    getSettings: () => settings,
    onChange: (patch) => { Object.assign(settings, patch); changes.push(patch) },
    onAction: (name) => { actions.push(name) },
    anchorRect: () => ({ left: 1024, top: 594, width: 236, height: 206, right: 1260, bottom: 800 }),
  })
  return { panel, settings, changes, actions }
}

test('面板：show 之后出现，滑杆数值来自当前设置', () => {
  withDom((dom) => {
    const { panel } = makePanel(dom)
    assert.equal(panel.isOpen, false)
    panel.show()
    assert.equal(panel.isOpen, true)
    const root = dom.document.getElementById('dshfam-panel')
    assert.ok(root, '面板节点应挂到 body')
    assert.equal(root.style.display, 'block')
    // 找到 size 滑杆
    const sliders = []
    const walk = (n) => { if (n.tagName === 'INPUT' && n.type === 'range') sliders.push(n); n.children.forEach(walk) }
    walk(root)
    assert.ok(sliders.length >= 4, '应该有大小/透明度/气泡/吸附/音量滑杆，实际 ' + sliders.length)
    assert.equal(sliders[0].value, '1')
    panel.dispose()
  })
})

test('面板：拖动滑杆会回调 onChange，并把新值写回界面', () => {
  withDom((dom) => {
    const { panel, changes } = makePanel(dom)
    panel.show()
    const root = dom.document.getElementById('dshfam-panel')
    const sliders = []
    const walk = (n) => { if (n.tagName === 'INPUT' && n.type === 'range') sliders.push(n); n.children.forEach(walk) }
    walk(root)
    const sizeSlider = sliders[0]
    sizeSlider.value = '1.5'
    sizeSlider.dispatch('input', { target: sizeSlider })
    assert.deepEqual(changes[0], { size: 1.5 })
    panel.dispose()
  })
})

test('面板：气泡开关回调布尔值', () => {
  withDom((dom) => {
    const { panel, changes } = makePanel(dom)
    panel.show()
    const root = dom.document.getElementById('dshfam-panel')
    const checks = []
    const walk = (n) => { if (n.tagName === 'INPUT' && n.type === 'checkbox') checks.push(n); n.children.forEach(walk) }
    walk(root)
    assert.ok(checks.length >= 2, '气泡与音效两个开关')
    checks[0].checked = false
    checks[0].dispatch('change')
    assert.deepEqual(changes[0], { bubble: false })
    panel.dispose()
  })
})

test('面板：镜像分段按钮写入 mirror，且只高亮当前值', () => {
  withDom((dom) => {
    const { panel, changes } = makePanel(dom)
    panel.show()
    const root = dom.document.getElementById('dshfam-panel')
    const buttons = []
    const walk = (n) => { if (n.tagName === 'BUTTON' && n.dataset && n.dataset.value) buttons.push(n); n.children.forEach(walk) }
    walk(root)
    assert.equal(buttons.length, 3)
    assert.equal(buttons.find((b) => b.dataset.value === 'auto').dataset.on, '1')
    buttons.find((b) => b.dataset.value === 'never').dispatch('click')
    assert.deepEqual(changes[0], { mirror: 'never' })
    assert.equal(buttons.find((b) => b.dataset.value === 'never').dataset.on, '1')
    panel.dispose()
  })
})

test('面板：报账/归位/完成三个按钮各自回调', () => {
  withDom((dom) => {
    const { panel, actions } = makePanel(dom)
    panel.show()
    const root = dom.document.getElementById('dshfam-panel')
    const byText = (text) => {
      let found = null
      const walk = (n) => { if (n.tagName === 'BUTTON' && n.textContent === text) found = n; n.children.forEach(walk) }
      walk(root)
      return found
    }
    byText('报账').dispatch('click')
    byText('归位').dispatch('click')
    assert.deepEqual(actions, ['bill', 'resetPosition'])
    byText('完成').dispatch('click')
    assert.equal(panel.isOpen, false)
    panel.dispose()
  })
})

test('面板：contains 只认面板内部的节点', () => {
  withDom((dom) => {
    const { panel } = makePanel(dom)
    panel.show()
    const root = dom.document.getElementById('dshfam-panel')
    const inside = dom.document.createElement('span')
    root.appendChild(inside)
    const outside = dom.document.createElement('div')
    assert.equal(panel.contains(inside), true)
    assert.equal(panel.contains(outside), false)
    assert.equal(panel.contains(null), false)
    panel.dispose()
  })
})

// ————————————————————— 锚点吸附与缩放重排 —————————————————————
test('位置：贴边松手记录锚点，拖窗口大小或改角色大小后依然严丝合缝贴边', () => {
  const vpBig = { w: 1920, h: 1080 }
  const b1 = { w: 236, h: 193 }
  const snapped = snapPosition(1680, 900, vpBig, b1, 200, 14)
  assert.deepEqual(snapped.anchor, { h: 'right', v: 'bottom' })
  assert.equal(snapped.x, 1920 - 236 - 14)
  assert.equal(snapped.y, 1080 - 193)

  // 窗口缩窄、变矮：仍贴右下角，不掉出屏外
  const vpSmall = { w: 1024, h: 640 }
  const resized = resolveAnchoredPos(snapped, vpSmall, b1, 200, 14)
  assert.equal(resized.x, 1024 - 236 - 14)
  assert.equal(resized.y, 640 - 193)

  // 窗口拉宽、拉高：仍贴右下角，不留在屏幕中间发呆
  const vpWide = { w: 2560, h: 1440 }
  const widened = resolveAnchoredPos(resized, vpWide, b1, 200, 14)
  assert.equal(widened.x, 2560 - 236 - 14)
  assert.equal(widened.y, 1440 - 193)

  // 角色放大到 200% 或缩小到 60%：底边与右边始终贴紧
  const bLarge = { w: 472, h: 386 }
  const grown = resolveAnchoredPos(snapped, vpSmall, bLarge, 200, 14)
  assert.equal(grown.x, 1024 - 472 - 14)
  assert.equal(grown.y, 640 - 386)

  const bTiny = { w: 142, h: 116 }
  const shrunk = resolveAnchoredPos(grown, vpSmall, bTiny, 200, 14)
  assert.equal(shrunk.x, 1024 - 142 - 14)
  assert.equal(shrunk.y, 640 - 116)
})

test('位置：未吸附在中间时按相对比例跟随窗口缩放，且兼容旧版无 anchor 存档', () => {
  const vp = { w: 1000, h: 800 }
  const b = { w: 200, h: 200 }
  // snapStrength=0：不吸边，记下相对比例
  const free = snapPosition(400, 300, vp, b, 0, 14)
  assert.deepEqual(free.anchor, { h: null, v: null })
  const scaled = resolveAnchoredPos(free, { w: 1600, h: 1000 }, b, 0, 14)
  assert.ok(Math.abs(scaled.rx - free.rx) < 1e-6)
  assert.ok(Math.abs(scaled.ry - free.ry) < 1e-6)

  // 旧版只有 {x, y} 没有 anchor：自动推断吸附到左下角
  const legacy = resolveAnchoredPos({ x: 18, y: 700 }, vp, b, 200, 14)
  assert.deepEqual(legacy.anchor, { h: 'left', v: 'bottom' })
  assert.equal(legacy.x, 14)
  assert.equal(legacy.y, 600)

  // 无存档默认右下角
  const def = defaultAnchoredPos(vp, b, 14)
  assert.deepEqual(def.anchor, { h: 'right', v: 'bottom' })
})


test('面板：开关是 iOS 风格（轨道 + 圆钮），并且有「移动彩蛋」', () => {
  withDom((dom) => {
    const { panel } = makePanel(dom)
    panel.show()
    const root = dom.document.getElementById('dshfam-panel')
    const rows = []
    const walk = (n) => { if (n.className === 'row') rows.push(n); n.children.forEach(walk) }
    walk(root)
    const switchRows = rows.filter((row) => row.children.some((c) => c.className === 'switch'))
    assert.ok(switchRows.length >= 3, '至少包含显示气泡/音效/移动彩蛋，实际 ' + switchRows.length)

    const scooter = switchRows.find((row) => {
      const lab = row.children.find((c) => c.tagName === 'LABEL')
      return lab && lab.textContent === '移动彩蛋'
    })
    assert.ok(scooter, '应有「移动彩蛋」这一行')

    const sw = scooter.children.find((c) => c.className === 'switch')
    const parts = sw.children.map((c) => c.className || c.tagName)
    assert.ok(parts.includes('track') && parts.includes('knob'), '开关应由 track + knob 组成：' + parts.join('|'))
    const texts = []
    const walkTxt = (n) => { if (n.textContent) texts.push(n.textContent); n.children.forEach(walkTxt) }
    walkTxt(sw)
    assert.ok(!texts.includes('开启') && !texts.includes('关闭'), '不应再有「开启/关闭」文字')
    panel.dispose()
  })
})

test('面板：气泡驻留滑杆与常驻开关互斥（常驻开时滑杆禁用）', () => {
  withDom((dom) => {
    const { panel, settings } = makePanel(dom)
    panel.show()
    const root = dom.document.getElementById('dshfam-panel')
    const rows = []
    const walk = (n) => { if (n.className === 'row') rows.push(n); n.children.forEach(walk) }
    walk(root)
    const rowOf = (label) => rows.find((row) => {
      const lab = row.children.find((c) => c.tagName === 'LABEL')
      return lab && lab.textContent === label
    })
    const dwellRow = rowOf('气泡驻留')
    const persistRow = rowOf('常驻气泡')
    assert.ok(dwellRow, '应有「气泡驻留」滑杆行')
    assert.ok(persistRow, '应有「常驻气泡」开关行')

    const dwell = dwellRow.children.find((c) => c.tagName === 'INPUT')
    const persist = persistRow.children.find((c) => c.className === 'switch')
      .children.find((c) => c.tagName === 'INPUT')
    assert.equal(dwell.disabled, false, '默认不锁定')

    persist.checked = true
    persist.dispatch('change')
    assert.equal(dwell.disabled, true, '常驻开启后滑杆应禁用')
    assert.equal(dwellRow.dataset.disabled, '1')
    assert.equal(settings.bubblePersist, true)

    persist.checked = false
    persist.dispatch('change')
    assert.equal(dwell.disabled, false, '关掉常驻后滑杆恢复')
    panel.dispose()
  })
})

test('气泡：改了驻留/常驻后 retime 立即按新规则重排', () => {
  withDom((dom) => {
    const settings = { mirror: 'auto', size: 1, bubble: true, bubbleDwell: 7, bubblePersist: false }
    const bubble = createBubble({ settings, anchorRect: () => ({ left: 100, top: 400, width: 200, height: 200, right: 300, bottom: 600 }) })
    bubble.show({ text: '亲爱的，干杯。' })

    settings.bubblePersist = true
    assert.equal(bubble.retime(), 0, '常驻后不再估算隐藏时间')
    assert.ok(bubble.visible)

    settings.bubblePersist = false
    settings.bubbleDwell = 3
    assert.equal(bubble.retime(), 3000, '关掉常驻后按新的驻留时长重排')
    bubble.dispose()
  })
})
