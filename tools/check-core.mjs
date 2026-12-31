#!/usr/bin/env node
// 本地 vendor 哈希 + 统一核心八站契约。锁文件由 ../diuci-core/tools/sync.mjs 生成。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { renderFooter, renderHeader, renderTabBar } from '../vendor/diuci-core/render/static.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const IDS = ['home', 'k12', 'ciju', 'jiagu', 'lian', 'zimi', 'handle', 'play']
const sha256 = file => {
  let buf = fs.readFileSync(file)
  // 文本按 LF 规范化后哈希：Windows 工作区 CRLF 与 Linux CI / Git 远端 LF 必须得到同一摘要
  if (!buf.includes(0)) {
    const text = buf.toString('utf8')
    if (text.includes('\r\n')) buf = Buffer.from(text.replace(/\r\n/g, '\n'), 'utf8')
  }
  return crypto.createHash('sha256').update(buf).digest('hex')
}
function walk(dir) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(full) : [full]
  })
}
export function lockProblems(lock, files) {
  const problems = []
  for (const [rel, hash] of Object.entries(lock.files || {})) {
    if (!(rel in files)) problems.push('缺少 vendor/diuci-core/' + rel)
    else if (files[rel] !== hash) problems.push('vendor/diuci-core/' + rel + ' 哈希不一致')
  }
  for (const rel of Object.keys(files)) if (!(rel in (lock.files || {}))) problems.push('vendor/diuci-core/' + rel + ' 是多余文件')
  return problems
}
export function sitesProblems(sites) {
  const problems = []
  if (JSON.stringify(sites.map(site => site.id)) !== JSON.stringify(IDS)) problems.push('统一核心必须恰好包含按序排列的八站')
  const ciju = sites.find(site => site.id === 'ciju')
  if (ciju?.label !== '积累馆' || ciju?.shortLabel !== '积累馆') problems.push('顶栏/底栏积累馆标签不符合定稿')
  if (/moon\.diuci|inkwave|ink\.diuci/i.test(JSON.stringify(sites))) problems.push('统一核心包含已排除站点')
  return problems
}
function run() {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/check-ui.config.json'), 'utf8'))
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'diuci-core.lock.json'), 'utf8'))
  const vendor = path.join(ROOT, 'vendor/diuci-core')
  const files = Object.fromEntries(walk(vendor).map(file => [path.relative(vendor, file).split(path.sep).join('/'), sha256(file)]))
  const problems = lockProblems(lock, files)
  const core = JSON.parse(fs.readFileSync(path.join(vendor, 'config/sites.json'), 'utf8'))
  problems.push(...sitesProblems(core.sites))
  for (const render of [renderHeader, renderFooter, renderTabBar]) {
    const html = render({ currentSite: cfg.currentSite })
    if (render === renderTabBar) {
      if (!html.includes('aria-current="page"')) problems.push('移动底栏未标记当前支柱')
    } else if (!html.includes(core.sites.find(site => site.id === cfg.currentSite).href)) problems.push('核心组件未标记本站链接')
    if (/月冕|大作战/.test(html)) problems.push('核心组件包含已排除站点')
  }
  const source = cfg.appFiles.map(rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')).join('\n')
  if (!source.includes('vendor/diuci-core/')) problems.push('站点源码没有消费 vendor/diuci-core')
  if (cfg.shell === 'spa') {
    for (const name of ['SiteHeader', 'SiteFooter', 'MobileTabBar']) {
      if (!source.includes(`vendor/diuci-core/components/${name}.vue`)) problems.push('缺少核心组件 ' + name)
    }
    if ((source.match(new RegExp(`current-site=["']${cfg.currentSite}["']`, 'g')) || []).length < 2) problems.push('顶栏与底栏未指定 currentSite=' + cfg.currentSite)
  }
  for (const rel of cfg.html) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    // 结构契约而非逐字比对：源 HTML 内联的引导脚本是手抄副本，核心升级后可能短暂过期；
    // 只要六要素齐全（IIFE、cookie 域、主题键、系统偏好、secure、data-theme）即合规。
    // 副本刷新用 diuci-core/tools/sync-bootstrap.mjs。
    if (!html.includes('(function ()')) problems.push(rel + ' 主题引导缺少 IIFE 结构')
    if (!html.includes('domain=.diuci.com')) problems.push(rel + ' 主题 cookie 域必须是 .diuci.com')
    if (!html.includes("'dc-theme'")) problems.push(rel + ' 主题键必须是 dc-theme')
    if (!html.includes('matchMedia')) problems.push(rel + ' 主题引导缺少系统偏好判定（暗色用户会闪白）')
    if (!html.includes(';secure')) problems.push(rel + ' 主题 cookie 缺少 secure 标志')
    if (!html.includes('data-theme')) problems.push(rel + ' 主题引导缺少 data-theme 挂载')
  }
  if (problems.length) throw new Error(problems.join('\n'))
  console.log(`[ok] check-core：${lock.version} vendor 哈希一致，八站/组件/主题契约通过`)
}
function selftest() {
  const files = { 'a.mjs': 'a'.repeat(64) }
  const lock = { files: { 'a.mjs': 'a'.repeat(64) } }
  const problems = []
  if (lockProblems(lock, files).length) problems.push('好锁被误报')
  if (!lockProblems(lock, { 'a.mjs': 'b'.repeat(64) }).length) problems.push('哈希篡改没抓到')
  if (!lockProblems(lock, { ...files, 'extra.mjs': 'x' }).length) problems.push('多余 vendor 文件没抓到')
  const sites = JSON.parse(fs.readFileSync(new URL('../vendor/diuci-core/config/sites.json', import.meta.url), 'utf8')).sites
  if (sitesProblems(sites).length) problems.push('八站好例被误报')
  if (!sitesProblems(sites.map(site => site.id === 'ciju' ? { ...site, shortLabel: '词句' } : site)).length) problems.push('移动标签错误没抓到')
  if (!sitesProblems([...sites, { id: 'moon' }]).length) problems.push('月冕回流没抓到')
  if (problems.length) throw new Error(problems.join('\n'))
  console.log('[ok] check-core --selftest：哈希与八站契约坏例全部抓到')
}
if (process.argv.includes('--selftest')) selftest()
else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { run() } catch (error) { console.error('[check-core] ' + error.message); process.exitCode = 1 }
}

