// 长关挑战与错句重排的纯规则：不碰 DOM，vitest 可直接验证。
import seedrandom from 'seedrandom'

export type LongKind = 'long10' | 'long20'

export type LongLevel = {
  id: string
  pieceId: string
  part: number
  title: string
  dynasty: string
  author: string
  stage: string
  volume: string
  units: number
}

export type FixRound = {
  id: string
  pieceId: string
  part: number
  title: string
  dynasty: string
  author: string
  units: string[]
  /** 打乱后的句序：下标指向 units。保证与原文顺序不同。 */
  order: number[]
}

/** 从快照里挑出整段恰好 10 句或 20 句的篇目。只取整段，不截断原文。 */
export function longLevels(source: any, kind: LongKind): LongLevel[] {
  const want = kind === 'long10' ? 10 : 20
  const out: LongLevel[] = []
  for (const p of (source?.pieces || [])) {
    for (const pt of (p.parts || [])) {
      const units = pt.units || []
      if (units.length !== want) continue
      out.push({
        id: `${p.id}#${pt.index}`,
        pieceId: p.id,
        part: pt.index,
        title: p.title,
        dynasty: p.dynasty || '',
        author: p.author || '',
        stage: p.stage || '',
        volume: p.volume || '',
        units: units.length,
      })
    }
  }
  return out
}

function shuffle<T>(list: T[], rng: () => number): T[] {
  const a = list.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function sameOrder(units: string[], order: number[]): boolean {
  return order.every((u, i) => units[i] === units[u])
}

/** 构造一组错句重排题：每篇取 5–8 句、句句不重复，打乱后保证不是原序。 */
export function buildFixSet(source: any, seed: string, count = 10): FixRound[] {
  const candidates: FixRound[] = []
  for (const p of (source?.pieces || [])) {
    for (const pt of (p.parts || [])) {
      const units: string[] = pt.units || []
      if (units.length < 5 || units.length > 8) continue
      if (new Set(units).size !== units.length) continue
      const base = units.map((_, i) => i)
      let order = shuffle(base, seedrandom(`${seed}|order|${p.id}|${pt.index}`))
      if (sameOrder(units, order)) order = order.slice(1).concat(order.slice(0, 1))
      candidates.push({
        id: `${p.id}#${pt.index}`,
        pieceId: p.id,
        part: pt.index,
        title: p.title,
        dynasty: p.dynasty || '',
        author: p.author || '',
        units,
        order,
      })
    }
  }
  return shuffle(candidates, seedrandom(`${seed}|set`)).slice(0, count)
}

/** 返回第一处排错的句位（0 起）；-1 表示全对。按文本比对，重复句不被误判。 */
export function firstWrongBlock(units: string[], order: number[]): number {
  if (order.length !== units.length) return 0
  for (let i = 0; i < units.length; i++) {
    const picked = order[i]
    if (picked < 0 || picked >= units.length) return i
    if (units[i] !== units[picked]) return i
  }
  return -1
}

export function swapBlocks(order: number[], i: number, j: number): number[] {
  if (i === j || i < 0 || j < 0 || i >= order.length || j >= order.length) return order.slice()
  const next = order.slice()
  ;[next[i], next[j]] = [next[j], next[i]]
  return next
}