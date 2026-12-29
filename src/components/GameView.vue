<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import BoardGrid from './BoardGrid.vue'
import StrandPanel from './StrandPanel.vue'
import { useGame } from '~/logic/game'
import { fmtTime, markPlayed, pushRecord, shareText } from '~/logic/store'
import { t, tf } from '~/logic/locale'
import relatedData from '~/data/related.json'

type RelatedEntry = { poemTitle: string; poemAuthor: string; poemUrl: string; story?: { slug: string; title: string; url: string } }

const props = defineProps<{
  // 整份课文快照：词库 + 已发出去日子的冻结记录
  source: any
  day: string
  mode: 'daily' | 'practice'
  readings: Record<string, { common: string }>
  showTarget: boolean
  showPinyin: boolean
  variant?: 'normal' | 'challenge'
  pick?: { pieceId: string, part?: number }
}>()
const emit = defineEmits<{
  (e: 'replay'): void
  (e: 'nextPart', v: { pieceId: string, part: number }): void
  (e: 'solved', rec: any): void
}>()

const game = useGame(props.source, props.day, props.pick)
const picked = ref(-1)
const copied = ref(false)
const shareBox = ref('')
const shareRef = ref<unknown>(null)
const orderWrong = ref(false)
const totalParts = computed(() => Array.isArray(game.piece.parts) ? game.piece.parts.length : 1)
const hasNextPart = computed(() => game.part + 1 < totalParts.value)
const partLabel = computed(() => totalParts.value > 1
  ? tf('game.partXY', { n: game.part + 1, total: totalParts.value })
  : '')
const wrongChars = computed(() => Array.from(game.lastWrong.value))
const related = computed<RelatedEntry | null>(() => (relatedData as Record<string, RelatedEntry>)[game.piece.id] || null)

const pieceLabel = computed(() => {
  const p = game.piece
  const who = [p.dynasty, p.author].filter(Boolean).join(' · ')
  return {
    title: p.title,
    who,
    where: p.stage + ' ' + p.volume,
    part: game.part,
  }
})

function tap(cell: number) {
  game.tap(cell)
  // 连对了就当场认出来，不用玩家再按一次按钮
  const s = game.currentString.value
  if (s && game.findTarget(s) >= 0) game.commit()
}

function pick(i: number) {
  if (picked.value < 0) { picked.value = i; return }
  if (picked.value === i) { picked.value = -1; return }
  game.swap(picked.value, i)
  picked.value = -1
  orderWrong.value = false
}

function check() {
  const ok = game.checkOrder()
  orderWrong.value = !ok
  if (ok) {
    markPlayed(game.piece.id)
    const rec = {
      day: game.day,
      pieceId: game.piece.id,
      title: game.piece.title,
      part: game.part,
      units: game.units.length,
      chars: game.units.join('').length,
      mistakes: game.mistakes.value,
      orderAttempts: game.orderAttempts.value,
      seconds: game.seconds.value,
      solved: true,
      mode: props.mode,
    }
    pushRecord(rec)
    emit('solved', rec)
  }
}

async function share() {
  // 练习分享必须把「哪一篇、哪一段」一起带出去：只给 ?d= 的话，
  // 接收端会还原成那天的每日题，练的根本不是同一首。
  const url = new URL('/', location.origin)
  url.searchParams.set('d', game.day)
  if (props.mode === 'practice' || props.pick) {
    url.searchParams.set('view', 'daily')
    url.searchParams.set('p', game.piece.id)
    url.searchParams.set('part', String(game.part))
  }
  const text = shareText({
    day: game.day, pieceId: game.piece.id, title: game.piece.title, part: game.part,
    units: game.units.length, chars: game.units.join('').length,
    mistakes: game.mistakes.value, orderAttempts: game.orderAttempts.value,
    seconds: game.seconds.value, solved: game.phase.value === 'done', mode: props.mode,
  }, url.toString())
  try {
    await navigator.clipboard.writeText(text)
    copied.value = true
    shareBox.value = ''
    setTimeout(() => { copied.value = false }, 2000)
  } catch {
    // 剪贴板拿不到（非安全上下文、用户没给权限、浏览器直接拒）。
    // window.prompt 在不少浏览器里被抑制，玩家点了「分享」什么也没发生 ——
    // 那就把这段文字摊在页面上，全选好，让他自己复制。
    shareBox.value = text
    nextTick(() => { const el = shareRef.value as HTMLInputElement | null; if (el) { el.focus(); el.select() } })
  }
}

