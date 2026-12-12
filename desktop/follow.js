export const sources = { auto: '自动', deepseek: 'DeepSeek', codex: 'Codex' }

function dshAction(now, last) {
  if (!last) return null
  if (now.compact > last.compact) return 'compaction'
  if (now.fail > last.fail || now.errors > last.errors) return 'puke'
  if (now.end > last.end) return now.interrupted ? 'interrupt' : 'cheer'
  if (now.ok > last.ok) return 'victory'
  if (now.tokens - last.tokens > 120) return 'drink'
  return null
}

// Update both baselines even while a source is inactive. Never replay its past actions.
export function createFollower() {
  let previous = null
  let lastDSH = null
  return function follow(mode, codex, dsh) {
    let source = mode
    const action = dsh && dshAction(dsh, lastDSH)
    if (mode === 'auto') {
      if (!dsh) source = codex ? 'codex' : null
      else if (!codex) source = 'deepseek'
      else if (dsh.running !== codex.running) source = dsh.running ? 'deepseek' : 'codex'
      else if (!dsh.running && !!action !== !!codex.action) source = action ? 'deepseek' : 'codex'
      else source = previous || 'deepseek'
    }
    const data = source === 'deepseek' ? dsh : codex
    const online = data ? source : null
    const switched = previous !== online
    lastDSH = dsh
    previous = online
    if (!data) return { source, switched, snapshot: null }
    const snapshot = source === 'deepseek'
      ? { used: dsh.percent, capacity: 100, running: dsh.running, action }
      : { ...codex }
    if (switched) snapshot.action = null
    return { source, switched, snapshot }
  }
}
