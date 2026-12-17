<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import GameView from './GameView.vue'
import { buildFixSet, firstWrongBlock, longLevels, swapBlocks, type LongKind } from '~/logic/challenge'
import {
  fmtTime, loadChallenge, markFixRoundDone, markFixSetDone, markLongBest,
  type ChallengeState,
} from '~/logic/store'
import { t, tf } from '~/logic/locale'

const props = defineProps<{
  source: any
  day: string
  readings: Record<string, { common: string }>
  showTarget: boolean
  showPinyin: boolean
}>()

type Tab = LongKind | 'fix'
const tab = ref<Tab>('long10')
const progress = ref<ChallengeState>(loadChallenge())

const levels10 = computed(() => longLevels(props.source, 'long10'))
const levels20 = computed(() => longLevels(props.source, 'long20'))
const levels = computed(() => (tab.value === 'long20' ? levels20.value : levels10.value))
const doneMap = computed(() => (tab.value === 'long20' ? progress.value.long20 : progress.value.long10))
const doneCount = computed(() => levels.value.filter((lv) => !!doneMap.value[lv.id]).length)
const percent = computed(() => (levels.value.length ? Math.round((doneCount.value / levels.value.length) * 100) : 0))

function firstUnfinished(list: { id: string }[], done: Record<string, unknown>) {
  const i = list.findIndex((lv) => !done[lv.id])
  return i >= 0 ? i : 0
}

const levelIndex = ref(firstUnfinished(levels10.value, progress.value.long10))
const replayKey = ref(0)
const active = computed(() => levels.value[Math.min(levelIndex.value, Math.max(0, levels.value.length - 1))])
const best = computed(() => (active.value ? doneMap.value[active.value.id] : undefined))
const pick = computed(() => (active.value ? { pieceId: active.value.pieceId, part: active.value.part } : undefined))
const gameKey = computed(() => `${tab.value}|${active.value?.id || ''}|${replayKey.value}`)

function switchTab(next: Tab) {
  if (tab.value === next) return
  tab.value = next
  if (next !== 'fix' && active.value) {
    const list = next === 'long20' ? levels20.value : levels10.value
    const done = next === 'long20' ? progress.value.long20 : progress.value.long10
    levelIndex.value = firstUnfinished(list, done)
    replayKey.value++
  }
}

function go(delta: number) {
  const next = levelIndex.value + delta
  if (next < 0 || next >= levels.value.length) return
  levelIndex.value = next
  replayKey.value++
}

function randomLevel() {
  if (levels.value.length < 2) return
  let next = levelIndex.value
  while (next === levelIndex.value) next = Math.floor(Math.random() * levels.value.length)
  levelIndex.value = next
  replayKey.value++
}

function onSolved(rec: any) {
  if (tab.value === 'fix' || !active.value) return
  progress.value = markLongBest(tab.value, active.value.id, rec.seconds, rec.mistakes)
}

// —— 错句重排 ——
const FIX_ROUNDS = 10
const fixSeed = ref(props.day)
const fixRounds = computed(() => buildFixSet(props.source, fixSeed.value, FIX_ROUNDS))
const fixIndex = ref(0)
const fixRound = computed(() => fixRounds.value[fixIndex.value] || null)
const fixOrder = ref<number[]>([])
const fixPicked = ref(-1)
const fixWrongAt = ref(-1)
const fixSolvedRound = ref(false)
const fixSetDone = ref(false)
const fixMistakes = ref(0)
let fixStart = 0

function resetFixRound() {
  fixOrder.value = fixRound.value ? fixRound.value.order.slice() : []
  fixPicked.value = -1
  fixWrongAt.value = -1
  fixSolvedRound.value = false
}
watch([tab, fixIndex, fixSeed], () => { if (tab.value === 'fix') resetFixRound() }, { immediate: true })