// 换题（换日期 / 换篇目）时把状态清干净
watch(() => props.day + '|' + props.mode, () => emit('replay'))

onMounted(() => {
  const problems = game.selfVerify()
  if (problems.length) console.error('[!!] 本局盘面不自洽：' + problems[0])
  // 冒烟测试钩子：只有显式带 ?dev=hey 才挂出来。线上默认没有这个口子。
  if (location.search.includes('dev=hey')) (window as any).__lian = game
})

defineExpose({ game })
</script>

<template>
  <section class="game">
    <header class="meta">
      <div class="meta-l">
        <span class="badge">{{ variant === 'challenge' ? t('game.badgeChallenge') : tf(mode === 'daily' ? 'game.badgeDaily' : 'game.badgePractice', { day }) }}</span>
        <h2>{{ pieceLabel.title }}<em v-if="partLabel">{{ partLabel }}</em></h2>
        <p class="who">
          {{ pieceLabel.who }} · {{ pieceLabel.where }}
          <button v-if="partLabel && game.part > 0" class="linkbtn" @click="emit('nextPart', { pieceId: game.piece.id, part: 0 })">{{ t('game.whole') }}</button>
        </p>
      </div>
      <div class="meta-r">
        <span>{{ tf('game.unitsChars', { units: game.units.length, chars: game.units.join('').length }) }}</span>
        <span v-if="game.mistakes.value" class="mis">{{ tf('game.mistakes', { n: game.mistakes.value }) }}</span>
        <span v-if="game.phase.value === 'done'">{{ fmtTime(game.seconds.value) }}</span>
      </div>
    </header>

    <p v-if="game.piece.dropped && game.piece.dropped.length" class="dropped">
      {{ t('game.dropped') }}
      <span v-for="d in game.piece.dropped" :key="d.index">{{ tf('game.droppedPart', { n: d.index + 1, chars: d.chars, why: d.reason }) }}</span>
    </p>

    <BoardGrid
      :cols="game.puzzle.cols"
      :rows="game.puzzle.rows"
      :cells="game.puzzle.cells"
      :units="game.units"
      :locked="game.lockedCells.value"
      :path="game.path.value"
      :flash="game.flash.value"
      :readings="readings"
      :show-pinyin="showPinyin"
      @tap="tap"
    />

    <div class="bar">
      <template v-if="game.phase.value === 'find'">
        <button class="btn ghost" :disabled="!game.path.value.length" @click="game.undo()">{{ t('game.undo') }}</button>
        <button class="btn ghost" :disabled="!game.path.value.length" @click="game.clearPath()">{{ t('game.clear') }}</button>
        <span class="cur">
          {{ game.currentString.value || t('game.hintPath') }}
          <span v-if="game.lastWrong.value" class="wrongline">
            {{ t('game.lastWrong') }}<span v-for="(ch, i) in wrongChars" :key="i" :class="['lc', i === game.wrongCharAt.value ? 'bad' : '']">{{ ch }}</span>
            <em v-if="game.wrongCharAt.value >= 0">{{ tf('game.wrongAt', { n: game.wrongCharAt.value + 1 }) }}</em>
          </span>
        </span>
        <button class="btn" :disabled="!game.path.value.length" @click="game.commit()">{{ t('game.commit') }}</button>
      </template>
      <template v-else-if="game.phase.value === 'order'">
        <span class="cur" :class="orderWrong ? 'wrongline' : ''">
          {{ orderWrong
            ? (game.wrongAt.value >= 0 ? tf('game.orderWrongAt', { n: game.wrongAt.value + 1 }) : t('game.orderWrong'))
            : t('game.orderHint') }}
        </span>
        <button class="btn" @click="check">{{ t('game.checkOrder') }}</button>
      </template>
      <template v-else>
        <span class="cur okline">{{ tf('game.finished', { mistakes: game.mistakes.value, orders: game.orderAttempts.value }) }}</span>
        <button v-if="hasNextPart" class="btn ghost" @click="emit('nextPart', { pieceId: game.piece.id, part: game.part + 1 })">{{ t('game.nextPart') }}</button>
        <button class="btn ghost" @click="share">{{ copied ? t('game.copied') : t('game.share') }}</button>
        <button class="btn" @click="emit('replay')">{{ t('game.another') }}</button>
      </template>
    </div>

    <p v-if="game.phase.value === 'done' && related" class="related-links">
      <a :href="related.poemUrl" target="_blank" rel="noopener">{{ tf('game.backPoem', { title: related.poemTitle }) }}</a>
      <a v-if="related.story" :href="related.story.url" target="_blank" rel="noopener">{{ tf('game.backStory', { title: related.story.title }) }}</a>
    </p>

    <label v-if="shareBox.value" class="share-box">
      <span>{{ t('game.shareLabel') }}</span>
      <input ref="shareRef" readonly :value="shareBox.value" @focus="($event.target as HTMLInputElement).select()" />
    </label>

    <StrandPanel
      :units="game.units"
      :found="game.found.value"
      :phase="game.phase.value"
      :order="game.order.value"
      :picked="picked"
      :wrong-at="game.wrongAt.value"
      :readings="readings"
      :show-target="showTarget"
      :show-pinyin="showPinyin"
      @pick="pick"
    />
  </section>
