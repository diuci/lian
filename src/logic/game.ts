// 一局游戏的规则与状态。组件只负责画，规则全在这里 —— 这样玩法能被 vitest 直接测。
//
// 两阶段：
//   找句：在盘面上连出一条八向相邻、不重复经过同一格的路径，拼出一句。
//   排句：把找到的句子按原文顺序排好。这一步才是背课文的那一步。

import { computed, ref } from 'vue'
import seedrandom from 'seedrandom'
import { neighbors } from './layout.mjs'
import { makePuzzle, verifyPuzzle } from './layout.mjs'
import { puzzleFor, seedFor } from './daily.mjs'

export type Cell = { ch: string, unit: number, k: number, from?: { unit: number, k: number } }
export type Puzzle = {
  cols: number
  rows: number
  cells: Cell[]
  answer: { unit: number, text: string }[]
  placements: { unit: number, path: number[] }[]
  decoys: number[]
}
export type Phase = 'find' | 'order' | 'done'

/** 传整份快照（含 history）进来：已经发出去的日子要按冻结记录出，不能只给词库。 */
export function buildGame(source: any, day: string) {
  const { piece, part, units, puzzle, seed } = puzzleFor(source, day)
  return { piece, part, units, puzzle: puzzle as Puzzle, seed, day }
}

/** 练习模式：指定篇目与段号。日期只影响种子，不影响选哪篇。 */
export function buildPieceGame(pieces: any[], pieceId: string, part: number, day: string) {
  const piece = pieces.find((x) => x.id === pieceId)
  if (!piece) throw new Error('快照里没有这篇：' + pieceId)
  const idx = Math.max(0, Math.min(part, piece.parts.length - 1))
  const units = piece.parts[idx].units
  const seed = seedFor(day, piece.id, idx)
  const puzzle = makePuzzle(units, seed, (x: string) => seedrandom(x)) as Puzzle
  const problems = verifyPuzzle(puzzle, units)
  if (problems.length) throw new Error('盘面不自洽：' + piece.title + ' —— ' + problems[0])
  return { piece, part: idx, units, puzzle, seed, day }
}