function pickFix(i: number) {
  if (!fixRound.value || fixSolvedRound.value || fixSetDone.value) return
  if (!fixStart) fixStart = Date.now()
  if (fixPicked.value < 0) { fixPicked.value = i; return }
  if (fixPicked.value === i) { fixPicked.value = -1; return }
  fixOrder.value = swapBlocks(fixOrder.value, fixPicked.value, i)
  fixPicked.value = -1
  fixWrongAt.value = -1
}

function checkFix() {
  if (!fixRound.value || fixSolvedRound.value || fixSetDone.value) return
  if (!fixStart) fixStart = Date.now()
  const at = firstWrongBlock(fixRound.value.units, fixOrder.value)
  if (at < 0) {
    fixSolvedRound.value = true
    fixWrongAt.value = -1
    progress.value = markFixRoundDone()
    if (fixIndex.value >= fixRounds.value.length - 1) {
      fixSetDone.value = true
      progress.value = markFixSetDone(fixStart ? (Date.now() - fixStart) / 1000 : 0)
    }
  } else {
    fixWrongAt.value = at
    fixMistakes.value++
  }
}

function nextFix() {
  if (fixIndex.value < fixRounds.value.length - 1) {
    fixIndex.value++
    return
  }
  fixSeed.value = `${props.day}|${Date.now()}`
  fixIndex.value = 0
  fixMistakes.value = 0
  fixSetDone.value = false
  fixStart = 0
}

function fixWho(r: any) {
  return [r.dynasty, r.author].filter(Boolean).join(' · ')
}
</script>

