<script setup lang="ts">
import { computed, ref } from 'vue'
import type { TraceRecord } from '../types'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  traces: TraceRecord[]
  loading: boolean
}>()

const emit = defineEmits<{
  refresh: []
  copy: [text: string, label: string]
}>()

type Filter = 'all' | 'hit' | 'miss' | 'error'
const filter = ref<Filter>('all')

function categoryOf(t: TraceRecord): Exclude<Filter, 'all'> {
  if (t.status >= 400) return 'error'
  const hasHit = t.calls.some(c => c.ids.length > 0)
  return hasHit ? 'hit' : 'miss'
}

const stats = computed(() => {
  const total = props.traces.length
  const hits = props.traces.filter(t => categoryOf(t) === 'hit').length
  const misses = props.traces.filter(t => categoryOf(t) === 'miss').length
  const errors = props.traces.filter(t => categoryOf(t) === 'error').length
  const avgMs = total ? Math.round(props.traces.reduce((acc, t) => acc + t.ms, 0) / total) : 0
  return { total, hits, misses, errors, avgMs }
})

const filtered = computed(() => {
  if (filter.value === 'all') return props.traces
  return props.traces.filter(t => categoryOf(t) === filter.value)
})

function formatTime(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
</script>

<template>
  <div class="page-scroll">
    <div class="page-inner">
      <div class="page-head">
        <div>
          <h2>链路日志（<span class="mono">.local/trace.jsonl</span>）</h2>
          <p class="page-desc">仅记录结构化调用元数据（耗时、状态、工具命中 ID），绝不写入问题原文、答复正文或 API Key。</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" :disabled="loading" @click="emit('refresh')">
          <AppIcon name="refresh" :size="14" />
          {{ loading ? '刷新中…' : '刷新日志' }}
        </button>
      </div>

      <div class="stats-strip">
        <div class="stat-item">
          <span class="stat-label">最近请求</span>
          <span class="stat-val tabular">{{ stats.total }}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">命中依据</span>
          <span class="stat-val tabular ok">{{ stats.hits }}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">保守拒答</span>
          <span class="stat-val tabular warn">{{ stats.misses }}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">异常请求</span>
          <span class="stat-val tabular" :class="{ err: stats.errors > 0 }">{{ stats.errors }}</span>
        </div>
        <div class="stat-item">
          <span class="stat-label">平均总耗时</span>
          <span class="stat-val mono">{{ stats.avgMs }} ms</span>
        </div>
      </div>

      <section class="card-block">
        <div class="filter-bar">
          <button
            v-for="item in [
              { key: 'all', label: `全部 (${stats.total})` },
              { key: 'hit', label: `命中 (${stats.hits})` },
              { key: 'miss', label: `拒答 (${stats.misses})` },
              { key: 'error', label: `异常 (${stats.errors})` },
            ]"
            :key="item.key"
            type="button"
            :class="['filter-pill tabular', { active: filter === item.key }]"
            @click="filter = item.key as Filter"
          >
            {{ item.label }}
          </button>
        </div>

        <div v-if="loading && !traces.length" class="table-empty">正在读取本地追踪日志…</div>
        <div v-else-if="!filtered.length" class="table-empty">当前筛选条件下暂无链路记录，可在咨询台发起一次提问。</div>
        <div v-else class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>Trace ID</th>
                <th>HTTP</th>
                <th>判定</th>
                <th>工具与命中 ID</th>
                <th class="col-num">工具耗时</th>
                <th class="col-num">总耗时</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in filtered" :key="t.traceId">
                <td class="mono muted-cell nowrap">{{ formatTime(t.time) }}</td>
                <td class="trace-cell">
                  <button
                    type="button"
                    class="trace-btn mono"
                    title="点击复制完整 traceId"
                    @click="emit('copy', t.traceId, 'traceId')"
                  >
                    {{ t.traceId.slice(0, 12) }}…
                    <AppIcon name="copy" :size="12" />
                  </button>
                </td>
                <td>
                  <span :class="['badge mono', t.status < 400 ? 'badge-neutral' : 'badge-err']">{{ t.status }}</span>
                </td>
                <td>
                  <span v-if="categoryOf(t) === 'hit'" class="badge badge-ok">命中</span>
                  <span v-else-if="categoryOf(t) === 'miss'" class="badge badge-warn">拒答</span>
                  <span v-else class="badge badge-err">异常</span>
                </td>
                <td class="tool-cell">
                  <template v-if="t.calls.length">
                    <div v-for="(c, idx) in t.calls" :key="idx" class="tool-line">
                      <span class="mono tool-name">{{ c.name }}</span>
                      <span v-if="!c.ok" class="badge badge-err">失败</span>
                      <span v-else-if="c.ids.length" class="mono hit-ids">{{ c.ids.join(', ') }}</span>
                      <span v-else class="muted-cell">无匹配</span>
                    </div>
                  </template>
                  <span v-else class="muted-cell">未调用工具</span>
                </td>
                <td class="col-num mono muted-cell">
                  {{ t.calls.length ? `${t.calls[0].ms} ms` : '—' }}
                </td>
                <td class="col-num mono">{{ t.ms }} ms</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.page-scroll {
  height: 100%;
  overflow-y: auto;
  padding: 24px 28px 40px;
}