</template>

<style scoped>
.game{max-width:var(--dc-container);margin:0 auto;padding:0 var(--dc-gutter)}
.game > *{max-width:760px;margin-inline:auto}
.meta{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:flex-end;margin:14px 0 16px}
.badge{
  display:inline-flex;align-items:center;min-height:30px;font-size:13px;letter-spacing:.1em;color:var(--cinnabar);
  border:1px solid var(--line);border-radius:999px;padding:0 12px;background:var(--surface)
}
.meta h2{margin:6px 0 2px;font-family:var(--round);font-size:24px;font-weight:700}
.meta h2 em{font-style:normal;font-size:13px;color:var(--ink-faint);margin-left:8px}
.who{margin:0;font-size:13px;color:var(--ink-soft)}
.meta-r{display:flex;flex-direction:column;align-items:flex-end;gap:4px;font-size:13px;color:var(--ink-faint)}
.mis{color:var(--gold)}
.dropped{font-size:13px;color:var(--ink-soft);border:1px dashed var(--line);border-radius:var(--radius-sm);padding:8px 12px}
.dropped span{display:inline-block;margin-left:8px;color:var(--gold)}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px}
.cur{flex:1;min-width:160px;font-size:13.5px;color:var(--ink-soft);font-family:var(--brush);font-size:16px}
.okline{color:var(--celadon)}
.wrongline{display:block;font-family:var(--serif);font-size:13px;color:var(--ink-soft)}
.wrongline .lc.bad{color:var(--cinnabar);border-bottom:2px solid var(--cinnabar);font-weight:600}
.wrongline em{font-style:normal;color:var(--cinnabar);margin-left:6px}
.linkbtn{display:inline-flex;align-items:center;min-height:44px;border:0;background:none;color:var(--cinnabar);cursor:pointer;font-size:13px;padding:0 8px;text-decoration:underline}
.btn.ghost{background:var(--surface);color:var(--ink);border:1px solid var(--line)}
.related-links{display:flex;flex-wrap:wrap;gap:6px 16px;margin:10px 0 0;font-size:13px;line-height:1.7}
.related-links a{color:var(--cinnabar);text-decoration:none;border-bottom:1px solid color-mix(in srgb,var(--cinnabar) 35%,transparent)}
.related-links a:hover{border-bottom-color:currentColor}
.share-box{display:block;margin-top:10px}
.share-box span{display:block;font-size:13px;color:var(--ink-faint);margin-bottom:6px}
.share-box input{
  width:100%;min-height:44px;font-family:var(--serif);font-size:14px;color:var(--ink);
  padding:9px 12px;border-radius:var(--radius-sm);border:1px solid var(--line);
  background:var(--surface-3)
}
</style>
