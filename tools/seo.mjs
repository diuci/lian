#!/usr/bin/env node
// 生成/校验游戏首页的完整静态 HTML、robots 与 sitemap。
// Vue 挂载会替换 #app；静态正文让无 JS 爬虫与社交预览也能读到真实说明。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderMeta, renderRobots, renderSitemap } from '../vendor/diuci-core/render/seo.mjs'
import { renderFooter, renderHeader, renderTabBar } from '../vendor/diuci-core/render/static.mjs'
import { THEME_BOOTSTRAP } from '../vendor/diuci-core/runtime/theme.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/check-ui.config.json'), 'utf8'))
const seo = cfg.seo
const origin = new URL(seo.canonical).origin
const META_START = '<!-- DIUCI_META_START -->'
const META_END = '<!-- DIUCI_META_END -->'
const BODY_START = '<!-- DIUCI_BODY_START -->'
const BODY_END = '<!-- DIUCI_BODY_END -->'
const jsonLd = [
  { '@context': 'https://schema.org', '@type': 'WebSite', name: '丢词夺理', url: origin + '/' },
  { '@context': 'https://schema.org', '@type': seo.schemaType, name: seo.title.split(' · ')[0], description: seo.description, url: seo.canonical, applicationCategory: 'Game', operatingSystem: 'Any', offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' } },
]
const meta = `${META_START}\n<meta name="theme-color" content="#f4ede0" id="metaTheme">\n${renderMeta({ title: seo.title, description: seo.description, canonical: seo.canonical, image: seo.image || '', type: 'website', jsonLd })}\n<script>${THEME_BOOTSTRAP}</script>\n${META_END}`
const body = `${BODY_START}\n${renderHeader({ currentSite: cfg.currentSite })}\n${seo.bodyHtml}\n${renderFooter({ currentSite: cfg.currentSite, leftHtml: '<a href="https://diuci.com/">丢词夺理 diuci.com</a> · 注释 CC BY 4.0 · 代码 MIT' })}\n${renderTabBar({ currentSite: cfg.currentSite })}\n${BODY_END}`.replace(/[ \t]+$/gm, '')
const robots = renderRobots({ origin })
const sitemap = renderSitemap(seo.urls.map(loc => ({ loc: new URL(loc).href })))
function replaceBlock(html, start, end, value) {
  const a = html.indexOf(start)
  const b = html.indexOf(end, a + start.length)
  if (a >= 0 && b >= 0) return html.slice(0, a) + value + html.slice(b + end.length)
  return html
}
export function renderHtml(html) {
  html = replaceBlock(html, META_START, META_END, meta)
  html = replaceBlock(html, BODY_START, BODY_END, body)
  html = html.replace('<!-- DIUCI_META -->', meta).replace('<!-- DIUCI_BODY -->', body)
  return html
}
function write() {
  for (const rel of cfg.html) {
    const file = path.join(ROOT, rel)
    fs.writeFileSync(file, renderHtml(fs.readFileSync(file, 'utf8')))
  }
  fs.mkdirSync(path.join(ROOT, cfg.publicDir), { recursive: true })
  fs.writeFileSync(path.join(ROOT, cfg.publicDir, 'robots.txt'), robots)
  fs.writeFileSync(path.join(ROOT, cfg.publicDir, 'sitemap.xml'), sitemap)
  console.log('[ok] SEO 静态模板、robots、sitemap 已生成')
}
function htmlProblems(html, label) {
  const problems = []
  for (const needle of [`<title>${seo.title}</title>`, `rel="canonical" href="${seo.canonical}"`, 'property="og:title"', 'application/ld+json', THEME_BOOTSTRAP, '<h1', 'dc-nav-links', 'dc-foot', 'dc-tabbar']) {
    if (!html.includes(needle)) problems.push(label + ' 缺少 ' + needle.slice(0, 60))
  }
  const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, '')
  if (text.length < 200) problems.push(label + ' 静态正文过短，疑似空壳')
  if (/moon\.diuci\.com|ink\.diuci\.com|月冕|大作战/.test(html)) problems.push(label + ' 包含已排除站点')
  if (html.includes('<!-- DIUCI_META -->') || html.includes('<!-- DIUCI_BODY -->')) problems.push(label + ' 仍有未注入占位符')
  return problems
}
function check() {
  const problems = []
  for (const rel of cfg.html) problems.push(...htmlProblems(fs.readFileSync(path.join(ROOT, rel), 'utf8'), rel))
  const dist = path.join(ROOT, cfg.dist)
  problems.push(...htmlProblems(fs.readFileSync(path.join(dist, 'index.html'), 'utf8'), cfg.dist + '/index.html'))
  for (const rel of ['robots.txt', 'sitemap.xml']) {
    const source = path.join(ROOT, cfg.publicDir, rel)
    const built = path.join(dist, rel)
    if (!fs.existsSync(source) || !fs.existsSync(built)) problems.push('缺少 SEO 产物 ' + rel)
    else if (fs.readFileSync(source, 'utf8') !== fs.readFileSync(built, 'utf8')) problems.push(rel + ' 源码与产物不一致')
  }
  if (cfg.shell === 'vitepress') {
    const book = path.join(dist, 'book/index.html')
    if (!fs.existsSync(book)) problems.push('缺少 VitePress /book/ 首页')
    else {
      const html = fs.readFileSync(book, 'utf8')
      for (const needle of ['rel="canonical" href="https://zimi.diuci.com/book/"', 'application/ld+json', '<h1', 'dc-tabbar']) if (!html.includes(needle)) problems.push('VitePress 首页缺少 ' + needle)
    }
    if (!fs.existsSync(path.join(dist, 'book/sitemap.xml'))) problems.push('缺少 VitePress book/sitemap.xml')
  }
  if (problems.length) throw new Error(problems.join('\n'))
  console.log('[ok] check-seo：完整静态首页、meta/JSON-LD、robots、sitemap 均通过')
}
function selftest() {
  const sample = '<html><head><!-- DIUCI_META --></head><body><div id="app"><!-- DIUCI_BODY --></div></body></html>'
  const once = renderHtml(sample)
  if (!once.includes('<h1') || !once.includes('application/ld+json') || renderHtml(once) !== once) throw new Error('SEO 模板注入不是完整且幂等的')
  if (htmlProblems(once, 'fixture').length) throw new Error('完整静态首页被误报')
  if (!htmlProblems('<div id="app"></div>', 'empty').length) throw new Error('空壳首页没抓到')
  console.log('[ok] seo --selftest：完整正文注入与空壳拦截通过')
}
if (process.argv.includes('--selftest')) {
  try { selftest() } catch (error) { console.error('[seo] ' + error.message); process.exitCode = 1 }
} else if (process.argv.includes('--check')) {
  try { check() } catch (error) { console.error('[check-seo] ' + error.message); process.exitCode = 1 }
} else write()
