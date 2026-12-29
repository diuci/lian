<script setup lang="ts">
import { t, tf } from '~/logic/locale'

const props = defineProps<{
  units: string[]
  found: number[]
  phase: 'find' | 'order' | 'done'
  order: number[]
  picked: number
  wrongAt?: number
  readings: Record<string, { common: string }>
  showTarget: boolean
  showPinyin: boolean
}>()
const emit = defineEmits<{ (e: 'pick', i: number): void }>()

function text(unitIndex: number) { return props.units[unitIndex] }
function plain(unitIndex: number) { return props.units[unitIndex] }
function pinyin(unitIndex: number) {
  return [...plain(unitIndex)].map((ch) => props.readings[ch]?.common || '').join(' ')
}
</script>

<template>
  <div class="strands">
    <template v-if="phase === 'find'">
      <div class="head">
        <b>{{ t('strand.findTitle') }}</b>
        <span class="dim">{{ tf('strand.found', { got: found.length, total: units.length }) }}</span>
      </div>
      <ol class="list">
        <li
          v-for="(u, i) in units"
          :key="i"
          :class="['row', found.includes(i) ? 'done' : '']"
          :data-unit="i"
        >
          <span class="no">{{ i + 1 }}</span>
          <span v-if="showTarget" class="txt">
            {{ text(i) }}
            <em v-if="showPinyin" class="pyline">{{ pinyin(i) }}</em>
          </span>
          <span v-else class="txt dim">{{ tf('strand.chars', { n: plain(i).length }) }}</span>
          <span v-if="found.includes(i)" class="tick">{{ t('strand.done') }}</span>
        </li>
      </ol>
    </template>

    <template v-else>
      <div class="head">
        <b>{{ t('strand.orderTitle') }}</b>
        <span class="dim">{{ t('strand.orderHint') }}</span>
      </div>
      <ol class="list order">
        <li
          v-for="(u, i) in order"
          :key="i"
          :class="['row', 'swappable', picked === i ? 'picked' : '', wrongAt === i ? 'wrong' : '', phase === 'done' ? 'done' : '']"
          :data-unit="u"
          :data-pos="i"
          @click="emit('pick', i)"
        >
          <span class="no">{{ i + 1 }}</span>
          <span class="txt">
            {{ text(u) }}
            <em v-if="showPinyin" class="pyline">{{ pinyin(u) }}</em>
          </span>
        </li>
      </ol>
    </template>
  </div>
</template>

<style scoped>
.strands{margin-top:18px}
.head{display:flex;align-items:baseline;gap:10px;margin-bottom:8px}
.head b{font-family:var(--round);font-size:15px;letter-spacing:.06em}
.dim{color:var(--ink-faint);font-size:13px}
.list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.row{
  display:flex;align-items:flex-start;gap:10px;
  padding:9px 12px;border:1px solid var(--line);border-radius:var(--radius-sm);
  background:var(--surface);
}
.row.done{border-color:var(--celadon);background:var(--wash-3)}
.row.picked{border-color:var(--cinnabar);background:var(--wash-2)}
.row.wrong{border-color:var(--gold);background:var(--wash-1);box-shadow:inset 3px 0 0 var(--gold)}
.no{
  flex:none;width:22px;font-size:13px;color:var(--ink-faint);
  font-family:var(--serif);padding-top:2px
}
.txt{font-family:var(--brush);font-size:17px;line-height:1.5;flex:1}
.pyline{display:block;font-style:normal;font-size:13px;color:var(--ink-faint);letter-spacing:.02em}
.tick{flex:none;font-size:13px;color:var(--celadon)}
.swappable{cursor:pointer}
</style>
