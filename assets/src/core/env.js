// dsh-fam-pet —— 客户端常量与日志

import { URL_PREFIX, STATE_PATH, CONFIG_PATH } from '../shared/protocol.js'

export const PREFIX = URL_PREFIX
export const STATE_URL = STATE_PATH
export const CONFIG_URL = CONFIG_PATH
export const ASSET_BASE = URL_PREFIX + '/assets/pet/'

/** 桌宠在 size=1 时的 CSS 宽度（高度按素材比例算）。 */
export const BASE_WIDTH = 236
/** 拖拽判定：位移² 超过这个值才算拖拽，否则算点击。 */
export const DRAG_THRESHOLD_SQ = 9
/** 开屏：拿到第一份 /state 后延迟多久打招呼。 */
export const STARTUP_DELAY = 1600
/** 气泡最短/最长停留。 */
export const BUBBLE_MIN_MS = 3600
export const BUBBLE_MAX_MS = 9000

const TAG = '[fam-pet]'

export function log(...args) {
  try { console.debug(TAG, ...args) } catch (err) {}
}

export function warn(...args) {
  try { console.warn(TAG, ...args) } catch (err) {}
}

/** 从 [a,b] 里随机挑一个（不传 b 就当数组用）。 */
export function pick(list, rand) {
  if (!Array.isArray(list) || list.length === 0) return null
  const r = rand || Math.random
  return list[Math.floor(r() * list.length) % list.length]
}

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v))
}
