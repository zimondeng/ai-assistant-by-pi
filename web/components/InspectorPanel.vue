<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ChatMessage, Guide } from '../types'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  selectedMessage: Extract<ChatMessage, { role: 'assistant' }> | null
  guides: Guide[]
  highlightedGuideId: string
  busy: boolean
  loadingGuides: boolean
}>()

const emit = defineEmits<{
  askSample: [question: string]
  copy: [text: string, label: string]
}>()

const expandedId = ref('')

watch(
  () => props.highlightedGuideId,
  id => {
    if (id) expandedId.value = id
  }
)

const firstCall = computed(() => props.selectedMessage?.meta?.calls?.[0] ?? null)

const pipelineSteps = computed(() => {
  const msg = props.selectedMessage
  if (!msg) return []
  const call = firstCall.value
  const hitCount = call?.ids?.length ?? 0
  return [
    {
      label: '请求接入',
      state: 'done' as const,
      detail: 'POST /api/chat',
      meta: msg.traceId ? msg.traceId.slice(0, 8) + '…' : '—',
    },
    {
      label: '只读检索 searchKnowledge',
      state: call ? (call.ok ? ('done' as const) : ('error' as const)) : msg.status === 'error' ? ('error' as const) : ('done' as const),
      detail: call ? (call.ok ? `命中 ${hitCount} 条指南` : '检索异常') : '未完成检索',
      meta: call ? `${call.ms} ms` : '—',
    },
    {
      label: '实时模型判定 ID',
      state: msg.status === 'error' ? ('error' as const) : ('done' as const),
      detail: msg.meta ? `输出：${msg.meta.selectedId}` : '调用中断',
      meta: msg.meta?.model ?? '—',
    },
    {
      label: '原文回填与硬核验',
      state: msg.status === 'grounded' ? ('done' as const) : msg.status === 'missing' ? ('warn' as const) : ('error' as const),
      detail:
        msg.status === 'grounded'
          ? `已提取原文（${msg.sources.map(s => s.id).join(', ')}）`
          : msg.status === 'missing'
            ? '无匹配依据，执行保守拒答'
            : '返回 HTTP 503，未落盘异常原文',
      meta: msg.meta ? `${msg.meta.ms} ms` : '—',
    },
  ]
})

function toggleGuide(id: string) {
  expandedId.value = expandedId.value === id ? '' : id
}

function sampleQuestionFor(guide: Guide) {
  if (guide.id === 'bj-replace') return '社保卡丢了怎么补办？'
  if (guide.id === 'bj-unlock') return '北京社保卡怎么解除挂失？'
  if (guide.id === 'sh-replace') return '上海市社保卡怎么补办？'
  if (guide.id === 'sh-damaged') return '上海社保卡损坏怎么换卡？'
  return `${guide.region}${guide.title}怎么办理？`
}
</script>

<template>
  <aside class="inspector" aria-label="执行链路与知识库">
    <section class="panel-section">
      <div class="section-head">
        <h3>本轮执行链路</h3>
        <span v-if="selectedMessage?.meta" class="mono meta-pill tabular">{{ selectedMessage.meta.ms }} ms</span>
      </div>

      <div v-if="busy" class="pipeline-skeleton">
        <div class="skel-row" />
        <div class="skel-row short" />
        <div class="skel-row" />
      </div>

      <div v-else-if="selectedMessage" class="pipeline">
        <div v-for="(step, idx) in pipelineSteps" :key="step.label" class="pipe-step">
          <div class="pipe-rail">
            <span :class="['pipe-dot', `is-${step.state}`]" />
            <span v-if="idx < pipelineSteps.length - 1" class="pipe-line" />
          </div>
          <div class="pipe-content">
            <div class="pipe-top">
              <span class="pipe-title">{{ step.label }}</span>
              <span class="pipe-meta mono">{{ step.meta }}</span>
            </div>
            <div class="pipe-detail">{{ step.detail }}</div>
          </div>
        </div>
        <div v-if="selectedMessage.traceId" class="trace-copy-row">
          <span class="mono trace-id">{{ selectedMessage.traceId }}</span>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            @click="emit('copy', selectedMessage.traceId, 'traceId')"
          >
            <AppIcon name="copy" :size="13" />
            复制
          </button>
        </div>
      </div>

      <p v-else class="empty-hint">发送一条问题或点击左侧示例后，这里会实时展示 Pi Agent 的检索、选 ID 与原文核验链路。</p>
    </section>

    <section class="panel-section grow">
      <div class="section-head">
        <h3>知识库指南</h3>
        <span class="badge badge-neutral tabular">{{ guides.length }} 条</span>
      </div>

      <div v-if="loadingGuides" class="pipeline-skeleton">
        <div class="skel-row" />
        <div class="skel-row" />
      </div>

      <div v-else-if="guides.length" class="guide-list">
        <article
          v-for="guide in guides"
          :key="guide.id"
          :class="['guide-item', { active: expandedId === guide.id, cited: highlightedGuideId === guide.id }]"
        >
          <button
            type="button"
            class="guide-trigger"
            :aria-expanded="expandedId === guide.id"
            @click="toggleGuide(guide.id)"
          >
            <div class="guide-head-left">
              <span class="guide-region">{{ guide.region }}</span>
              <span class="guide-title">{{ guide.title }}</span>
            </div>
            <AppIcon :name="expandedId === guide.id ? 'chevron-down' : 'chevron-right'" :size="14" />
          </button>
          <div class="guide-sub-row">
            <span class="mono guide-id">{{ guide.id }}</span>
            <span v-if="highlightedGuideId === guide.id" class="badge badge-ok">本轮引用</span>
          </div>
          <div v-if="expandedId === guide.id" class="guide-expand">
            <p class="guide-body">{{ guide.body }}</p>
            <div class="guide-kw">
              <span v-for="kw in guide.keywords.split('|')" :key="kw" class="kw-chip">{{ kw }}</span>
            </div>
            <div class="guide-foot">
              <span class="guide-src">{{ guide.source }}</span>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                @click="emit('askSample', sampleQuestionFor(guide))"
              >
                <AppIcon name="play" :size="12" />
                试问
              </button>
            </div>
          </div>
        </article>
      </div>

      <p v-else class="empty-hint">暂未读取到知识库数据，请检查本地 MySQL 与后端 3100 端口。</p>
    </section>

    <section class="panel-section compact-guard">
      <div class="guard-title">
        <AppIcon name="shield" :size="14" />
        安全与边界
      </div>
      <ul class="guard-list">
        <li>仅注册只读工具 <span class="mono">searchKnowledge</span></li>
        <li>模型仅输出指南 ID，正文由宿主机提取</li>
        <li>trace 日志不写问题原文、答案与 API Key</li>
      </ul>
    </section>
  </aside>
