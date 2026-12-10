// dsh-fam-pet —— 位置吸附与锚点重排（纯函数）
//
// 解决「改窗口大小 / 改角色大小 / 重新打开窗口」后漂移或半截掉出屏幕的问题：
//   · 松手吸附时不仅存像素 (x, y)，还存四边锚点 anchor={h,v} 与相对比例 (rx, ry)；
//   · 窗口缩放、调大小滑杆、下次打开时，锚定的边严格贴边，未锚定的轴按比例保持在屏内。

import { clamp } from './env.js'

export function normalizeAnchor(raw) {
  if (!raw || typeof raw !== 'object') return null
  const h = raw.h === 'left' || raw.h === 'right' ? raw.h : null
  const v = raw.v === 'top' || raw.v === 'bottom' ? raw.v : null
  return { h, v }
}

function edgesOf(vp, b, margin) {
  const m = Math.max(0, Number(margin) || 0)
  const w = Math.max(1, Number(vp && vp.w) || 1)
  const h = Math.max(1, Number(vp && vp.h) || 1)
  const bw = Math.max(1, Number(b && b.w) || 1)
  const bh = Math.max(1, Number(b && b.h) || 1)
  const left = w >= bw + m * 2 ? m : Math.max(0, Math.round((w - bw) / 2))
  const right = w >= bw + m * 2 ? w - bw - m : left
  const top = 0
  const bottom = Math.max(0, h - bh)
  return {
    left,
    right,
    top,
    bottom,
    spanX: Math.max(0, right - left),
    spanY: Math.max(0, bottom - top),
  }
}

export function defaultAnchoredPos(vp, b, margin) {
  const e = edgesOf(vp, b, margin)
  return {
    x: e.right,
    y: e.bottom,
    anchor: { h: 'right', v: 'bottom' },
    rx: 1,
    ry: 1,
  }
}

/** 松手后按吸附强度判定四边锚点并贴边。 */
export function snapPosition(rawX, rawY, vp, b, snapStrength, margin) {
  const e = edgesOf(vp, b, margin)
  const zone = clamp((Number(snapStrength) || 0) / 100 * 0.25, 0, 0.45)
  let x = Number.isFinite(Number(rawX)) ? Number(rawX) : e.right
  let y = Number.isFinite(Number(rawY)) ? Number(rawY) : e.bottom

  let h = null
  let v = null
  if (zone > 0) {
    if (x <= e.left + e.spanX * zone) {
      h = 'left'
      x = e.left
    } else if (x >= e.right - e.spanX * zone) {
      h = 'right'
      x = e.right
    }
    if (y >= e.bottom - e.spanY * zone) {
      v = 'bottom'
      y = e.bottom
    } else if (y <= e.top + e.spanY * zone) {
      v = 'top'
      y = e.top
    }
  }

  x = clamp(x, e.left, e.right)
  y = clamp(y, e.top, e.bottom)

  return {
    x,
    y,
    anchor: { h, v },
    rx: e.spanX > 0 ? clamp((x - e.left) / e.spanX, 0, 1) : (h === 'left' ? 0 : 1),
    ry: e.spanY > 0 ? clamp((y - e.top) / e.spanY, 0, 1) : (v === 'top' ? 0 : 1),
  }
}

/** 按锚点 + 相对比例把角色重排到当前视口与角色尺寸下（用于启动、resize、改大小）。 */
export function resolveAnchoredPos(saved, vp, b, snapStrength, margin) {
  if (!saved || typeof saved !== 'object') return defaultAnchoredPos(vp, b, margin)
  const anchor = normalizeAnchor(saved.anchor)
  if (!anchor) {
    // 兼容旧版只存了裸像素 {x, y} 的存档：按当前视口自动推断并吸附一次
    return snapPosition(saved.x, saved.y, vp, b, snapStrength, margin)
  }

  const e = edgesOf(vp, b, margin)
  let x
  if (anchor.h === 'left') {
    x = e.left
  } else if (anchor.h === 'right') {
    x = e.right
  } else if (Number.isFinite(Number(saved.rx))) {
    x = e.left + clamp(Number(saved.rx), 0, 1) * e.spanX
  } else {
    x = clamp(Number(saved.x) || e.right, e.left, e.right)
  }

  let y
  if (anchor.v === 'top') {
    y = e.top
  } else if (anchor.v === 'bottom') {
    y = e.bottom
  } else if (Number.isFinite(Number(saved.ry))) {
    y = e.top + clamp(Number(saved.ry), 0, 1) * e.spanY
  } else {
    y = clamp(Number(saved.y) || e.bottom, e.top, e.bottom)
  }

  x = clamp(x, e.left, e.right)
  y = clamp(y, e.top, e.bottom)

  return {
    x,
    y,
    anchor,
    rx: e.spanX > 0 ? clamp((x - e.left) / e.spanX, 0, 1) : (anchor.h === 'left' ? 0 : 1),
    ry: e.spanY > 0 ? clamp((y - e.top) / e.spanY, 0, 1) : (anchor.v === 'top' ? 0 : 1),
  }
}
