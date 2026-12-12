import { clamp } from './env.js'

// Both hosts use logical pixels. Standby_C01 faces left in the original clip.
export function createScoot(deltaX) {
  const duration = Math.round(clamp(Math.abs(deltaX) * 2.8, 2200, 4200))
  const pulses = Math.max(5, Math.round(duration / 460))
  const dir = deltaX >= 0 ? 1 : -1
  function frame(elapsed) {
    const u = clamp(elapsed / duration, 0, 1)
    const env = Math.sin(Math.PI * u)
    const ph = 2 * Math.PI * pulses * u
    const squish = Math.sin(ph) * env
    const progress = clamp(u - 0.38 * squish / (2 * Math.PI * pulses), 0, 1)
    const sx = -dir * (1 + 0.055 * squish)
    const sy = 1 - 0.065 * squish
    const rot = 2.8 * Math.cos(ph) * env * dir
    const bobY = -3.5 * Math.max(0, -squish)
    const transform = 'translateY(' + bobY.toFixed(1) + 'px) rotate(' + rot.toFixed(2)
      + 'deg) scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ')'
    return { progress, transform, done: u === 1 }
  }
  return { duration, frame }
}
