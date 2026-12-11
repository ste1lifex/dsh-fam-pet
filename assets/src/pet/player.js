// dsh-fam-pet —— 角色播放器（双缓冲 <video> 交叉淡化）
//
// 桌宠的每一段动作都是 VP9-alpha 的 WebM。切换动作时不能直接改同一个 <video> 的 src
// （会闪一帧黑），所以用两层 video 轮换：新的那层先加载、开播，再让两层透明度互换，
// 过渡期间看到的始终是一张连续的画。
//
// 另外：页面切到后台时暂停（省电），回到前台时恢复；视频解不出来时回落到静态海报。

import { log, warn } from '../core/env.js'

const FADE_MS = 110

export function createPlayer(opts) {
  const stage = opts.stage
  const manifest = opts.manifest
  const baseUrl = opts.baseUrl
  const version = opts.version || '1'
  const onEnd = opts.onEnd || function () {}
  const onFail = opts.onFail || function () {}

  const posterUrl = baseUrl + (manifest.poster || 'poster.png') + '?v=' + version
  let poster = null
  let failed = false

  function makeVideo() {
    const v = document.createElement('video')
    v.muted = true
    v.loop = false
    v.autoplay = false
    v.playsInline = true
    v.setAttribute('playsinline', '')
    v.setAttribute('muted', '')
    v.setAttribute('disablepictureinpicture', '')
    v.draggable = false
    v.style.cssText = [
      'position:absolute', 'left:0', 'top:0', 'width:100%', 'height:100%',
      'object-fit:contain', 'opacity:0', 'transition:opacity ' + FADE_MS + 'ms linear',
      'pointer-events:none', 'user-select:none', 'background:transparent',
      'will-change:opacity',
    ].join(';')
    v.addEventListener('error', function () {
      // 加载失败：先把海报露出来当兜底（只告警一次，避免刷屏）
      if (poster) poster.style.opacity = '1'
      if (failed) return
      failed = true
      warn('角色动画加载失败，回落到静态海报', v.currentSrc || v.src)
      onFail(v.currentSrc || v.src)
    })
    return v
  }

  // 海报垫在最底下：视频还没解出来、或者加载失败时，至少能看见她。
  poster = document.createElement('img')
  poster.alt = ''
  poster.draggable = false
  poster.src = posterUrl
  poster.style.cssText = [
    'position:absolute', 'left:0', 'top:0', 'width:100%', 'height:100%',
    'object-fit:contain', 'opacity:1', 'pointer-events:none', 'user-select:none',
    'transition:opacity .2s linear',
  ].join(';')
  poster.addEventListener('error', function () { warn('静态海报缺失', posterUrl) })
  stage.appendChild(poster)

  const videos = [makeVideo(), makeVideo()]
  for (const v of videos) stage.appendChild(v)

  let front = 0        // 当前可见的那一层
  let swapSeq = 0      // 换层令牌：连点/快速切动作时作废过期的换层
  let currentName = null
  let currentLoop = false
  let paused = false

  function urlOf(clip) {
    return baseUrl + clip.file + '?v=' + version
  }

  function show() {
    if (!poster) return
    poster.style.opacity = '0'
  }

  function play(name, options) {
    const clip = manifest.clips[name]
    if (!clip) {
      warn('未知动作 ' + name)
      return false
    }
    const loop = options && options.loop !== undefined ? options.loop : clip.loop
    // 同一段还在播：单次动作从头再来一遍（点击反馈要即时），循环动作不动。
    if (name === currentName) {
      if (!loop) {
        const v = videos[front]
        try { v.currentTime = 0 } catch (err) {}
        currentLoop = false
        const p = v.play()
        if (p && p.catch) p.catch(function () {})
        return true
      }
      return false
    }

    const back = 1 - front
    const incoming = videos[back]
    const outgoing = videos[front]
    const seq = ++swapSeq
    currentName = name
    currentLoop = !!loop

    incoming.loop = !!loop
    // A→B→A 这种来回切：这一层已经加载过同一支片段就直接复用，不再重新拉流/解码。
    const url = urlOf(clip)
    const reused = incoming.dataset.srcUrl === url && incoming.readyState >= 2
    if (!reused) {
      // 新层在拿到画面之前保持透明：旧层再多露一会儿，绝不出现「两层都透明」的空屏
      incoming.style.opacity = '0'
      incoming.src = url
      incoming.dataset.srcUrl = url
    }
    try { incoming.currentTime = 0 } catch (err) {}
    const starting = incoming.play()
    if (starting && starting.catch) {
      starting.catch(function (err) {
        // 切动作时上一次 play() 被 pause() 打断是正常现象（AbortError），不用报
        const name = String((err && err.name) || '')
        if (name === 'AbortError') return
        warn('播放被拒：' + name + ' ' + String((err && err.message) || err))
      })
    }

    // 真正换层：新层有画面了才把旧层淡出。
    function swap() {
      if (seq !== swapSeq) return // 已经有更新的切换，这次作废
      incoming.style.opacity = '1'
      outgoing.style.opacity = '0'
      front = back
      show()
      // 淡出结束后把旧的那层停掉，避免两条流同时解码。
      const old = outgoing
      setTimeout(function () {
        if (old !== videos[front]) {
          try { old.pause() } catch (err) {}
        }
      }, FADE_MS + 40)
    }

    if (incoming.readyState >= 2) {
      // 已缓存过、立刻就有画面
      swap()
    } else {
      let settled = false
      const settle = function () {
        if (settled) return
        settled = true
        incoming.removeEventListener('loadeddata', settle)
        incoming.removeEventListener('error', aborted)
        swap()
      }
      const aborted = function () {
        // 加载失败：保留旧层画面，别把屏切空（海报由 error 监听兜底露出）
        if (settled) return
        settled = true
        incoming.removeEventListener('loadeddata', settle)
        incoming.removeEventListener('error', aborted)
      }
      incoming.addEventListener('loadeddata', settle)
      incoming.addEventListener('error', aborted)
      // 兜底：600ms 还没解出画面也照切，宁可短暂空白也不能一直停在旧画面上
      setTimeout(settle, 600)
    }

    log('动作 → ' + name + (loop ? '（循环）' : ''))
    return true
  }

  for (const v of videos) {
    v.addEventListener('ended', function () {
      // 只有当前可见层的结束才通知状态机
      if (v !== videos[front]) return
      if (currentLoop) return
      onEnd(currentName)
    })
  }

  function setRate(rate) {
    for (const v of videos) {
      try { v.playbackRate = rate } catch (err) {}
    }
  }

  function pause() {
    paused = true
    for (const v of videos) {
      try { v.pause() } catch (err) {}
    }
  }

  function resume() {
    paused = false
    if (!currentName) return
    const v = videos[front]
    const p = v.play()
    if (p && p.catch) p.catch(function () {})
  }

  function dispose() {
    for (const v of videos) {
      try { v.pause(); v.removeAttribute('src'); v.load() } catch (err) {}
      if (v.parentNode) v.parentNode.removeChild(v)
    }
    if (poster && poster.parentNode) poster.parentNode.removeChild(poster)
  }

  return {
    play,
    pause,
    resume,
    setRate,
    dispose,
    get name() { return currentName },
    get isPaused() { return paused },
    get isLooping() { return currentLoop },
    get video() { return videos[front] },
  }
}
