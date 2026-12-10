// dsh-fam-pet —— 客户端设置（localStorage）
//
// 分工：
//   · 显示类设置（镜像、大小、气泡、透明度、音效…）存在本机 localStorage，改完立刻生效；
//   · 计价/醉度/台词这类「和账号或人设有关」的设置存在宿主（$DSH_HOME/.dshfam.json），
//     DSH 设置页读写的是那一份，通过 /config 走。
// 两边都按 shared/protocol.js 的 normalizeSettings 做同一套 clamp。

import { SETTINGS_DEFAULTS, normalizeSettings } from '../shared/protocol.js'
import { warn } from './env.js'

const KEY = 'dshfam-settings'
const POS_KEY = 'dshfam-pos'
const SEEN_KEY = 'dshfam-seen'

export const settings = { ...SETTINGS_DEFAULTS }

export function loadSettings() {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    Object.assign(settings, normalizeSettings(parsed, settings))
  } catch (err) { warn('读取本机设置失败', err) }
}

export function saveSettings() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(settings))
  } catch (err) { warn('保存本机设置失败', err) }
}

// ————————————————————— 位置 —————————————————————
export function loadPos() {
  try {
    const raw = window.localStorage.getItem(POS_KEY)
    if (!raw) return null
    const p = JSON.parse(raw)
    if (!p || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.y))) return null
    const anchor = p.anchor && typeof p.anchor === 'object'
      ? {
        h: p.anchor.h === 'left' || p.anchor.h === 'right' ? p.anchor.h : null,
        v: p.anchor.v === 'top' || p.anchor.v === 'bottom' ? p.anchor.v : null,
      }
      : null
    return {
      x: Number(p.x),
      y: Number(p.y),
      flipped: !!p.flipped,
      anchor,
      rx: Number.isFinite(Number(p.rx)) ? Number(p.rx) : null,
      ry: Number.isFinite(Number(p.ry)) ? Number(p.ry) : null,
    }
  } catch (err) { return null }
}

export function savePos(pos) {
  try {
    window.localStorage.setItem(POS_KEY, JSON.stringify(pos))
  } catch (err) {}
}

// ————————————————————— 一次性事件已读标记 —————————————————————
// 用来记住「这条余额不足提示已经播过了」，刷新页面不会重播。
export function loadSeen() {
  try {
    const raw = window.localStorage.getItem(SEEN_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch (err) { return {} }
}

export function saveSeen(seen) {
  try { window.localStorage.setItem(SEEN_KEY, JSON.stringify(seen)) } catch (err) {}
}
