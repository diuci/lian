#!/usr/bin/env node
// 站点业务 UI 闸门：核心七站契约由 check-core 负责，这里只查本地接入与业务按钮。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/check-ui.config.json'), 'utf8'))
const tokens = fs.readFileSync(path.join(ROOT, 'vendor/diuci-core/styles/tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const tokenNames = [...tokens.matchAll(/(--[A-Za-z0-9-]+)\s*:/g)].map(match => match[1])
const rels = [...new Set([...cfg.css, ...cfg.appFiles, ...cfg.html])]
const docs = Object.fromEntries(rels.map(rel => [rel, fs.readFileSync(path.join(ROOT, rel), 'utf8')]))

export function uiProblems(config, files, names) {
  const problems = []
  for (const rel of config.appFiles) {
    const text = files[rel] || ''
    if (/(?:from\s*|import\s*)['"][^'"]*\bcore\/(?:parks|tabbar|theme|chrome)/.test(text)) problems.push(rel + ' 仍消费旧 core 外壳')
    if (/(?:from\s*|import\s*)['"](?:\.\/|~\/)styles\/tokens\.css|theme\/tokens\.css/.test(text)) problems.push(rel + ' 仍消费旧 tokens 副本')
    if (/moon\.diuci\.com|ink\.diuci\.com|月冕|大作战/.test(text)) problems.push(rel + ' 包含已排除站点')
    for (const match of text.matchAll(/<a\b[^>]*>/gi)) {
      const href = (match[0].match(/href\s*=\s*["']([^"']*)["']/i) || [])[1] || ''
      if (/target\s*=\s*["']?_blank/i.test(match[0]) && (/^\//.test(href) || /diuci\.com/.test(href))) problems.push(rel + ' 站内链接不允许新窗口')
    }
  }
  for (const rel of config.css) {
    const text = (files[rel] || '').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const name of names) if (new RegExp(name + '\\s*:').test(text)) problems.push(rel + ' 重复定义核心令牌 ' + name)
  }
  for (const item of config.required) {
    const text = files[item.file] || ''
    for (const needle of item.needles) if (!text.includes(needle)) problems.push(item.file + ' 缺少接入/业务特征：' + needle)
  }
  if (config.shell === 'vitepress') {
    const text = files['site/.vitepress/config.mts'] || ''
    if (!text.includes("const base = '/book/'")) problems.push('VitePress base 必须保持 /book/')
    if (!text.includes('transformPageData') || !text.includes('sitemap')) problems.push('VitePress 缺每页 SEO 或 sitemap')
  }
  return problems
}
function selftest() {
  const problems = uiProblems(cfg, docs, tokenNames)
  if (problems.length) throw new Error('好例被误报：' + problems.join('；'))
  const mutations = [
    ['旧 core 消费', (files) => { files[cfg.appFiles[0]] += "\nimport '../core/theme.mjs'" }, /旧 core/],
    ['旧 tokens 消费', (files) => { files[cfg.appFiles[0]] += "\nimport './styles/tokens.css'" }, /旧 tokens/],
    ['排除站点回流', (files) => { files[cfg.appFiles[0]] += '\n<a href="https://moon.diuci.com/">月冕</a>' }, /排除站点/],
    ['重复令牌', (files) => { files[cfg.css[0]] += '\n:root{--paper:#fff}' }, /重复定义/],
    ['业务按钮丢失', (files) => { files[cfg.required[0].file] = files[cfg.required[0].file].replaceAll(cfg.required[0].needles[0], '') }, /缺少接入/],
  ]
  for (const [label, mutate, expected] of mutations) {
    const copy = { ...docs }
    mutate(copy)
    if (!uiProblems(cfg, copy, tokenNames).some(item => expected.test(item))) throw new Error('坏例没抓到：' + label)
  }
  console.log('[ok] check-ui --selftest：本地接入与业务护栏坏例全部抓到')
}
if (process.argv.includes('--selftest')) {
  try { selftest() } catch (error) { console.error('[check-ui] ' + error.message); process.exitCode = 1 }
} else {
  const problems = uiProblems(cfg, docs, tokenNames)
  if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1 }
  else console.log('[ok] check-ui：核心外壳接入、业务按钮与七站边界通过')
}
