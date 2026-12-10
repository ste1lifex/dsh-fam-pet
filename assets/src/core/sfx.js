// dsh-fam-pet —— 极简音效（WebAudio 现场合成，不带任何音频文件）
//
// 三个声音：
//   clink  玻璃杯轻碰（喝酒 / 举杯）
//   pop    气泡弹出（她开口说话）
//   hic    打嗝（醉度上涨）
//
// 全部是振荡器 + 指数衰减包络，几行就够；浏览器不允许自动播放时静默失败，
// 用户第一次点她之后音频上下文才真正可用。

import { warn } from './env.js'

let ctx = null
// 浏览器只允许在用户手势之后启动音频。第一次按下/敲键之前不建上下文，
// 免得控制台里刷一串 "AudioContext was not allowed to start"。
let armed = false

function arm() {
  armed = true
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pointerdown', arm, { capture: true, once: true })
  window.addEventListener('keydown', arm, { capture: true, once: true })
}

function audioCtx() {
  if (ctx) return ctx
  const Ctor = window.AudioContext || window.webkitAudioContext
  if (!Ctor) return null
  try {
    ctx = new Ctor()
  } catch (err) {
    warn('AudioContext 创建失败', err)
    ctx = null
  }
  return ctx
}

function env(ac, gainValue, start, duration) {
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, start)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gainValue), start + 0.006)
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  return g
}

function tone(ac, out, freq, start, duration, gainValue, type) {
  const osc = ac.createOscillator()
  osc.type = type || 'sine'
  osc.frequency.setValueAtTime(freq, start)
  const g = env(ac, gainValue, start, duration)
  osc.connect(g)
  g.connect(out)
  osc.start(start)
  osc.stop(start + duration + 0.02)
  return osc
}

export function createSfx(getSettings) {
  function enabled() {
    const s = getSettings()
    return !!s.sound
  }

  function volume() {
    const v = Number(getSettings().volume)
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.6
  }

  function play(name) {
    if (!enabled() || !armed) return
    const ac = audioCtx()
    if (!ac) return
    if (ac.state === 'suspended') {
      const r = ac.resume()
      if (r && r.catch) r.catch(function () {})
    }
    const t = ac.currentTime
    const vol = volume()
    const out = ac.createGain()
    out.gain.value = 1
    out.connect(ac.destination)

    try {
      if (name === 'clink') {
        tone(ac, out, 2320, t, 0.22, 0.16 * vol)
        tone(ac, out, 3540, t + 0.004, 0.16, 0.08 * vol)
        tone(ac, out, 4740, t + 0.008, 0.1, 0.04 * vol)
      } else if (name === 'pop') {
        const osc = ac.createOscillator()
        osc.type = 'triangle'
        osc.frequency.setValueAtTime(620, t)
        osc.frequency.exponentialRampToValueAtTime(1180, t + 0.055)
        const g = env(ac, 0.09 * vol, t, 0.075)
        osc.connect(g)
        g.connect(out)
        osc.start(t)
        osc.stop(t + 0.09)
      } else if (name === 'hic') {
        const osc = ac.createOscillator()
        osc.type = 'sawtooth'
        osc.frequency.setValueAtTime(420, t)
        osc.frequency.exponentialRampToValueAtTime(230, t + 0.1)
        const g = env(ac, 0.07 * vol, t, 0.12)
        osc.connect(g)
        g.connect(out)
        osc.start(t)
        osc.stop(t + 0.14)
      }
    } catch (err) { /* 音频失败不影响桌宠 */ }
  }

  function dispose() {
    if (ctx && typeof ctx.close === 'function') {
      try { ctx.close() } catch (err) {}
    }
    ctx = null
  }

  return { play, dispose }
}
