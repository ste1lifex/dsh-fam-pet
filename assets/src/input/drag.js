// dsh-fam-pet —— 点击 / 拖拽 / 右键
//
// 拖动时必须把页面其它交互「冻住」：不然会顺手选中文字、把图片拖走、或者让悬停高亮乱闪，
// 甚至指针滑到 iframe 上就被里面的文档抢走。五道闸，从源头到兜底：
//   1. 命中桌宠的 pointerdown 直接 preventDefault + 阻断传播 —— 选区、焦点、原生拖拽
//      都是这次按下的默认动作；页面自己的 pointerdown 监听也不再收到它；
//   2. 按下到松手之间，在捕获阶段拦掉 mousedown / selectstart / dragstart；
//   3. <html class="dshfam-dragging"> 期间 user-select:none、光标 grabbing；
//   4. 铺一层透明挡板吃掉指针命中（iframe / webview 也抢不走）；
//   5. 松手后吞掉浏览器顺手合成的那一次 click，避免「拖到按钮上松手就点出去了」。
//
// 位移² < 9（<3px）= 点击，否则 = 拖拽。

import { DRAG_THRESHOLD_SQ } from '../core/env.js'

const SHIELD_ID = 'dshfam-drag-shield'
const STYLE_ID = 'dshfam-drag-style'
const BLOCK_EVENTS = ['mousedown', 'selectstart', 'dragstart']
const TOUCH_OPTS = { capture: true, passive: false }

