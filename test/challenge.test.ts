import { describe, expect, it } from 'vitest'
import { buildFixSet, firstWrongBlock, longLevels, swapBlocks } from '../src/logic/challenge'

function makePiece(id: string, units: string[]) {
  return {
    id, title: '篇目' + id, author: '佚名', dynasty: '唐', stage: '小学', volume: '四年级上册',
    parts: [{ index: 0, units }],
  }
}

const ten = Array.from({ length: 10 }, (_, i) => `十句第${i + 1}`)
const twenty = Array.from({ length: 20 }, (_, i) => `廿句第${i + 1}`)
const five = ['一', '二', '三', '四', '五']

describe('长关挑战', () => {
  it('只挑整段恰好 10 句或 20 句的篇目，不截断原文', () => {
    const source = { pieces: [makePiece('a', ten), makePiece('b', twenty), makePiece('c', five)] }
    expect(longLevels(source, 'long10').map((lv) => lv.id)).toEqual(['a#0'])
    expect(longLevels(source, 'long20').map((lv) => lv.id)).toEqual(['b#0'])
  })
})

describe('错句重排', () => {
  const pieces = []
  for (let i = 0; i < 14; i++) {
    pieces.push(makePiece('p' + i, Array.from({ length: 5 + (i % 4) }, (_, k) => `第${i}篇第${k + 1}句`)))
  }
  // 重复句的段落不应进入题目：换位置会被误判成对或错。
  pieces.push(makePiece('dup', ['同一句', '同一句', '另一句', '再一句', '末句']))
  const source = { pieces }

  it('同一种子出同一组题，每组 10 题且没有重复句段落', () => {
    const a = buildFixSet(source, 'seed-1', 10)
    const b = buildFixSet(source, 'seed-1', 10)
    expect(a).toHaveLength(10)
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id))
    expect(a.some((r) => r.id === 'dup#0')).toBe(false)
  })

  it('打乱后的句序是原句的一个排列，且不与原文顺序相同', () => {
    for (const seed of ['s1', 's2', 's3']) {
      for (const r of buildFixSet(source, seed, 10)) {
        expect(r.order.slice().sort((x, y) => x - y)).toEqual(r.units.map((_, i) => i))
        expect(firstWrongBlock(r.units, r.order)).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('核对只认原文顺序，交换两句后能修正首处错位', () => {
    const units = ['甲', '乙', '丙', '丁', '戊']
    const wrong = [1, 0, 2, 3, 4]
    expect(firstWrongBlock(units, wrong)).toBe(0)
    const fixed = swapBlocks(wrong, 0, 1)
    expect(firstWrongBlock(units, fixed)).toBe(-1)
    expect(wrong).toEqual([1, 0, 2, 3, 4])
  })
})