.page-inner {
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.page-head h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.015em;
}

.page-desc {
  margin: 4px 0 0;
  font-size: 13.5px;
  color: var(--ink-muted);
}

.stats-strip {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  background: var(--bg-surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
}

.stat-item {
  padding: 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  border-right: 1px solid var(--line-soft);
}

.stat-item:last-child {
  border-right: 0;
}

.stat-label {
  font-size: 12px;
  color: var(--ink-muted);
}

.stat-val {
  font-size: 20px;
  font-weight: 650;
  color: var(--ink);
  line-height: 1.2;
}

.stat-val.ok {
  color: var(--ok);
}

.stat-val.warn {
  color: var(--warn);
}

.stat-val.err {
  color: var(--err);
}

.card-block {
  background: var(--bg-surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  overflow: hidden;
}

.filter-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line-soft);
}

.filter-pill {
  height: 28px;
  padding: 0 11px;
  border: 1px solid var(--line);
  border-radius: var(--radius-pill);
  background: var(--bg-surface);
  color: var(--ink-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 140ms var(--ease), background-color 140ms var(--ease), color 140ms var(--ease);
}

.filter-pill:hover:not(.active) {
  background: var(--bg-hover);
  color: var(--ink);
}

.filter-pill.active {
  background: var(--accent-soft);
  border-color: var(--accent-line);
  color: var(--accent-ink);
}

.table-empty {
  padding: 28px 18px;
  font-size: 13px;
  color: var(--ink-muted);
  text-align: center;
}

.table-wrap {
  overflow-x: auto;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.data-table th {
  text-align: left;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-muted);
  padding: 10px 16px;
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--line-soft);
  white-space: nowrap;
}

.data-table td {
  padding: 11px 16px;
  border-bottom: 1px solid var(--line-soft);
  vertical-align: middle;
}

.data-table tbody tr:last-child td {
  border-bottom: 0;
}

.data-table tbody tr:hover {
  background: #f9fbfc;
}

.trace-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 6px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12px;
  cursor: pointer;
}

.trace-btn:hover {
  background: var(--bg-hover);
  color: var(--ink);
}

.tool-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.tool-name {
  font-size: 12px;
  color: var(--ink-secondary);
}

.hit-ids {
  font-size: 12px;
  color: var(--accent-ink);
  background: var(--accent-soft);
  padding: 1px 6px;
  border-radius: 4px;
}

.muted-cell {
  color: var(--ink-muted);
  font-size: 12.5px;
}

.nowrap {
  white-space: nowrap;
}

.col-num {
  text-align: right;
  white-space: nowrap;
}

@media (max-width: 760px) {
  .page-scroll {
    padding: 16px;
  }
  .page-head {
    flex-direction: column;
  }
  .stats-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .stat-item {
    border-bottom: 1px solid var(--line-soft);
  }
  .stat-item:nth-child(2n) {
    border-right: 0;
  }
  .stat-item:last-child {
    grid-column: 1 / -1;
    border-bottom: 0;
    border-right: 0;
  }
}
</style>