export function createDrag(deps) {
  const hitTest = deps.hitTest
  const pet = deps.pet
  const host = deps.host
  const clampPos = deps.clampPos
  const applyPosition = deps.applyPosition
  const settle = deps.settle
  const followBubble = deps.followBubble
  const refreshBubble = deps.refreshBubble
  const onClick = deps.onClick
  const onLongNothing = deps.onLongNothing
  const openPanel = deps.openPanel
  const closePanel = deps.closePanel
  const panelIsOpen = deps.panelIsOpen
  const insidePanel = deps.insidePanel
  const isRunning = deps.isRunning || function () { return true }

  const listeners = []
  function listen(target, type, fn, opts) {
    target.addEventListener(type, fn, opts)
    listeners.push([target, type, fn, opts])
  }

  let drag = null
  let dragShield = null
  let dragStyle = null
  let swallowClick = false

  function blockDragEvent(e) {
    e.preventDefault()
    e.stopPropagation()
  }

  function ensureDragStyle() {
    if (dragStyle || !document.head) return
    dragStyle = document.createElement('style')
    dragStyle.id = STYLE_ID
    dragStyle.textContent = [
      'html.dshfam-dragging,html.dshfam-dragging body{',
      '-webkit-user-select:none !important;user-select:none !important;cursor:grabbing !important}',
      'html.dshfam-dragging *{cursor:grabbing !important}',
      'html.dshfam-dragging img,html.dshfam-dragging a{-webkit-user-drag:none !important}',
      'html.dshfam-dragging{touch-action:none !important;overscroll-behavior:contain}',
    ].join('')
    document.head.appendChild(dragStyle)
  }

  function beginDragLock(e) {
    ensureDragStyle()
    document.documentElement.classList.add('dshfam-dragging')
    if (!dragShield) {
      dragShield = document.createElement('div')
      dragShield.id = SHIELD_ID
      dragShield.setAttribute('aria-hidden', 'true')
      dragShield.style.cssText = [
        'position:fixed', 'left:0', 'top:0', 'width:100%', 'height:100%',
        'z-index:2147483000', 'pointer-events:auto', 'cursor:grabbing',
        'background:transparent', 'touch-action:none',
      ].join(';')
      ;(document.body || document.documentElement).appendChild(dragShield)
    }
    for (const type of BLOCK_EVENTS) window.addEventListener(type, blockDragEvent, true)
    window.addEventListener('touchmove', blockDragEvent, TOUCH_OPTS)
    if (e) {
      try { e.preventDefault() } catch (err) {}
      try { e.stopImmediatePropagation() } catch (err) {}
    }
  }

  function endDragLock() {
    document.documentElement.classList.remove('dshfam-dragging')
    for (const type of BLOCK_EVENTS) window.removeEventListener(type, blockDragEvent, true)
    window.removeEventListener('touchmove', blockDragEvent, TOUCH_OPTS)
    if (dragShield && dragShield.parentNode) dragShield.parentNode.removeChild(dragShield)
    dragShield = null
  }

  // window 捕获阶段：比页面自己的监听都早，命中桌宠时才能把这次按下整个截胡
  listen(window, 'pointerdown', function (e) {
    if (!isRunning()) return
    swallowClick = false
    if (insidePanel(e.target)) return
    if (e.button !== 0) return
    if (!hitTest(e.clientX, e.clientY)) {
      if (panelIsOpen()) closePanel()
      return
    }
    beginDragLock(e)
    const closedPanel = panelIsOpen()
    if (closedPanel) closePanel()
    drag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pet.pos.x,
      originY: pet.pos.y,
      moved: false,
      passive: closedPanel,
    }
    if (!closedPanel) host.style.transition = 'none'
  }, true)

  listen(window, 'pointermove', function (e) {
    if (!drag || e.pointerId !== drag.pointerId) return
    if (e.cancelable) { try { e.preventDefault() } catch (err) {} }
    if (drag.passive) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (!drag.moved && dx * dx + dy * dy >= DRAG_THRESHOLD_SQ) drag.moved = true
    if (!drag.moved) return
    pet.pos = clampPos(drag.originX + dx, drag.originY + dy)
    applyPosition()
    if (followBubble) followBubble()
  }, true)

  function endDrag(e) {
    if (!drag || (e && e.pointerId !== drag.pointerId)) return
    const wasDrag = drag.moved
    const passive = drag.passive
    drag = null
    endDragLock()
    if (e) updateGrabCursor(e)
    swallowClick = !(e && e.type === 'pointercancel')
    if (passive) return
    host.style.transition = 'opacity .35s ease'
    if (wasDrag) {
      settle()
      if (refreshBubble) refreshBubble()
    } else {
      onClick()
    }
  }

  function cancelDrag() {
    setGrabCursor(false)
    if (!drag) return
    const wasDrag = drag.moved
    drag = null
    endDragLock()
    host.style.transition = 'opacity .35s ease'
    if (wasDrag) {
      settle()
      if (refreshBubble) refreshBubble()
    }
  }

  let grabCursor = false
  let cursorRaf = 0
  function setGrabCursor(on) {
    if (grabCursor === on) return
    grabCursor = on
    try { document.documentElement.style.cursor = on ? 'grab' : '' } catch (err) {}
  }
  function updateGrabCursor(e) {
    if (!e || drag) return
    if (!isRunning() || insidePanel(e.target)) {
      setGrabCursor(false)
      return
    }
    setGrabCursor(hitTest(e.clientX, e.clientY))
  }
  listen(window, 'mousemove', function (e) {
    if (cursorRaf) return
    cursorRaf = requestAnimationFrame(function () {
      cursorRaf = 0
      updateGrabCursor(e)
    })
  }, true)

  listen(window, 'pointerup', endDrag, true)
  listen(window, 'pointercancel', endDrag, true)
  listen(window, 'blur', cancelDrag)

  listen(window, 'click', function (e) {
    if (!swallowClick) return
    swallowClick = false
    if (insidePanel(e.target)) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }, true)

  listen(document, 'contextmenu', function (e) {
    if (!isRunning()) return
    if (insidePanel(e.target)) return
    if (!hitTest(e.clientX, e.clientY)) return
    e.preventDefault()
    openPanel()
  }, true)

  listen(document, 'keydown', function (e) {
    if (e.key === 'Escape' && panelIsOpen()) closePanel()
  }, true)

  function dispose() {
    cancelDrag()
    for (const [target, type, fn, opts] of listeners) {
      try { target.removeEventListener(type, fn, opts) } catch (err) {}
    }
    listeners.length = 0
    if (dragShield && dragShield.parentNode) dragShield.parentNode.removeChild(dragShield)
    dragShield = null
    if (dragStyle && dragStyle.parentNode) dragStyle.parentNode.removeChild(dragStyle)
    dragStyle = null
    setGrabCursor(false)
    if (cursorRaf) { cancelAnimationFrame(cursorRaf); cursorRaf = 0 }
    try { document.documentElement.classList.remove('dshfam-dragging') } catch (err) {}
  }

  return { isDragging: function () { return !!drag }, cancelDrag, dispose }
}