export function useGame(source: any, day: string, pick?: { pieceId: string, part?: number }) {
  const built = pick
    ? buildPieceGame(Array.isArray(source) ? source : source.pieces, pick.pieceId, pick.part || 0, day)
    : buildGame(source, day)
  const units = built.units
  const puzzle = built.puzzle

  const phase = ref<Phase>('find')
  const path = ref<number[]>([])
  const found = ref<number[]>([])          // 已找到的句序号，按找到的先后
  const mistakes = ref(0)
  const orderAttempts = ref(0)
  const order = ref<number[]>([])
  const startedAt = Date.now()
  const elapsed = ref(0)
  const flash = ref<'ok' | 'mis' | ''>('')
  const lastWrong = ref('')
  const wrongCharAt = ref(-1)   // 最近一次连错：文本里第一个和原句对不上的位置
  const wrongAt = ref(-1)       // 最近一次核对顺序：第一个排错的位置

  const foundSet = computed(() => new Set(found.value))
  const lockedCells = computed(() => {
    const map = new Map<number, number>()
    for (const u of found.value) {
      const p = puzzle.placements.find((x) => x.unit === u)
      if (p) for (const c of p.path) map.set(c, u)
    }
    return map
  })
  const pathSet = computed(() => new Set(path.value))
  const remaining = computed(() => units.length - found.value.length)
  const currentString = computed(() => path.value.map((c) => puzzle.cells[c].ch).join(''))
  const seconds = computed(() => Math.max(0, Math.round((elapsed.value - startedAt) / 1000)))

  function cellOf(i: number) { return puzzle.cells[i] }

  function canExtend(cell: number) {
    if (lockedCells.value.has(cell)) return false
    if (pathSet.value.has(cell)) return false
    if (!path.value.length) return true
    const last = path.value[path.value.length - 1]
    return neighbors(last, puzzle.cols, puzzle.rows).includes(cell)
  }

  /** 点一下：能接就接；点的正是上一格就退一步。 */
  function tap(cell: number) {
    if (phase.value === 'done') return
    if (path.value.length && path.value[path.value.length - 1] === cell) { undo(); return }
    if (!path.value.length) { path.value = [cell]; return }
    if (canExtend(cell)) path.value = [...path.value, cell]
    else flashWith('mis')
  }

  function undo() {
    if (path.value.length) path.value = path.value.slice(0, -1)
  }

  function clearPath() { path.value = [] }

  function flashWith(kind: 'ok' | 'mis') {
    flash.value = kind
    setTimeout(() => { if (flash.value === kind) flash.value = '' }, 420)
  }

  /** 连错时定位：取最长公共前缀，返回其后第一个对不上的下标（等于文本长度表示还缺字）。 */
  function firstMismatchAt(text: string, lines: string[], stillLooking: (i: number) => boolean) {
    let best = 0
    lines.forEach((line, i) => {
      if (!stillLooking(i)) return
      let n = 0
      while (n < line.length && n < text.length && line[n] === text[n]) n++
      if (n > best) best = n
    })
    return best
  }

  /** 这句归哪一块：重复文本块不能只看文本，否则会认领到别人的盘面位置，锁错格子。 */
  function findTarget(text: string) {
    const candidates = units.map((u: string, i: number) => (u === text && !found.value.includes(i) ? i : -1))
      .filter((i: number) => i >= 0)
    if (!candidates.length) return -1
    const inPath = new Set(path.value)
    for (const i of candidates) {
      const p = puzzle.placements.find((x: any) => x.unit === i)
      if (p && p.path.length === path.value.length && p.path.every((c: number) => inPath.has(c))) return i
    }
    return candidates[0]
  }

  /** 提交当前路径：拼出的必须是还没找到的那一句。 */
  function commit() {
    const text = currentString.value
    if (!path.value.length) return { ok: false, reason: 'empty' }
    const target = findTarget(text)
    if (target < 0) {
      mistakes.value++
      lastWrong.value = text
      wrongCharAt.value = firstMismatchAt(text, units, (i) => !found.value.includes(i))
      flashWith('mis')
      path.value = []
      return { ok: false, reason: 'wrong', at: wrongCharAt.value }
    }
    wrongCharAt.value = -1
    found.value = [...found.value, target]
    path.value = []
    flashWith('ok')
    if (found.value.length === units.length) {
      phase.value = 'order'
      order.value = found.value.slice()
    }
    return { ok: true, unit: target }
  }

  function swap(i: number, j: number) {
    if (phase.value === 'done') return
    if (i === j || i < 0 || j < 0) return
    const next = order.value.slice()
    const t = next[i]
    next[i] = next[j]
    next[j] = t
    order.value = next
  }

  function move(i: number, to: number) {
    if (phase.value === 'done') return
    const next = order.value.slice()
    const [x] = next.splice(i, 1)
    next.splice(Math.max(0, Math.min(to, next.length)), 0, x)
    order.value = next
  }

  /** 答案唯一性按「渲染出来的文本串」判，不按对象身份判：重复文本块互换不算错。 */
  function renderedOrder() { return order.value.map((u) => units[u]).join('') }
  function expectedText() { return units.join('') }

  /** 首个排错的字符位置：-1 表示拼出来的文本串和原句完全一致。 */
  function firstWrongCharIndex() {
    const want = expectedText()
    const got = renderedOrder()
    for (let i = 0; i < Math.max(want.length, got.length); i++) {
      if (want[i] !== got[i]) return i
    }
    return -1
  }
  /** 首个排错的句块位置：给界面标红那一行用。 */
  function firstWrongOrderIndex() { return order.value.findIndex((u, i) => u !== i) }

  /** 核对顺序：这一步不惩罚试错，试错次数只进统计。 */
  function checkOrder() {
    if (phase.value !== 'order') return false
    orderAttempts.value++
    const charAt = firstWrongCharIndex()
    wrongAt.value = charAt < 0 ? -1 : firstWrongOrderIndex()
    if (charAt < 0 && order.value.length === units.length) {
      phase.value = 'done'
      elapsed.value = Date.now()
      return true
    }
    flashWith('mis')
    return false
  }

  /** 答案路径：CI 冒烟用它把当天这题真的通关一遍，证明题是能通的。 */
  function solutionPaths() {
    return puzzle.placements.map((p) => p.path)
  }

  function selfVerify() {
    return verifyPuzzle(puzzle, units)
  }

  return {
    piece: built.piece,
    part: built.part,
    day: built.day,
    seed: built.seed,
    units,
    puzzle,
    phase, path, found, mistakes, orderAttempts, order, seconds, flash, lastWrong, wrongCharAt, wrongAt,
    foundSet, lockedCells, pathSet, remaining, currentString,
    cellOf, canExtend, tap, undo, clearPath, findTarget, commit, swap, move, checkOrder,
    firstWrongCharIndex, firstWrongOrderIndex, renderedOrder, expectedText,
    solutionPaths, selfVerify,
  }
}
