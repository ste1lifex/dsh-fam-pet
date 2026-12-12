import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { probeDesktop } from '../lib/desktop.js'

test('本机探测只接受桌宠的响应，断开、超时或不存在时恢复 DSH', async (t) => {
  // Use a test-only endpoint, independent of any real desktop window.
  const server = createServer()
  t.after(() => server.close())
  const windows = process.platform === 'win32'
  const name = '\\\\.\\pipe\\fam-test-' + process.pid
  if (windows) server.listen(name)
  else server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = windows ? name : { host: '127.0.0.1', port: server.address().port }
  server.once('connection', s => s.end('other\n'))
  assert.equal(await probeDesktop(address), false)
  server.once('connection', s => s.end('fam-pet/1\n'))
  assert.equal(await probeDesktop(address), true)
  server.once('connection', s => s.end())
  assert.equal(await probeDesktop(address), false)
  server.once('connection', s => s.resume())
  assert.equal(await probeDesktop(address), false)
  await new Promise(resolve => server.close(resolve))
  assert.equal(await probeDesktop(address), false)
})

import { EventEmitter } from 'node:events'
import { createDesktopProbe } from '../lib/desktop.js'

// 造一个脚本化的假连接：按顺序返回失败或问候语，记录被调用次数。
function scriptedConnect(script) {
  const calls = []
  function connect() {
    const outcome = script[Math.min(calls.length, script.length - 1)]
    calls.push(outcome)
    const socket = new EventEmitter()
    socket.destroyed = false
    socket.destroy = function () { socket.destroyed = true }
    socket.end = function () {}
    queueMicrotask(function () {
      if (socket.destroyed) return
      if (outcome === 'greeting') socket.emit('data', Buffer.from('fam-pet/1\n'))
      else socket.emit('error', Object.assign(new Error('connect ENOENT'), { code: 'ENOENT' }))
    })
    return socket
  }
  connect.calls = calls
  return connect
}

const SNAP = { percent: 48 }

test('在线状态下探测失败会小步重试，不会立刻判定桌面版离线', async () => {
  let clock = 1000
  const connect = scriptedConnect(['greeting', 'fail', 'greeting'])
  const probe = createDesktopProbe({
    connect,
    now: function () { return clock },
    sleep: async function () { clock += 40 },
    retryBudgetMs: 300,
  })
  assert.equal(await probe.active(SNAP), true)
  clock += 1000
  assert.equal(await probe.active(SNAP), true, '第一次失败后应重试成功，仍算在线')
  assert.equal(connect.calls.length, 3)
})

test('短暂失败在宽限期内仍算在线，超过宽限才恢复 DSH', async () => {
  let clock = 1000
  const connect = scriptedConnect(['greeting', 'fail', 'fail'])
  const probe = createDesktopProbe({
    connect,
    now: function () { return clock },
    sleep: async function () { clock += 40 },
    retryBudgetMs: 0,
    holdMs: 3000,
  })
  assert.equal(await probe.active(SNAP), true)
  clock += 2000
  assert.equal(await probe.active(SNAP), true, '2 秒内的失败仍在宽限期')
  clock += 2000
  assert.equal(await probe.active(SNAP), false, '超过 3 秒宽限后应判定离线')
})

test('并发轮询共用同一次探测，不会互相挤掉管道', async () => {
  const connect = scriptedConnect(['greeting'])
  const probe = createDesktopProbe({ connect })
  const [a, b, c] = await Promise.all([probe.active(SNAP), probe.active(SNAP), probe.active(SNAP)])
  assert.deepEqual([a, b, c], [true, true, true])
  assert.equal(connect.calls.length, 1, '三个并发请求只应发起一次探测')
})
