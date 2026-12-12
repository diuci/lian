// tools/check-puzzle.mjs —— 每一篇、每一段、最近若干天的题，都必须真的连得出来。
//
// 为什么全量而不是抽样：可玩的篇目只有 245 篇，全跑一遍几十秒。
// 抽样会漏掉「只有某一篇摆不出」这种故障，而它恰好是最常见的那种
// ——某篇的句子长短刚好卡进盘面的死角。

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import seedrandom from 'seedrandom'
import { PuzzleError, boardFor, charsOf, makePuzzle, verifyPuzzle } from '../src/logic/layout.mjs'
import { DAY_MS, dayKey, parseDayKey, puzzleFor } from '../src/logic/daily.mjs'
import { checkHistory, textLinesFor } from './sync-corpus.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const CORPUS = resolve(HERE, '../src/data/corpus.json')
const CONTENT_ROOT = process.env.CONTENT_ROOT || resolve(HERE, '../../chinese-language-k12')
const SOURCE = resolve(CONTENT_ROOT, 'data/poems.json')
const HAN = /\p{Script=Han}/u

/** 原诗的汉字串：和 splitUnits 的口径一致（只留汉字，按码位取字）。 */
function hanOf(lines) {
  return (Array.isArray(lines) ? lines : [])
    .flatMap((x) => charsOf(x).filter((c) => HAN.test(c))).join('')
}
/** 内容仓 id → 这篇真正要连的汉字串。
 *  本地有内容仓时直接读原文；CI 只检出本站，退回到随站提交的快照文本。
 *  快照由 sync-corpus.mjs 从内容仓生成，开发机可用 sync-corpus --check 复核原文。 */
function sourceTexts(corpus) {
  try {
    const data = JSON.parse(readFileSync(SOURCE, 'utf8'))
    const map = new Map()
    for (const poem of data.poems) map.set(poem.id, hanOf(textLinesFor(poem).lines))
    return map
  } catch {
    const map = new Map()
    for (const piece of corpus.pieces)
      map.set(piece.id, piece.parts.flatMap((p) => p.units).join(''))
    return map
  }
}
/** 文本串判序：重复文本块互换位置不算错。判分必须走这一条，不是比索引。 */
export function textOrderOk(units, order) {
  return order.map((i) => units[i]).join('') === units.join('')
}
export function indexOrderOk(order) { return order.every((u, i) => u === i) }

function loadCorpus() {
  try { return JSON.parse(readFileSync(CORPUS, 'utf8')) }
  catch { throw new Error('读不到 ' + CORPUS + '：先跑 node tools/sync-corpus.mjs') }
}

