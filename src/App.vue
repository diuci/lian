<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import GameView from './components/GameView.vue'
import ChallengeView from './components/ChallengeView.vue'
import SiteHeader from '../vendor/diuci-core/components/SiteHeader.vue'
import SiteFooter from '../vendor/diuci-core/components/SiteFooter.vue'
import MobileTabBar from '../vendor/diuci-core/components/MobileTabBar.vue'
import corpus from '~/data/corpus.json'
import { dayKey, parseDayKey } from '~/logic/daily.mjs'
import { KEYS, fmtTime, loadRecords, loadSettings, loadStage, loadPlayedPieces, saveSettings, saveStage } from '~/logic/store'
import { t, tf } from '~/logic/locale'

type View = 'daily' | 'browse' | 'challenge' | 'stats' | 'help'

const pieces = (corpus as any).pieces
const today = dayKey()

const params = new URLSearchParams(location.search)
const view = ref<View>((params.get('view') as View) || 'daily')
const stage = ref(params.get('stage') || loadStage() || '小学')
// 链接里的篇目 id 必须先对得上快照。对不上就当没这个参数：
// 之前直接把 URL 上的字符串交给 useGame，快照里没有这篇就抛错，
// 整个组件树在 setup 里炸掉 —— 一个打错的分享链接能让整页变白。
const wantedPiece = params.get('p') || ''
const knownPiece = pieces.find((x: any) => x.id === wantedPiece)
const practicePiece = ref(knownPiece ? wantedPiece : '')
const badLink = ref(knownPiece || !wantedPiece ? '' : wantedPiece)
const practicePart = ref(knownPiece
  ? Math.max(0, Math.min(Number(params.get('part') || 0), (knownPiece.parts || []).length - 1))
  : 0)
const day = (() => {
  const d = parseDayKey(params.get('d'))
  return d ? dayKey(d) : today
})()

const settings = ref(loadSettings())
const pieceById = new Map(pieces.map((p: any) => [p.id, p]))
function titleOf(rec: any) {
  const p = pieceById.get(rec.pieceId)
  return p ? p.title : rec.title
}

// 拼音是可选显示，默认关。所以读音表不在首屏包里：151 KB 的表不该为一个人不看的开关先下载。
// 打开开关时才 import，Vite 会把它切成单独的 chunk。
const readings = ref<Record<string, { common: string }>>({})
async function ensureReadings() {
  if (Object.keys(readings.value).length) return
  const mod: any = await import('~/data/readings.json')
  readings.value = (mod.default && mod.default.chars) || mod.chars || {}
}
watch(settings, (v) => { if (v.showPinyin) ensureReadings() }, { immediate: true })
const records = ref(loadRecords())
const played = ref(loadPlayedPieces())
const replayKey = ref(0)

const mode = computed(() => (practicePiece.value ? 'practice' : 'daily'))
const gameDay = computed(() => (mode.value === 'daily' ? day : today))
const pick = computed(() => (practicePiece.value ? { pieceId: practicePiece.value, part: practicePart.value } : undefined))
// 每日题按当前学段取题池：低龄默认只遇到小学短篇，不再被课外长篇挤占。
// 已冻结的历史日期仍从 history 原样回放，不受学段切换影响。
const dailySource = computed(() => {
  const pool = pieces.filter((p: any) => p.stage === stage.value)
  return pool.length ? { ...corpus, pieces: pool } : corpus
})

