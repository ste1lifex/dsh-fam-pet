// Read the Windows entry on every open. It is independent of localStorage.
export function addLoginSwitch(panel, invoke) {
  const row = document.createElement('div')
  row.className = 'row login-startup'
  row.innerHTML = `
    <label for="fam-login">开机自启</label>
    <span role="status"></span>
    <label class="switch">
      <input id="fam-login" type="checkbox" disabled>
      <span class="track"></span><span class="knob"></span>
    </label>`
  panel.querySelector('[aria-label="始终置顶"]').closest('.row').after(row)
  const input = row.querySelector('input')
  const note = row.querySelector('[role=status]')
  let pending = false
  function render(state) {
    input.checked = state !== 'off'
    note.textContent = state === 'other' ? '已登记其他位置，先关闭再开启可切换到这里'
      : input.checked ? '已登记 · 登录后启动' : '关闭'
    input.disabled = false
  }
  async function refresh(enabled = null) {
    if (pending) return
    pending = true
    input.disabled = true
    note.textContent = enabled === null ? '正在读取…' : '正在保存…'
    try {
      render(await invoke('login_startup', { enabled }))
    } catch (error) {
      if (enabled !== null) {
        try {
          render(await invoke('login_startup', { enabled: null }))
        } catch {
          input.indeterminate = true
        }
      } else {
        input.indeterminate = true
      }
      note.textContent = String(error)
    } finally {
      pending = false
      if (!input.disabled) input.indeterminate = false
    }
  }
  input.onchange = () => refresh(input.checked)
  return refresh
}