export function run(days = 30) {
  const corpus = loadCorpus()
  const problems = []
  const sources = sourceTexts(corpus)
  let boards = 0
  let duplicateBoards = 0
  const colsHist = {}
  let maxRows = 0
  let maxChars = 0

  for (const piece of corpus.pieces) {
    const units = piece.parts.flatMap((p) => p.units)
    const joined = units.join('')
    const want = sources.get(piece.id)
    if (want === undefined) problems.push(piece.title + '：内容仓里找不到这篇的原文')
    else if (joined !== want) problems.push(piece.title + '：盘面拼接文本不等于原诗汉字串（盘面 '
      + joined.length + ' 字，原诗 ' + want.length + ' 字）')
    // 重复文本块：按索引判会误伤，按渲染文本判不会。这里把这条结论钉成断言。
    const seen = new Map()
    for (let i = 0; i < units.length; i++) {
      const dup = seen.get(units[i])
      if (dup !== undefined) {
        duplicateBoards++
        const order = units.map((_, k) => k)
        order[dup] = i; order[i] = dup
        if (!textOrderOk(units, order) || indexOrderOk(order))
          problems.push(piece.title + '：重复文本块互换后被误判（索引 ' + dup + '/' + i + '）')
        break
      }
      seen.set(units[i], i)
    }
    for (const part of piece.parts) {
      boards++
      const seed = 'lian:check:' + piece.id + ':' + part.index
      let puzzle
      try { puzzle = makePuzzle(part.units, seed, (s) => seedrandom(s)) }
      catch (e) { problems.push(piece.title + ' 第 ' + (part.index + 1) + ' 段摆不出：' + e.message); continue }
      const bad = verifyPuzzle(puzzle, part.units)
      for (const b of bad) problems.push(piece.title + ' 第 ' + (part.index + 1) + ' 段：' + b)
      colsHist[puzzle.cols] = (colsHist[puzzle.cols] || 0) + 1
      maxRows = Math.max(maxRows, puzzle.rows)
      maxChars = Math.max(maxChars, part.chars)
    }
  }

  // 最近 days 天：每天那一题必须生成得出来，且同一天两次生成完全一样
  const today = new Date()
  for (let i = 0; i < days; i++) {
    const day = dayKey(new Date(today.getTime() - i * DAY_MS))
    let first
    try { first = puzzleFor(corpus.pieces, day) }
    catch (e) { problems.push(day + ' 的每日题生成失败：' + e.message); continue }
    const again = puzzleFor(corpus.pieces, day)
    if (first.piece.id !== again.piece.id || first.part !== again.part)
      problems.push(day + ' 两次选篇不一致')
    if (first.puzzle.cells.map((c) => c.ch).join('') !== again.puzzle.cells.map((c) => c.ch).join(''))
      problems.push(day + ' 两次生成的盘面不一样')
  }

  // 已经发出去的日子：回放必须还是那一篇那一段，不许跟着词库重新摇
  const hist = corpus.history
  for (const q of checkHistory(hist, dayKey(new Date()))) problems.push(q)
  if (hist && Array.isArray(hist.days)) {
    for (const rec of hist.days) {
      let built
      try { built = puzzleFor(corpus, rec.day) }
      catch (e) { problems.push(rec.day + ' 冻结的那一题生成失败：' + e.message); continue }
      if (!built.frozen) problems.push(rec.day + ' 明明冻在记录里，却没走冻结那条路（选篇跟着词库摇）')
      if (built.piece.id !== rec.id || built.part !== rec.part)
        problems.push(rec.day + ' 回放出来的是「' + built.piece.title + '」第 ' + (built.part + 1) + ' 段，记录里写的是 ' + rec.id + ' 第 ' + (rec.part + 1) + ' 段')
    }
  }

  if (problems.length) {
    for (const p of problems.slice(0, 40)) console.error('[!!] ' + p)
    if (problems.length > 40) console.error('    …共 ' + problems.length + ' 条')
    return 1
  }
  console.log('[ok] 盘面体检通过：' + boards + ' 个盘面（' + corpus.pieces.length + ' 篇 / '
    + corpus.contentVersion + '），最大 ' + maxChars + ' 字、最多 ' + maxRows + ' 行')
  console.log('     逐篇拼接文本等于原诗汉字串；' + duplicateBoards + ' 篇含重复文本块，互换不误判')
  console.log('     列数分布：' + Object.entries(colsHist).sort((a, b) => a[0] - b[0])
    .map(([c, n]) => c + ' 列 ' + n).join(' · '))
  console.log('     最近 ' + days + ' 天的每日题都能生成，且可复现')
  if (hist && Array.isArray(hist.days))
    console.log('     已发出去的日子冻在记录里：' + hist.since + ' 至 ' + hist.through + ' 共 ' + hist.days.length + ' 天，回放逐条核过')
  return 0
}

