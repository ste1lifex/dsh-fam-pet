// dsh-fam-pet —— 客户端 bundle 入口
//
// 构建后由 DSH 的 client-modules 以 /plugins/dsh-fam-pet/client.js 提供。
// 同时注册两个插槽：
//   shell.overlay      桌宠本体（fixed 定位的角色层）
//   settings.section   DSH 设置页里的「梵·醺儿桌宠」分区
//
// 同时可选接入 ctx.sessions，订阅当前激活会话的 contextPressure 投影，
// 用来驱动桌宠待机动态（<30% Standby_B01 / 30–60% Standby_B02 / >60% Standby_C03）。

import { startPet } from './main.js'
import { makeSettingsSection } from './ui/settings-page.js'
import { pickActiveSessionId } from './pet/machine.js'

function calcContextOccupancy(pressure) {
  if (!pressure || typeof pressure !== 'object') return null
  var used = pressure.projectedTokens !== undefined ? pressure.projectedTokens : pressure.pressureTokens
  var win = pressure.contextWindow
  if (typeof used !== 'number' || typeof win !== 'number' || !Number.isFinite(used) || !Number.isFinite(win) || win <= 0) {
    return null
  }
  return {
    percent: Math.min(100, Math.max(0, Math.round((used / win) * 100))),
    usedTokens: used,
    contextWindow: win,
  }
}

function createContextSource() {
  var state = { sessionId: null, percent: null, usedTokens: null, contextWindow: null }
  var listeners = []

  function emit(next) {
    if (
      next.sessionId === state.sessionId &&
      next.title === state.title &&
      next.percent === state.percent &&
      next.usedTokens === state.usedTokens &&
      next.contextWindow === state.contextWindow
    ) {
      return
    }
    state = next
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](state) } catch (err) {}
    }
  }

  return {
    emit: emit,
    getSnapshot: function () { return state },
    subscribe: function (fn) {
      listeners.push(fn)
      return function () {
        var idx = listeners.indexOf(fn)
        if (idx >= 0) listeners.splice(idx, 1)
      }
    },
  }
}

export function makeFactory() {
  return function factory(require) {
    var React = require('react')
    var current = null
    var contextSource = createContextSource()

    function PetLayer() {
      var ref = React.useRef(null)
      React.useEffect(function () {
        var node = ref.current
        if (!node) return
        var mountEl = document.createElement('div')
        mountEl.id = 'dsh-fam-pet-mount'
        // display:contents：不参与布局，子元素（position:fixed 的桌宠）仍相对视口
        mountEl.style.cssText = 'display:contents'
        node.appendChild(mountEl)
        current = startPet(mountEl, { contextSource: contextSource })

        return function () {
          var dispose = current
          current = null
          if (typeof dispose === 'function') {
            try { dispose() } catch (err) {}
          }
          if (mountEl.parentNode) mountEl.parentNode.removeChild(mountEl)
        }
      }, [])

      return React.createElement('div', {
        ref: ref,
        style: { position: 'fixed', left: 0, top: 0, width: 0, height: 0, overflow: 'visible', pointerEvents: 'none' },
      })
    }

    var SettingsSection = makeSettingsSection(React)

    function bindActiveSessionContext(scope) {
      var sessions = scope && scope.sessions
      if (!sessions || !sessions.list || typeof sessions.list.getSnapshot !== 'function') return
      var activeId = null
      var activeTitle = ''
      var unsubFace = null

      function clearFace() {
        if (typeof unsubFace === 'function') {
          try { unsubFace() } catch (err) {}
        }
        unsubFace = null
      }

      function readFace(sid, face) {
        var pressure = null
        try { pressure = face.getSnapshot() } catch (err) { pressure = null }
        var occ = calcContextOccupancy(pressure)
        contextSource.emit({
          sessionId: sid,
          title: activeTitle,
          percent: occ ? occ.percent : null,
          usedTokens: occ ? occ.usedTokens : null,
          contextWindow: occ ? occ.contextWindow : null,
        })
      }

      function syncCurrent() {
        var snap = null
        try { snap = sessions.list.getSnapshot() } catch (err) { snap = null }
        // 快照里没有 current：正在跑的优先，否则取 updatedAt 最新的会话
        var sid = pickActiveSessionId(snap)
        var row = sid && snap && snap.byId ? snap.byId[sid] : null
        var title = row && typeof row.title === 'string' ? row.title.trim() : ''
        if (sid === activeId && title === activeTitle && (sid === null || unsubFace !== null)) return
        clearFace()
        activeId = sid
        activeTitle = title
        if (!sid) {
          contextSource.emit({ sessionId: null, percent: null, usedTokens: null, contextWindow: null })
          return
        }
        var binding = null
        try {
          binding = typeof sessions.binding === 'function' ? sessions.binding(sid) : null
        } catch (err) { binding = null }
        var session = binding && binding.session
        var projections = session && session.projections
        var face = projections && typeof projections.faceOf === 'function' ? projections.faceOf('contextPressure') : null
        if (!face || typeof face.getSnapshot !== 'function') {
          // 退路：列表行里已经带了这层投影的最新值
          var pv = row && row.projectionValues
          var occ = calcContextOccupancy(pv && pv.contextPressure)
          contextSource.emit({
            sessionId: sid,
            title: activeTitle,
            percent: occ ? occ.percent : null,
            usedTokens: occ ? occ.usedTokens : null,
            contextWindow: occ ? occ.contextWindow : null,
          })
          return
        }
        if (typeof face.subscribe === 'function') {
          unsubFace = face.subscribe(function () { readFace(sid, face) })
        }
        readFace(sid, face)
      }

      var unsubList = typeof sessions.list.subscribe === 'function' ? sessions.list.subscribe(syncCurrent) : null
      syncCurrent()

      if (typeof scope.effect === 'function') {
        scope.effect(function () {
          return function () {
            clearFace()
            if (typeof unsubList === 'function') {
              try { unsubList() } catch (err) {}
            }
          }
        })
      }
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('shell.overlay', function () {
          return ctx.slots.register({
            name: 'shell.overlay',
            id: 'dsh-fam-pet',
            order: 100,
          }, PetLayer)
        })
        ctx.slots.inject('settings.section', function () {
          return ctx.slots.register({
            name: 'settings.section',
            id: 'dsh-fam-pet',
            order: 50,
            label: '梵·醺儿',
          }, SettingsSection)
        })
        if (typeof ctx.inject === 'function') {
          ctx.inject(['sessions'], bindActiveSessionContext)
        }
      },
    }
  }
}

window.__ModuleLoader__.load({
  id: 'dsh-fam-pet',
  factory: makeFactory(),
})