<template>
  <section class="challenge">
    <header class="ch-head">
      <p class="eyebrow">{{ t('ch.eyebrow') }}</p>
      <h2>{{ t('ch.title') }}</h2>
      <p class="lead">{{ t('ch.lead') }}</p>
    </header>

    <div class="ch-tabs" role="tablist" :aria-label="t('ch.tabsAria')">
      <button type="button" role="tab" :aria-selected="tab === 'long10'" :class="['ch-tab', tab === 'long10' ? 'on' : '']" @click="switchTab('long10')">
        <b>{{ t('ch.tab10') }}</b><span>{{ levels10.length }} {{ t('ch.levelsUnit') }}</span>
      </button>
      <button type="button" role="tab" :aria-selected="tab === 'long20'" :class="['ch-tab', tab === 'long20' ? 'on' : '']" @click="switchTab('long20')">
        <b>{{ t('ch.tab20') }}</b><span>{{ levels20.length }} {{ t('ch.levelsUnit') }}</span>
      </button>
      <button type="button" role="tab" :aria-selected="tab === 'fix'" :class="['ch-tab', tab === 'fix' ? 'on' : '']" @click="switchTab('fix')">
        <b>{{ t('ch.tabFix') }}</b><span>{{ t('ch.tabFixSub', { n: FIX_ROUNDS }) }}</span>
      </button>
    </div>

    <template v-if="tab !== 'fix' && active">
      <div class="lv-card">
        <div class="lv-main">
          <span class="lv-no">{{ tf('ch.levelNo', { n: levelIndex + 1, total: levels.length }) }}</span>
          <b class="lv-title">{{ active.title }}</b>
          <span class="lv-who">{{ active.dynasty }} · {{ active.author }} · {{ active.stage }} {{ active.volume }}</span>
        </div>
        <div class="lv-side">
          <span>{{ t('ch.doneLabel') }} <b>{{ doneCount }}</b> / {{ levels.length }}</span>
          <span v-if="best" class="best">{{ tf('ch.best', { time: fmtTime(best.seconds), mistakes: best.mistakes }) }}</span>
          <span v-else class="dim">{{ t('ch.notYet') }}</span>
        </div>
      </div>
      <div class="lv-bar" role="progressbar" :aria-label="t('ch.progressAria')" :aria-valuemin="0" :aria-valuemax="levels.length" :aria-valuenow="doneCount">
        <span :style="{ width: percent + '%' }"></span>
      </div>
      <div class="lv-nav">
        <button type="button" class="btn ghost" :disabled="levelIndex === 0" @click="go(-1)">{{ t('ch.prev') }}</button>
        <button type="button" class="btn ghost" :disabled="levelIndex >= levels.length - 1" @click="go(1)">{{ t('ch.next') }}</button>
        <button type="button" class="btn ghost" @click="randomLevel">{{ t('ch.random') }}</button>
      </div>
      <GameView
        :key="gameKey"
        :source="source"
        :day="day"
        mode="practice"
        variant="challenge"
        :pick="pick"
        :readings="readings"
        :show-target="showTarget"
        :show-pinyin="showPinyin"
        @replay="replayKey++"
        @next-part="go(1)"
        @solved="onSolved"
      />
    </template>

    <template v-else-if="tab === 'fix' && fixRound">
      <div class="fx-panel">
        <div class="fx-top">
          <div>
            <span class="lv-no">{{ tf('ch.fixNo', { n: fixIndex + 1, total: fixRounds.length }) }}</span>
            <b class="lv-title">{{ fixRound.title }}</b>
            <span class="lv-who">{{ fixWho(fixRound) }} · {{ tf('ch.fixUnitCount', { n: fixRound.units.length }) }}</span>
          </div>
          <div class="fx-stats">
            <span>{{ tf('ch.fixTotal', { n: progress.fixRounds }) }}</span>
            <span>{{ tf('ch.fixSets', { n: progress.fixSets }) }}</span>
            <span v-if="progress.fixBestSet">{{ tf('ch.fixBest', { time: fmtTime(progress.fixBestSet) }) }}</span>
          </div>
        </div>

        <p class="fx-tip">{{ t('ch.fixTip') }}</p>
        <ol class="fx-list" :aria-label="t('ch.fixListAria')">
          <li v-for="(u, i) in fixOrder" :key="i">
            <button
              type="button"
              :class="['fx-block', fixPicked === i ? 'picked' : '', fixWrongAt === i ? 'bad' : '', fixSolvedRound ? 'ok' : '']"
              :aria-pressed="fixPicked === i"
              :aria-label="tf('ch.fixBlockAria', { n: i + 1 })"
              @click="pickFix(i)"
            >
              <span class="fx-num">{{ i + 1 }}</span>
              <span class="fx-text">{{ fixRound.units[u] }}</span>
            </button>
          </li>
        </ol>

        <div class="fx-bar">
          <span v-if="fixSetDone" class="cur okline">{{ tf('ch.fixSetDone', { mistakes: fixMistakes }) }}</span>
          <span v-else-if="fixSolvedRound" class="cur okline">{{ t('ch.fixRight') }}</span>
          <span v-else-if="fixWrongAt >= 0" class="cur fx-wrong">{{ tf('ch.fixWrongAt', { n: fixWrongAt + 1 }) }}</span>
          <span v-else class="cur">{{ t('ch.fixHint') }}</span>
          <button v-if="fixSetDone" type="button" class="btn" @click="nextFix">{{ t('ch.fixAgain') }}</button>
          <button v-else-if="fixSolvedRound" type="button" class="btn" @click="nextFix">{{ t('ch.fixNext') }}</button>
          <button v-else type="button" class="btn" :disabled="!!fixPicked || fixOrder.length < 2" @click="checkFix">{{ t('ch.fixCheck') }}</button>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.challenge{max-width:760px;margin:0 auto;padding:0 var(--dc-gutter)}