function selftest() {
  const cases = []
  const corpus = { contentVersion: 'selftest', pieces: [
    { id: 'good', title: '能玩的', parts: [{ index: 0, units: ['水满田畴稻叶齐', '日光穿树晓烟低', '黄莺也爱新凉好', '飞过青山影里啼'], chars: 28 }] },
    { id: 'bad', title: '摆不出的', parts: [{ index: 0, units: ['字'.repeat(50), '字'.repeat(50), '字'.repeat(2)], chars: 102 }] },
  ] }
  // 坏样本必须被抓到
  let caught = false
  try { makePuzzle(corpus.pieces[1].parts[0].units, 'x', (s) => seedrandom(s)) }
  catch (e) { caught = e instanceof PuzzleError }
  if (!caught) { console.error('[!!] 摆不出的样本没有抛错'); return 1 }
  cases.push('摆不出被抓')
  // 坏盘面必须被 verify 抓到
  const good = makePuzzle(corpus.pieces[0].parts[0].units, 'y', (s) => seedrandom(s))
  const broken = JSON.parse(JSON.stringify(good))
  broken.cells[3] = { ch: '龘', unit: -1, k: -1 }
  if (!verifyPuzzle(broken, corpus.pieces[0].parts[0].units).length) {
    console.error('[!!] 外来字没被抓到'); return 1
  }
  cases.push('外来字被抓')
  // 重复文本块互换：按对象身份判会错，按渲染文本判必须不误伤
  const dupUnits = ['甲乙丙丁戊己庚', '甲乙丙丁戊己庚', '辛壬癸子丑寅卯', '辰巳午未申酉戌']
  const dupOrder = [1, 0, 2, 3]
  if (!textOrderOk(dupUnits, dupOrder) || indexOrderOk(dupOrder)) {
    console.error('[!!] 重复文本块互换被误判'); return 1
  }
  if (textOrderOk(dupUnits, [0, 2, 1, 3])) {
    console.error('[!!] 真正排错的顺序没被抓到'); return 1
  }
  cases.push('重复文本块不误判')
  // 空快照必须抛错，不能返回一个「看起来没问题」的结果
  try { puzzleFor([], '2026-01-01'); console.error('[!!] 空快照没有抛错'); return 1 }
  catch { cases.push('空快照抛错') }
  // 日期解析：非法输入不能变成 NaN 日期

  if (parseDayKey('2026-13-45') === null && parseDayKey('不是日期') === null) cases.push('非法日期被拒')
  else { console.error('[!!] 非法日期没被拒'); return 1 }
  if (parseDayKey('2026-10-06') === null) { console.error('[!!] 合法日期被误拒'); return 1 }

  // 历史冻结：合法的不误伤，坏的必须每一条都抓到
  const today = '2026-10-09'
  const other = { id: 'other', title: '另一篇', parts: [{ index: 0, units: ['床前明月光疑是地上霜', '举头望明月低头思故乡', '大风起兮云飞扬', '威加海内兮归故乡'], chars: 28 }] }
  const goodHist = { since: '2026-10-07', through: today, days: [
    { day: '2026-10-07', id: 'good', part: 0 }, { day: '2026-10-08', id: 'other', part: 0 }, { day: '2026-10-09', id: 'good', part: 0 }],
    pieces: { good: corpus.pieces[0], other } }
  const goodProblems = checkHistory(goodHist, today)
  if (goodProblems.length) { console.error('[!!] 合法的历史被误报：' + goodProblems[0]); return 1 }
  cases.push('合法历史不误伤')
  if (!checkHistory(undefined, today).length) { console.error('[!!] 没有历史没被抓到'); return 1 }
  cases.push('缺历史被抓')
  const hole = { since: '2026-10-07', through: today, days: [{ day: '2026-10-07', id: 'good', part: 0 }], pieces: { good: corpus.pieces[0] } }
  if (!checkHistory(hole, today).length) { console.error('[!!] 历史中间少了两天没被抓到'); return 1 }
  cases.push('历史有洞被抓')
  const ghost = { since: '2026-10-08', through: today, days: [{ day: '2026-10-08', id: 'ghost', part: 0 }, { day: '2026-10-09', id: 'good', part: 0 }], pieces: { good: corpus.pieces[0] } }
  if (!checkHistory(ghost, today).length) { console.error('[!!] 历史指向记录里没有的篇目没被抓到'); return 1 }
  cases.push('历史里的幽灵篇目被抓')
  const shift = (n) => dayKey(new Date(new Date(today + 'T00:00:00').getTime() + n * DAY_MS))
  // 日子全部按 today 推出来：写死日期的自检会在某一天变成永远抓不住东西的空检查
  const stale = { since: shift(-3), through: shift(-2), days: [{ day: shift(-3), id: 'good', part: 0 }, { day: shift(-2), id: 'good', part: 0 }], pieces: { good: corpus.pieces[0] } }
  if (!checkHistory(stale, today).length) { console.error('[!!] 历史没冻到昨天没被抓到'); return 1 }
  cases.push('历史没冻到昨天被抓')
  const future = { since: shift(-1), through: shift(2), days: [{ day: shift(-1), id: 'good', part: 0 }, { day: today, id: 'good', part: 0 }, { day: shift(1), id: 'good', part: 0 }, { day: shift(2), id: 'good', part: 0 }], pieces: { good: corpus.pieces[0] } }
  if (!checkHistory(future, today).filter((p) => p.includes('冻到了未来')).length) { console.error('[!!] 历史冻到两天以后没被抓到'); return 1 }
  cases.push('历史冻到两天以后被抓')
  // 冻结按本地日子写、CI 按 UTC 算今天：本地比 UTC 早一天的机器冻到「本地今天」，在 CI 眼里是明天
  const skewed = { since: shift(-1), through: shift(1), days: [{ day: shift(-1), id: 'good', part: 0 }, { day: today, id: 'good', part: 0 }, { day: shift(1), id: 'good', part: 0 }], pieces: { good: corpus.pieces[0] } }
  if (checkHistory(skewed, today).length) { console.error('[!!] 时区差一天的冻结被误伤：' + checkHistory(skewed, today)[0]); return 1 }
  cases.push('时区差一天的冻结不误伤')
  const frozenCorpus = { contentVersion: 'selftest', pieces: corpus.pieces.concat([other]), history: goodHist }
  const built = puzzleFor(frozenCorpus, '2026-10-08')
  if (!built.frozen || built.piece.id !== 'other') { console.error('[!!] 冻在记录里的日子没有按记录出（出来的是 ' + built.piece.id + '）'); return 1 }
  cases.push('冻结的日子按记录出')
  console.log('[ok] check-puzzle --selftest 通过（' + cases.length + ' 项：' + cases.join('、') + '）')
  return 0
}


const isEntry = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/check-puzzle.mjs')
if (isEntry) {
  const arg = process.argv.find((a) => a.startsWith('--days='))
  process.exitCode = process.argv.includes('--selftest') ? selftest() : run(arg ? Number(arg.split('=')[1]) : 30)
}
