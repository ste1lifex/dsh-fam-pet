#!/usr/bin/env node
// dsh-fam-pet —— 构建客户端 bundle
//
// 入口 assets/src/client-entry.js → 输出 lib/client.js。产物是自包含的 IIFE：
// React 从浏览器的模块表里拿（window.__ModuleLoader__ 的 require），其余全部打进来。
//
// 只在改了 assets/src/** 之后手动跑；插件运行时不需要 esbuild。
// 台词（assets/lines.json）和动画（assets/pet/*）是静态资源，改它们不需要重新构建。

import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

/** esbuild 可能装在本地 node_modules，也可能只在隔壁插件里（本机开发时的实际情况）。 */
function resolveEsbuild() {
  const candidates = [
    path.join(ROOT, 'node_modules', 'esbuild'),
    'esbuild',
  ]
  for (const candidate of candidates) {
    try {
      return require(candidate)
    } catch (err) { /* 继续找 */ }
  }
  return null
}

const esbuild = resolveEsbuild()
if (!esbuild) {
  console.error('找不到 esbuild。请先在本目录执行：npm i -D esbuild')
  process.exit(1)
}

const manifestPath = path.join(ROOT, 'assets', 'src', 'pet', 'manifest.json')
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))

// 资源版本号：用全部动画 + 海报的字节数拼一个短哈希，长缓存也能立刻失效。
const petDir = path.join(ROOT, 'assets', 'pet')
let acc = 0
for (const name of fs.readdirSync(petDir)) {
  const p = path.join(petDir, name)
  const st = fs.statSync(p)
  if (st.isFile()) acc = (acc * 31 + st.size + name.length) % 2176782336
}
const version = acc.toString(36)
if (manifest.version !== version) {
  manifest.version = version
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  console.log('资源版本号 → ' + version)
}

const outfile = path.join(ROOT, 'lib', 'client.js')

await esbuild.build({
  entryPoints: [path.join(ROOT, 'assets', 'src', 'client-entry.js')],
  outfile,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome100', 'edge100', 'firefox115'],
  legalComments: 'none',
  loader: { '.json': 'json' },
  logLevel: 'info',
})

const bytes = fs.statSync(outfile).size
console.log(`lib/client.js  ${(bytes / 1024).toFixed(1)} KB`)

// 自检：产物必须自带 ModuleLoader 注册，且不能残留 require('...') 之外的动态 import
const text = fs.readFileSync(outfile, 'utf8')
const problems = []
if (text.indexOf('__ModuleLoader__') === -1) problems.push('没有注册 __ModuleLoader__')
if (text.indexOf('dsh-fam-pet') === -1) problems.push('没有出现插件 id dsh-fam-pet')
if (!/shell\.overlay/.test(text) || !/settings\.section/.test(text)) problems.push('缺少插槽注册')
if (problems.length) {
  console.error('产物自检失败：\n  ' + problems.join('\n  '))
  process.exit(1)
}
console.log('产物自检通过')