</template>

<style scoped>
.inspector {
  background: var(--bg-rail);
  border-left: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow-y: auto;
}

.panel-section {
  padding: 13px 16px;
  border-bottom: 1px solid var(--line);
}

.panel-section.grow {
  flex: 1;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.section-head h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.meta-pill {
  font-size: 12px;
  color: var(--ink-muted);
}

.empty-hint {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ink-muted);
}

.pipeline {
  display: flex;
  flex-direction: column;
}

.pipe-step {
  display: grid;
  grid-template-columns: 16px 1fr;
  gap: 10px;
}

.pipe-rail {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.pipe-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  margin-top: 5px;
  flex-shrink: 0;
  background: var(--line-strong);
}

.pipe-dot.is-done {
  background: var(--ok);
}

.pipe-dot.is-warn {
  background: var(--warn);
}

.pipe-dot.is-error {
  background: var(--err);
}

.pipe-line {
  width: 1px;
  flex: 1;
  min-height: 16px;
  background: var(--line-strong);
  margin: 3px 0;
}

.pipe-content {
  padding-bottom: 9px;
  min-width: 0;
}

.pipe-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.pipe-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink);
}

.pipe-meta {
  font-size: 11.5px;
  color: var(--ink-muted);
  white-space: nowrap;
}

.pipe-detail {
  font-size: 12px;
  color: var(--ink-secondary);
  margin-top: 2px;
  overflow-wrap: anywhere;
}

.trace-copy-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 4px;
  padding: 6px 8px;
  background: var(--bg-surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
}

.trace-id {
  font-size: 11px;
  color: var(--ink-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.guide-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.guide-item {
  background: var(--bg-surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  padding: 8px 11px;
  transition: border-color 150ms var(--ease);
}

.guide-item.cited {
  border-color: var(--ok-line);
  background: #fbfefd;
}

.guide-item.active {
  border-color: var(--accent-line);
}

.guide-trigger {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  text-align: left;
  color: var(--ink);
}

.guide-head-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.guide-region {
  font-size: 11.5px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: var(--accent-soft);
  color: var(--accent-ink);
  flex-shrink: 0;
}

.guide-title {
  font-size: 13px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.guide-sub-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 4px;
}

.guide-id {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.guide-expand {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--line-soft);
}

.guide-body {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--ink-secondary);
}

.guide-kw {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 8px;
}

.kw-chip {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: var(--bg-subtle);
  border: 1px solid var(--line-soft);
  color: var(--ink-muted);
}

.guide-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 10px;
}

.guide-src {
  font-size: 11px;
  color: var(--ink-muted);
}

.compact-guard {
  border-bottom: 0;
}

.guard-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--accent-ink);
  margin-bottom: 8px;
}

.guard-list {
  margin: 0;
  padding-left: 16px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--ink-secondary);
}

.pipeline-skeleton {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.skel-row {
  height: 14px;
  border-radius: 6px;
  background: linear-gradient(90deg, #dde5eb 25%, #e9eff3 50%, #dde5eb 75%);
  background-size: 200% 100%;
  animation: shimmer 1.2s ease-in-out infinite;
}

.skel-row.short {
  width: 68%;
}

@keyframes shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}
</style>