const tagFilter = ref('')
const stageTags = computed(() => {
  const m = new Map<string, number>()
  for (const p of pieces) {
    if (p.stage !== stage.value) continue
    for (const t of (p.tags || [])) m.set(t, (m.get(t) || 0) + 1)
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
})
const volumes = computed(() => {
  const map = new Map<string, any[]>()
  for (const p of pieces) {
    if (p.stage !== stage.value) continue
    if (tagFilter.value && !(p.tags || []).includes(tagFilter.value)) continue
    if (!map.has(p.volume)) map.set(p.volume, [])
    map.get(p.volume)!.push(p)
  }
  return [...map.entries()]
})
const stageCount = computed(() => pieces.filter((p: any) => p.stage === stage.value && (!tagFilter.value || (p.tags || []).includes(tagFilter.value))).length)

function setStage(s: string) { stage.value = s; tagFilter.value = ''; saveStage(s) }
function play(p: any, part = 0) {
  practicePiece.value = p.id
  practicePart.value = part
  view.value = 'daily'
  replayKey.value++
  history.replaceState(null, '', '?view=daily&p=' + encodeURIComponent(p.id) + '&part=' + part)
}
function backToDaily() {
  practicePiece.value = ''
  practicePart.value = 0
  replayKey.value++
  history.replaceState(null, '', '?view=daily')
}
/** 从第 X 段跳到第 Y 段（连完整篇 / 下一段）：仍走练习模式，不碰每日题记录。 */
function playPart(v: { pieceId: string, part: number }) {
  const p = pieceById.get(v.pieceId)
  if (!p) return
  play(p, v.part)
}
function save() { saveSettings(settings.value) }
function refreshRecords() { records.value = loadRecords(); played.value = loadPlayedPieces() }

watch(view, (v) => { if (v === 'stats') refreshRecords() })

const solvedCount = computed(() => records.value.days.filter((d: any) => d.solved).length)
const dailyCount = computed(() => records.value.days.filter((d: any) => d.mode === 'daily').length)
/** 本篇最好：同一篇（含各段、每日与练习）历来连成用时最短的一条。 */
const bestTime = computed(() => {
  const m = new Map<string, number>()
  for (const r of records.value.days) {
    if (!r.solved || !(Number(r.seconds) > 0)) continue
    const prev = m.get(r.pieceId)
    if (prev === undefined || r.seconds < prev) m.set(r.pieceId, r.seconds)
  }
  return m
})
const orderCount = (r: any) => Math.max(0, Number(r.orderAttempts) || 0)

onMounted(() => { if (view.value === 'stats') refreshRecords() })
</script>

<template>
  <div class="shell">
    <SiteHeader current-site="lian" />

    <main class="main dc-page-in" id="main-content" tabindex="-1">
      <h1 class="sr-only">连词成句</h1>
      <nav class="nav view-nav" aria-label="站内视图">
        <button :class="['tab', view === 'daily' ? 'on' : '']" @click="backToDaily">{{ t('nav.daily') }}</button>
        <button :class="['tab', view === 'browse' ? 'on' : '']" @click="view = 'browse'">{{ t('nav.browse') }}</button>
        <button :class="['tab', view === 'challenge' ? 'on' : '']" @click="view = 'challenge'">{{ t('nav.challenge') }}</button>
        <button :class="['tab', view === 'stats' ? 'on' : '']" @click="view = 'stats'">{{ t('nav.stats') }}</button>
        <button :class="['tab', view === 'help' ? 'on' : '']" @click="view = 'help'">{{ t('nav.help') }}</button>
      </nav>
      <p v-if="badLink" class="notice">
        {{ tf('notice.badLink', { id: badLink }) }}
        {{ t('notice.maybeVersion') }}<a href="#" @click.prevent="view = 'browse'">{{ t('notice.browse') }}</a>{{ t('notice.pickTail') }}
      </p>
      <div v-if="view === 'daily' && mode === 'daily'" class="stages daily-stages">
        <span class="dim">今天玩哪个学段：</span>
        <button v-for="s in ['小学', '初中', '高中']" :key="s"
          :class="['pill', stage === s ? 'on' : '']" @click="setStage(s)">{{ s }}</button>
      </div>
      <GameView
        v-if="view === 'daily'"
        :key="stage + '|' + gameDay + '|' + practicePiece + '|' + replayKey"
        :source="mode === 'daily' ? dailySource : corpus"
        :day="gameDay"
        :mode="mode"
        :pick="pick"
        :readings="readings.value"
        :show-target="settings.showTarget"
        :show-pinyin="settings.showPinyin"
        @replay="backToDaily"
        @next-part="playPart"
      />

      <ChallengeView
        v-else-if="view === 'challenge'"
        :source="corpus"
        :day="today"
        :readings="readings.value"
        :show-target="settings.showTarget"
        :show-pinyin="settings.showPinyin"
      />

      <section v-else-if="view === 'browse'" class="panel">
        <h2>{{ t('browse.title') }}</h2>
        <p class="lead">{{ tf('browse.lead', { count: corpus.count }) }}</p>
        <p v-if="corpus.skipped && corpus.skipped.length" class="dim excluded">
          {{ t('browse.skipped') }}
          <span v-for="s in corpus.skipped" :key="s.id">{{ s.title }}：{{ s.reason }}</span>
        </p>
        <div class="stages">
          <button v-for="s in ['小学', '初中', '高中']" :key="s"
            :class="['pill', stage === s ? 'on' : '']" @click="setStage(s)">{{ s }}</button>
          <span class="dim">{{ tf('browse.count', { n: stageCount }) }}</span>
        </div>
        <div v-if="stageTags.length" class="stages theme-row">
          <span class="dim theme-label">主题</span>
          <button :class="['pill', tagFilter === '' ? 'on' : '']" @click="tagFilter = ''">全部</button>
          <button v-for="[tg, n] in stageTags" :key="tg" :class="['pill', tagFilter === tg ? 'on' : '']" @click="tagFilter = tagFilter === tg ? '' : tg">{{ tg }} {{ n }}</button>
        </div>
        <div v-for="[vol, list] in volumes" :key="vol" class="vol">
          <h3>{{ vol }}</h3>
          <ul>
            <li v-for="p in list" :key="p.id">
              <button class="piece" @click="play(p, 0)">
                <b>{{ p.title }}</b>
                <span class="dim">{{ p.dynasty }} · {{ p.author }}</span>
                <span class="tags">
                  <span class="tag">{{ tf('browse.units', { n: p.totalUnits }) }}</span>
                  <span class="tag">{{ tf('browse.chars', { n: p.totalChars }) }}</span>
                  <span v-if="p.parts.length > 1" class="tag">{{ tf('browse.parts', { n: p.parts.length }) }}</span>
                  <span v-if="played[p.id]" class="tag played">{{ tf('browse.played', { n: played[p.id] }) }}</span>
                </span>
              </button>
              <button v-for="pt in p.parts.slice(1)" :key="pt.index" class="partbtn" @click="play(p, pt.index)">
                {{ tf('browse.partN', { n: pt.index + 1 }) }}
              </button>
            </li>
          </ul>
        </div>
      </section>

      <section v-else-if="view === 'stats'" class="panel">
        <h2>{{ t('nav.stats') }}</h2>
        <p class="lead">{{ t('stats.lead') }}</p>
        <div class="nums">
          <div><b>{{ dailyCount }}</b><span>{{ t('stats.daily') }}</span></div>
          <div><b>{{ solvedCount }}</b><span>{{ t('stats.solved') }}</span></div>
          <div><b>{{ records.streak }}</b><span>{{ t('stats.streak') }}</span></div>
        </div>
        <h3>{{ t('stats.recent') }}</h3>
        <ul class="recent">
          <li v-for="(r, i) in records.days.slice(-12).reverse()" :key="i">
            <span class="dim">{{ r.mode === 'daily' ? r.day : t('stats.practice') }}</span>
            <b>{{ titleOf(r) }}</b>
            <span class="dim">{{ tf('stats.line', { units: r.units, mistakes: r.mistakes, state: r.solved ? t('stats.done') : t('stats.undone') }) }}</span>
            <span class="dim">{{ tf('stats.time', { time: fmtTime(Number(r.seconds) || 0) }) }} · {{ tf('stats.orders', { n: orderCount(r) }) }}</span>
            <span v-if="bestTime.has(r.pieceId)" class="dim">{{ tf('stats.best', { time: fmtTime(bestTime.get(r.pieceId)!) }) }}</span>
          </li>
          <li v-if="!records.days.length" class="dim">{{ t('stats.empty') }}</li>
        </ul>
        <h3>{{ t('stats.settings') }}</h3>
        <label class="opt"><input type="checkbox" v-model="settings.showTarget" @change="save"> {{ t('stats.optTarget') }}</label>
        <label class="opt"><input type="checkbox" v-model="settings.showPinyin" @change="save"> {{ t('stats.optPinyin') }}</label>
        <p class="dim">{{ t('stats.optNote') }}</p>
      </section>

      <section v-else class="panel">
        <h2>{{ t('nav.help') }}</h2>
        <ol class="rules">
          <li><b>{{ t('help.r1b') }}</b>{{ t('help.r1a') }}<em>{{ t('help.r1em') }}</em>{{ t('help.r1z') }}</li>
          <li><b>{{ t('help.r2b') }}</b>{{ t('help.r2') }}</li>
          <li><b>{{ t('help.r3b') }}</b>{{ t('help.r3') }}<code>?d=2026-10-01</code>。</li>
          <li><b>{{ t('help.r4b') }}</b>{{ t('help.r4') }}</li>
        </ol>
        <p class="lead">
          {{ t('help.lead') }}
          <a href="https://diuci.com/legal/">{{ t('help.legal') }}</a>
        </p>
      </section>
    </main>

    <SiteFooter />

    <MobileTabBar current-site="lian" />
  </div>
</template>

<style scoped>
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.shell{min-height:100%;display:flex;flex-direction:column}
/* 顶栏/页脚/圆钮样式单源 core/chrome.css（v3）——这里只留本站特有的视图 tab。 */
.nav{display:flex;gap:8px}
/* v2.2（第三轮 UI 归一）：视图 tab 由衬线小方块改为全站统一 46px 胶囊，朱砂实底表示当前视图 */
.tab{
  border:1px solid var(--line);background:var(--surface);color:var(--ink-soft);cursor:pointer;
  font-family:var(--round);font-size:15px;min-height:48px;padding:0 20px;border-radius:999px;
  letter-spacing:.02em;white-space:nowrap;transition:border-color .18s,color .18s,background-color .18s
}
.tab:hover{color:var(--cinnabar);border-color:var(--cinnabar)}
.tab.on{background:var(--cinnabar);border-color:var(--cinnabar);color:var(--on-accent)}
.langs{display:flex;gap:8px;margin-top:6px}
/* 本站顶栏比别站多一组视图 tab：≤560px 站名文字让位（印章保留），tab 行可滑动兜底，
   不许把布局视口撑出横向溢出（实测会连带 fixed 底栏一起跑出屏）。 */
@media (max-width:560px){
  .dc-brand-tx{display:none}
}
.nav{display:flex;gap:8px;min-width:0;overflow-x:auto;scrollbar-width:none}
.view-nav{max-width:760px;margin:14px auto 2px;padding:0 var(--dc-gutter)}
.nav::-webkit-scrollbar{display:none}
.tab{flex:none}
/* 本站顶栏比别站多一组视图 tab，乐园整组 ≤1080px 让位（chrome 的 768 断点之上） */
@media (max-width:1080px){ .dc-nav-links{display:none} }
.main{flex:1;padding-bottom:20px}
.notice{
  margin:0 0 14px;padding:10px 14px;border-radius:var(--radius-sm);
  border:1px solid var(--line);background:var(--surface-3);
  font-size:13.5px;color:var(--ink-soft);line-height:1.7
}
.notice a{color:var(--cinnabar)}
.panel{max-width:var(--dc-container);margin:0 auto;padding:var(--dc-card-pad)}
.panel h2{font-family:var(--round);font-size:24px;margin:0 0 8px}
.panel h3{font-family:var(--round);font-size:17px;margin:18px 0 8px}
.lead{color:var(--ink-soft);font-size:15px;margin:0 0 14px;line-height:1.75}
.dim{color:var(--ink-faint);font-size:13.5px}
.excluded span{display:inline-block;margin-right:10px}
.stages{display:flex;gap:8px;align-items:center;margin-bottom:6px}
.theme-row{flex-wrap:wrap;margin-top:10px}
.theme-label{margin-right:2px}
.pill{
  border:1px solid var(--line);background:var(--surface);color:var(--ink-soft);
  border-radius:999px;min-height:44px;padding:0 16px;cursor:pointer;font-family:var(--round);font-size:14.5px;
  display:inline-flex;align-items:center
}
.pill.on{background:var(--cinnabar);border-color:var(--cinnabar);color:var(--on-accent)}
.vol h3{margin:20px 0 8px;font-family:var(--round);font-size:18px}
.vol ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.piece{
  width:100%;min-height:52px;text-align:left;display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;
  border:1px solid var(--line);background:var(--surface);border-radius:var(--dc-card-radius);padding:10px 16px;cursor:pointer;
  transition:border-color .18s,transform .18s
}
.piece:hover{border-color:var(--cinnabar);transform:translateY(-1px)}
.piece b{font-family:var(--brush);font-size:18px;font-weight:600}
.tags{display:flex;gap:6px;margin-left:auto}
.tag{font-size:13px;color:var(--ink-faint);border:1px solid var(--line);border-radius:999px;padding:2px 10px}
.tag.played{color:var(--celadon);border-color:var(--celadon)}
.partbtn{
  border:1px dashed var(--line);background:none;color:var(--ink-faint);border-radius:999px;
  min-height:44px;padding:0 16px;font-size:14px;cursor:pointer;margin-top:4px;display:inline-flex;align-items:center
}
.nums{display:flex;gap:10px;margin:14px 0}
.nums div{flex:1;border:1px solid var(--line);border-radius:var(--radius);padding:14px 12px;text-align:center;background:var(--surface)}
.nums b{display:block;font-family:var(--round);font-size:24px}
.nums span{font-size:13px;color:var(--ink-faint)}
.recent{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;font-size:13px}
.recent li{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;border-bottom:1px dashed var(--line);padding:6px 0}
.opt{display:flex;gap:10px;align-items:center;min-height:44px;font-size:15px;margin:4px 0;cursor:pointer;max-width:max-content}
.opt input{width:20px;height:20px;accent-color:var(--cinnabar)}
.rules{padding-left:20px;line-height:1.95;font-size:15px}
.rules b{font-family:var(--round)}
.rules em{font-style:normal;border-bottom:2px solid var(--gold)}
code{background:var(--tag-bg);padding:1px 6px;border-radius:6px;font-size:13px}
/* 页脚样式单源 core/chrome.css（v3） */
/* 乐园那一排与窄屏处理：chrome 768 断点 + 本站 1080 让位（上方） */
@media (max-width:430px){
  .nav{gap:6px}
  .tab{padding:0 14px;font-size:14px;min-height:44px}
}
</style>