.ch-head{margin:16px 0 14px}
.eyebrow{margin:0 0 4px;font-size:11.5px;letter-spacing:.14em;color:var(--cinnabar)}
.ch-head h2{margin:0 0 6px;font-family:var(--round);font-size:24px;font-weight:600}
.ch-head .lead{margin:0;font-size:13.5px;line-height:1.75;color:var(--ink-soft)}
.ch-tabs{display:flex;gap:8px;overflow-x:auto;padding-bottom:2px;margin-bottom:14px;scrollbar-width:none}
.ch-tabs::-webkit-scrollbar{display:none}
.ch-tab{
  flex:1;min-width:132px;display:flex;flex-direction:column;align-items:flex-start;gap:2px;
  border:1px solid var(--line);border-radius:12px;padding:9px 12px;background:var(--surface);
  color:var(--ink-soft);cursor:pointer;text-align:left;font-family:var(--serif)
}
.ch-tab b{font-size:14px;color:var(--ink);font-weight:600}
.ch-tab span{font-size:11.5px;color:var(--ink-faint)}
.ch-tab.on{border-color:var(--cinnabar);background:var(--surface-2);box-shadow:inset 0 0 0 1px var(--cinnabar)}
.lv-card{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:flex-end;
  border:1px solid var(--line);border-radius:14px;padding:12px 14px;background:var(--surface)}
.lv-main{display:flex;flex-direction:column;gap:3px;min-width:0}
.lv-no{font-size:11.5px;letter-spacing:.08em;color:var(--cinnabar)}
.lv-title{font-family:var(--round);font-size:18px;font-weight:600}
.lv-who{font-size:12.5px;color:var(--ink-soft)}
.lv-side{display:flex;flex-direction:column;align-items:flex-end;gap:3px;font-size:12.5px;color:var(--ink-soft)}
.lv-side b{color:var(--ink)}
.best{color:var(--celadon)}
.dim{color:var(--ink-faint)}
.lv-bar{height:6px;border-radius:999px;background:var(--surface-3);overflow:hidden;margin:10px 0}
.lv-bar span{display:block;height:100%;border-radius:999px;background:var(--cinnabar);transition:width .2s}
.lv-nav{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}
.fx-panel{border:1px solid var(--line);border-radius:14px;padding:14px;background:var(--surface)}
.fx-top{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:flex-end;margin-bottom:10px}
.fx-top > div:first-child{display:flex;flex-direction:column;gap:3px;min-width:0}
.fx-stats{display:flex;flex-wrap:wrap;gap:8px;font-size:12px;color:var(--ink-soft)}
.fx-stats span{border:1px solid var(--line);border-radius:999px;padding:2px 9px;background:var(--surface-2)}
.fx-tip{margin:0 0 10px;font-size:12.5px;line-height:1.7;color:var(--ink-soft)}
.fx-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.fx-block{
  width:100%;display:flex;align-items:center;gap:10px;border:1px solid var(--line);border-radius:12px;
  padding:10px 12px;background:var(--surface-2);color:var(--ink);cursor:pointer;text-align:left;
  font-family:var(--brush);font-size:17px;line-height:1.55;transition:border-color .15s,background .15s
}
.fx-block:hover{border-color:var(--ink-faint)}
.fx-num{flex:none;font-family:var(--serif);font-size:11.5px;color:var(--ink-faint);width:18px;text-align:center}
.fx-text{flex:1;min-width:0}
.fx-block.picked{border-color:var(--cinnabar);background:var(--surface);box-shadow:inset 0 0 0 1px var(--cinnabar)}
.fx-block.bad{border-color:var(--cinnabar);background:var(--surface)}
.fx-block.bad .fx-text{color:var(--cinnabar);font-weight:600}
.fx-block.ok{border-color:var(--celadon)}
.fx-block.ok .fx-text{color:var(--celadon)}
.fx-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:12px}
.cur{flex:1;min-width:160px;font-size:13.5px;color:var(--ink-soft)}
.okline{color:var(--celadon)}
.fx-wrong{color:var(--cinnabar)}
@media (max-width:560px){
  .lv-side,.fx-stats{align-items:flex-start}
  .ch-tab{min-width:120px;padding:8px 10px}
  .fx-block{font-size:16px;padding:9px 10px}
}
</style>