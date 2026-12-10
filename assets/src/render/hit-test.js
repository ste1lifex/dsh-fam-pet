// dsh-fam-pet —— 命中区
//
// 桌宠是「角色 + 大把透明像素」，整块矩形都可点会很难用：想点旁边的对话就点到她身上。
// 所以启动时把海报图缩到 64 列的小画布，读出 alpha 直接当命中掩码 ——
// 素材本身就是她，掩码自动贴合头发丝和角，不用手画多边形。
//
// 读不到（图挂了 / 跨域）就退化成整块矩形可点，功能不丢。

import { warn } from '../core/env.js'

const COLS = 64

export function buildHitMask(url) {
  return new Promise(function (resolve) {
    const img = new Image()
    img.decoding = 'async'
    img.onload = function () {
      try {
        const cols = COLS
        const rows = Math.max(8, Math.round(cols * (img.naturalHeight / Math.max(1, img.naturalWidth))))
        const canvas = document.createElement('canvas')
        canvas.width = cols
        canvas.height = rows
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.clearRect(0, 0, cols, rows)
        ctx.drawImage(img, 0, 0, cols, rows)
        const data = ctx.getImageData(0, 0, cols, rows).data
        let mask = new Uint8Array(cols * rows)
        for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] > 40 ? 1 : 0
        // 膨一格：细发丝也能抓得住
        const grown = new Uint8Array(mask)
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            if (!mask[y * cols + x]) continue
            if (x > 0) grown[y * cols + x - 1] = 1
            if (x < cols - 1) grown[y * cols + x + 1] = 1
            if (y > 0) grown[(y - 1) * cols + x] = 1
            if (y < rows - 1) grown[(y + 1) * cols + x] = 1
          }
        }
        mask = grown
        let count = 0
        for (let i = 0; i < mask.length; i++) count += mask[i]
        resolve({
          cols,
          rows,
          coverage: count / mask.length,
          hit: function (nx, ny) {
            if (!(nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1)) return false
            const x = Math.min(cols - 1, Math.floor(nx * cols))
            const y = Math.min(rows - 1, Math.floor(ny * rows))
            return mask[y * cols + x] === 1
          },
        })
      } catch (err) {
        warn('命中区构建失败，退化整块矩形', err)
        resolve(rectMask())
      }
    }
    img.onerror = function () {
      warn('命中区素材缺失，退化整块矩形：' + url)
      resolve(rectMask())
    }
    img.src = url
  })
}

function rectMask() {
  return { cols: 1, rows: 1, coverage: 1, hit: function () { return true } }
}
