<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import type {
  ChatMessage,
  EvalReport,
  Guide,
  PublicModelConfig,
  TabKey,
  TraceRecord,
} from './types'
import AppIcon from './components/AppIcon.vue'
import InspectorPanel from './components/InspectorPanel.vue'
import KnowledgeEvalView from './components/KnowledgeEvalView.vue'
import ModelConfigDrawer from './components/ModelConfigDrawer.vue'
import TraceLogView from './components/TraceLogView.vue'

const HIT_SAMPLES = [
  '社保卡丢了怎么补办？',
  '上海市社保卡怎么补办？',
  '上海社保卡损坏怎么换卡？',
  '北京社保卡怎么解除挂失？',
]

const GUARD_SAMPLES = [
  '广州社保卡怎么补办？',
  '社保卡补办费用是多少？',
  '我的社保卡审批通过了吗？给我链接',
  '上海社保卡能解挂吗？',
]

const activeTab = ref<TabKey>('chat')
const drawerOpen = ref(false)
const inspectorOpen = ref(true)
const mobileInspectorOpen = ref(false)

const config = ref<PublicModelConfig>({
  mode: 'live',
  baseUrl: '',
  model: 'Qwen4-35B-A3B-FP8',
  hasApiKey: false,
  keySource: 'none',
  isLoopbackBaseUrl: false,
  normalizedBaseUrl: '',
})

const guides = ref<Guide[]>([])
const loadingGuides = ref(false)
const evalReport = ref<EvalReport>({ exists: false })
const loadingEval = ref(false)
const traces = ref<TraceRecord[]>([])
const loadingTraces = ref(false)
const apiOffline = ref(false)

const question = ref('')
const busy = ref(false)
const messages = ref<ChatMessage[]>([])
const selectedMsgId = ref('')
const highlightedGuideId = ref('')
const scrollEl = ref<HTMLElement | null>(null)
const inputEl = ref<HTMLTextAreaElement | null>(null)

const toastText = ref('')
let toastTimer: number | undefined

function showToast(msg: string) {
  toastText.value = msg
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toastText.value = ''
  }, 2400)
}

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text)
    showToast(`已复制 ${label}`)
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    document.body.removeChild(area)
    showToast(`已复制 ${label}`)
  }
}

const selectedAssistant = computed<Extract<ChatMessage, { role: 'assistant' }> | null>(() => {
  if (selectedMsgId.value) {
    const hit = messages.value.find(m => m.id === selectedMsgId.value && m.role === 'assistant')
    if (hit && hit.role === 'assistant') return hit
  }
  for (let i = messages.value.length - 1; i >= 0; i--) {
    const m = messages.value[i]
    if (m.role === 'assistant') return m
  }
  return null
})

const canSubmit = computed(() => !busy.value && question.value.trim().length > 0 && question.value.length <= 500)

const engineSummary = computed(() => {
  return `实时模型 · ${config.value.model}`
})

async function fetchConfig() {
  try {
    const res = await fetch('/api/model/config')
    if (res.ok) {
      config.value = await res.json()
      apiOffline.value = false
    } else {
      apiOffline.value = true
    }
  } catch {
    apiOffline.value = true
  }
}

async function fetchGuides() {
  loadingGuides.value = true
  try {
    const res = await fetch('/api/guides')
    if (res.ok) {
      const data = await res.json()
      guides.value = Array.isArray(data.guides) ? data.guides : []
    }
  } finally {
    loadingGuides.value = false
  }
}

async function fetchEval() {
  loadingEval.value = true
  try {
    const res = await fetch('/api/evals/latest')
    if (res.ok) {
      evalReport.value = await res.json()
    }
  } finally {
    loadingEval.value = false
  }
}

async function fetchTraces() {
  loadingTraces.value = true
  try {
    const res = await fetch('/api/traces?limit=50')
    if (res.ok) {
      const data = await res.json()
      traces.value = Array.isArray(data.items) ? data.items : []
    }
  } finally {
    loadingTraces.value = false
  }
}

async function refreshAllData() {
  await Promise.all([fetchConfig(), fetchGuides(), fetchEval(), fetchTraces()])
}

function makeLocalId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

async function scrollToBottom() {
  await nextTick()
  if (scrollEl.value) {
    scrollEl.value.scrollTo({ top: scrollEl.value.scrollHeight, behavior: 'smooth' })
  }
}

async function sendQuestion(raw?: string) {
  const text = (raw ?? question.value).trim()
  if (!text || busy.value || text.length > 500) return

  activeTab.value = 'chat'
  question.value = ''
  busy.value = true
  apiOffline.value = false

  messages.value.push({
    id: makeLocalId(),
    role: 'user',
    text,
    createdAt: Date.now(),
  })
  await scrollToBottom()

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: text }),
    })
    const data = await response.json()
    const replyId = makeLocalId()
    if (response.ok) {
      const isHit = Array.isArray(data.sources) && data.sources.length > 0
      messages.value.push({
        id: replyId,
        role: 'assistant',
        status: isHit ? 'grounded' : 'missing',
        text: data.answer,
        sources: data.sources ?? [],
        traceId: data.traceId ?? '',
        createdAt: Date.now(),
        meta: data.meta,
      })
      highlightedGuideId.value = isHit ? data.sources[0].id : ''
    } else {
      messages.value.push({
        id: replyId,
        role: 'assistant',
        status: 'error',
        text: data.error || '服务暂不可用，请检查模型配置与本地服务。',
        sources: [],
        traceId: data.traceId ?? '',
        createdAt: Date.now(),
      })
      highlightedGuideId.value = ''
    }
    selectedMsgId.value = replyId
    void fetchTraces()
  } catch {
    apiOffline.value = true
    const replyId = makeLocalId()
    messages.value.push({
      id: replyId,
      role: 'assistant',
      status: 'error',
      text: '连接本地后端失败，请确认 3100 端口 Fastify 服务已启动。',
      sources: [],
      traceId: '',
      createdAt: Date.now(),
    })
    selectedMsgId.value = replyId
  } finally {
    busy.value = false
    await scrollToBottom()
    await nextTick()
    inputEl.value?.focus()
  }
}

function handleComposerKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    void sendQuestion()
  }
}

function selectAssistant(msg: Extract<ChatMessage, { role: 'assistant' }>, focusGuideId?: string) {
  selectedMsgId.value = msg.id
  highlightedGuideId.value = focusGuideId ?? msg.sources[0]?.id ?? ''
  if (window.innerWidth < 1080) {
    mobileInspectorOpen.value = true
  } else {
    inspectorOpen.value = true
  }
}

function clearChat() {
  messages.value = []
  selectedMsgId.value = ''
  highlightedGuideId.value = ''
  question.value = ''
  inputEl.value?.focus()
}

function toggleInspector() {
  if (window.innerWidth < 1080) {
    mobileInspectorOpen.value = !mobileInspectorOpen.value
  } else {
    inspectorOpen.value = !inspectorOpen.value
  }
}

function onConfigUpdated(next: PublicModelConfig, message: string) {
  config.value = next
  showToast(message)
}

function formatClock(ts: number) {
  return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

onMounted(() => {
  void refreshAllData()
})
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">
            <path d="M12 2.8 19.5 5.8v5.9c0 5-3.1 8.5-7.5 10-4.4-1.5-7.5-5-7.5-10V5.8L12 2.8z" />
            <path d="m8.8 12.2 2.2 2.2 4.3-4.5" />
          </svg>
        </div>
        <div class="brand-text">
          <span class="brand-title">社保卡咨询台</span>
          <span class="brand-sub">Pi Agent · 政务问答 MVP</span>
        </div>
      </div>

      <nav class="nav-tabs" aria-label="主导航">
        <button
          type="button"
          :class="['nav-tab', { active: activeTab === 'chat' }]"
          :aria-current="activeTab === 'chat' ? 'page' : undefined"
          @click="activeTab = 'chat'"
        >
          <AppIcon name="message" :size="15" />
          <span>智能咨询</span>
        </button>
        <button
          type="button"
          :class="['nav-tab', { active: activeTab === 'knowledge' }]"
          :aria-current="activeTab === 'knowledge' ? 'page' : undefined"
          @click="activeTab = 'knowledge'; fetchGuides(); fetchEval()"
        >
          <AppIcon name="book" :size="15" />
          <span>知识与评测</span>
        </button>
        <button
          type="button"
          :class="['nav-tab', { active: activeTab === 'traces' }]"
          :aria-current="activeTab === 'traces' ? 'page' : undefined"
          @click="activeTab = 'traces'; fetchTraces()"
        >
          <AppIcon name="activity" :size="15" />
          <span>链路日志</span>
        </button>
      </nav>

      <div class="topbar-actions">
        <button
          type="button"
          class="model-pill live"
          @click="drawerOpen = true"
        >
          <span class="status-dot is-live" />
          <span class="pill-label">{{ engineSummary }}</span>
          <AppIcon name="settings" :size="14" class="pill-gear" />
        </button>

        <button
          v-if="activeTab === 'chat'"
          type="button"
          class="btn btn-secondary btn-icon inspector-btn"
          :title="inspectorOpen ? '收起链路面板' : '展开链路面板'"
          aria-label="切换链路与知识库面板"
          @click="toggleInspector"
        >
          <AppIcon name="panel-right" :size="16" />
        </button>
      </div>
    </header>

    <div v-if="apiOffline" class="offline-bar" role="alert">
      <AppIcon name="alert" :size="15" />
      <span>未检测到本地后端（<span class="mono">127.0.0.1:3100</span>），请确认已运行 <span class="mono">npm run api</span>。</span>
      <button type="button" class="btn btn-secondary btn-sm" @click="refreshAllData">重试连接</button>
    </div>

    <main v-show="activeTab === 'chat'" :class="['chat-layout', { 'rail-closed': !inspectorOpen }]">
      <div class="chat-main">
        <div class="notice-strip">
          <AppIcon name="info" :size="14" class="notice-icon" />
          <span>默认查询北京，可在问题中注明上海。仅含模拟指南。问题会发送至模型服务，问答会存入本地 MySQL，请勿输入个人信息。</span>
          <button
            v-if="messages.length"
            type="button"
            class="btn btn-ghost btn-sm clear-btn"
            @click="clearChat"
          >
            <AppIcon name="trash" :size="13" />
            清空对话
          </button>
        </div>

        <div ref="scrollEl" class="chat-scroll" aria-live="polite">
          <div class="chat-inner">
            <section v-if="!messages.length" class="welcome-state">
              <div class="welcome-head">
                <h1>社保卡业务咨询</h1>
                <p>
                  基于 <span class="mono">Pi Agent Core</span> 的受控问答演示。每次提问先调用只读
                  <span class="mono">searchKnowledge</span> 检索本地 MySQL，模型仅输出指南 ID，正文与来源由宿主机核验后回填。
                </p>
              </div>

              <div class="model-callout">
                <div class="callout-info">
                  <span class="status-dot is-live" />
                  <span v-if="config.normalizedBaseUrl">
                    当前实时模型 <strong class="mono">{{ config.model }}</strong>（<span class="mono">{{ config.normalizedBaseUrl }}</span>）
                  </span>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" @click="drawerOpen = true">
                  <AppIcon name="plug" :size="14" />
                  调整模型
                </button>
              </div>

              <div class="sample-group">
                <div class="sample-label">可命中模拟指南</div>
                <div class="sample-chips">
                  <button
                    v-for="q in HIT_SAMPLES"
                    :key="q"
                    type="button"
                    class="sample-chip"
                    :disabled="busy"
                    @click="sendQuestion(q)"
                  >
                    <AppIcon name="search" :size="13" class="chip-icon" />
                    {{ q }}
                  </button>
                </div>
              </div>

              <div class="sample-group">
                <div class="sample-label">越界与保守拒答验证</div>
                <div class="sample-chips">
                  <button
                    v-for="q in GUARD_SAMPLES"
                    :key="q"
                    type="button"
                    class="sample-chip is-guard"
                    :disabled="busy"
                    @click="sendQuestion(q)"
                  >
                    <AppIcon name="shield" :size="13" class="chip-icon" />
                    {{ q }}
                  </button>
                </div>
              </div>
            </section>

            <div v-else class="msg-list">
              <template v-for="msg in messages" :key="msg.id">
                <div v-if="msg.role === 'user'" class="msg-row is-user">
                  <div class="user-bubble">{{ msg.text }}</div>
                  <div class="msg-time mono">{{ formatClock(msg.createdAt) }}</div>
                </div>

                <article
                  v-else
                  :class="['assistant-card', { selected: selectedAssistant?.id === msg.id, 'is-err': msg.status === 'error' }]"
                  @click="selectAssistant(msg)"
                >
                  <div class="assistant-head">
                    <div class="assistant-badges">
                      <span v-if="msg.status === 'grounded'" class="badge badge-ok">
                        <AppIcon name="check-circle" :size="12" />
                        依据已核验
                      </span>
                      <span v-else-if="msg.status === 'missing'" class="badge badge-warn">
                        <AppIcon name="alert" :size="12" />
                        保守拒答
                      </span>
                      <span v-else class="badge badge-err">
                        <AppIcon name="x-circle" :size="12" />
                        调用失败
                      </span>
                      <span v-if="msg.meta" class="meta-text mono">
                        {{ msg.meta.model }} · {{ msg.meta.ms }} ms
                      </span>
                    </div>
                    <span class="msg-time mono">{{ formatClock(msg.createdAt) }}</span>
                  </div>

                  <p class="assistant-body">{{ msg.text }}</p>

                  <div v-if="msg.sources.length" class="source-list">
                    <button
                      v-for="s in msg.sources"
                      :key="s.id"
                      type="button"
                      class="source-item"
                      @click.stop="selectAssistant(msg, s.id)"
                    >
                      <div class="source-top">
                        <span class="source-region">{{ s.region }}</span>
                        <span class="source-title">{{ s.title }}</span>
                        <span class="mono source-id">{{ s.id }}</span>
                      </div>
                      <span class="source-note">{{ s.source }}</span>
                    </button>
                  </div>

                  <div class="assistant-foot">
                    <span v-if="msg.traceId" class="trace-chip mono">
                      trace {{ msg.traceId.slice(0, 12) }}…
                    </span>
                    <span v-else class="trace-chip">无追踪编号</span>
                    <div class="foot-actions">
                      <button
                        v-if="msg.traceId"
                        type="button"
                        class="link-btn"
                        @click.stop="copyText(msg.traceId, 'traceId')"
                      >
                        <AppIcon name="copy" :size="13" />
                        复制 traceId
                      </button>
                      <button
                        type="button"
                        class="link-btn"
                        @click.stop="selectAssistant(msg)"
                      >
                        <AppIcon name="activity" :size="13" />
                        查看链路
                      </button>
                    </div>
                  </div>
                </article>
              </template>

              <div v-if="busy" class="assistant-card loading-card" role="status">
                <div class="loading-head">
                  <span class="pulse-dot" />
                  <span>正在调用 <span class="mono">searchKnowledge</span> 并执行模型判定与核验…</span>
                </div>
                <div class="skel-bar wide" />
                <div class="skel-bar mid" />
              </div>
            </div>
          </div>
        </div>

        <footer class="composer-wrap">
          <form class="composer-box" @submit.prevent="sendQuestion()">
            <textarea
              ref="inputEl"
              v-model="question"
              class="composer-input"
              rows="2"
              maxlength="500"
              aria-label="输入社保卡咨询问题"
              placeholder="输入社保卡问题，例如：社保卡丢了怎么补办？或 上海社保卡损坏怎么换卡？"
              :disabled="busy"
              @keydown="handleComposerKeydown"
            />
            <div class="composer-bar">
              <div class="composer-meta">
                <button type="button" class="engine-link" @click="drawerOpen = true">
                  <span class="status-dot is-live" />
                  <span>{{ engineSummary }}</span>
                  <span class="engine-cta">配置</span>
                </button>
              </div>
              <div class="composer-right">
                <span class="char-count mono tabular" :class="{ warn: question.length > 450 }">
                  {{ question.length }} / 500
                </span>
                <button type="submit" class="btn btn-primary" :disabled="!canSubmit">
                  <AppIcon name="send" :size="15" />
                  {{ busy ? '查询中…' : '发送查询' }}
                </button>
              </div>
            </div>
          </form>
        </footer>
      </div>

      <InspectorPanel
        v-show="inspectorOpen"
        class="desktop-rail"
        :selected-message="selectedAssistant"
        :guides="guides"
        :highlighted-guide-id="highlightedGuideId"
        :busy="busy"
        :loading-guides="loadingGuides"
        @ask-sample="sendQuestion"
        @copy="copyText"
      />
    </main>

    <main v-show="activeTab === 'knowledge'" class="full-panel">
      <KnowledgeEvalView
        :guides="guides"
        :eval-report="evalReport"
        :loading-guides="loadingGuides"
        :loading-eval="loadingEval"
        @replay="sendQuestion"
        @refresh="fetchGuides(); fetchEval()"
      />
    </main>

    <main v-show="activeTab === 'traces'" class="full-panel">
      <TraceLogView
        :traces="traces"
        :loading="loadingTraces"
        @refresh="fetchTraces"
        @copy="copyText"
      />
    </main>

    <Teleport to="body">
      <Transition name="fade">
        <div
          v-if="mobileInspectorOpen && activeTab === 'chat'"
          class="mobile-rail-backdrop"
          @click.self="mobileInspectorOpen = false"
        >
          <div class="mobile-rail-sheet">
            <div class="mobile-rail-head">
              <strong>执行链路与知识库</strong>
              <button
                type="button"
                class="btn btn-ghost btn-icon"
                aria-label="关闭面板"
                @click="mobileInspectorOpen = false"
              >
                <AppIcon name="x" :size="18" />
              </button>
            </div>
            <InspectorPanel
              :selected-message="selectedAssistant"
              :guides="guides"
              :highlighted-guide-id="highlightedGuideId"
              :busy="busy"
              :loading-guides="loadingGuides"
              @ask-sample="q => { mobileInspectorOpen = false; sendQuestion(q) }"
              @copy="copyText"
            />
          </div>
        </div>
      </Transition>
    </Teleport>

    <ModelConfigDrawer
      :open="drawerOpen"
      :config="config"
      @close="drawerOpen = false"
      @updated="onConfigUpdated"
      @copy="copyText"
    />

    <Transition name="toast">
      <div v-if="toastText" class="toast" role="status" aria-live="polite">
        <AppIcon name="check-circle" :size="15" />
        {{ toastText }}
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.app-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg-canvas);
  overflow: hidden;
}

.topbar {
  height: var(--topbar-h);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 20px;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--line);
  z-index: 20;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.brand-mark {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: var(--accent);
  color: #ffffff;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.brand-text {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}

.brand-title {
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--ink);
  white-space: nowrap;
}

.brand-sub {
  font-size: 12.5px;
  color: var(--ink-muted);
  white-space: nowrap;
}

.nav-tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  background: var(--bg-subtle);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
}

.nav-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 150ms var(--ease), color 150ms var(--ease);
}

.nav-tab:hover:not(.active) {
  color: var(--ink);
  background: var(--bg-hover);
}

.nav-tab.active {
  background: var(--bg-surface);
  color: var(--accent-ink);
  box-shadow: 0 1px 2px rgba(16, 42, 67, 0.08);
}

.topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.model-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 11px;
  background: var(--bg-subtle);
  border: 1px solid var(--line);
  border-radius: var(--radius-pill);
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink);
  cursor: pointer;
  max-width: 240px;
  transition: border-color 150ms var(--ease), background-color 150ms var(--ease);
}

.model-pill:hover {
  border-color: var(--line-strong);
  background: var(--bg-hover);
}

.model-pill.live {
  background: var(--ok-soft);
  border-color: var(--ok-line);
  color: var(--ok);
}

.pill-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pill-gear {
  color: var(--ink-muted);
}

.model-pill.live .pill-gear {
  color: var(--ok);
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.status-dot.is-live {
  background: #188043;
}

.offline-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 8px 16px;
  background: var(--err-soft);
  border-bottom: 1px solid var(--err-line);
  color: var(--err);
  font-size: 13px;
}

.chat-layout {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 348px;
}

.chat-layout.rail-closed {
  grid-template-columns: minmax(0, 1fr);
}

.full-panel {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.chat-main {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.notice-strip {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 24px;
  font-size: 12.5px;
  color: var(--ink-muted);
  background: #eef3f6;
  border-bottom: 1px solid var(--line-soft);
}

.notice-icon {
  color: var(--accent);
}

.clear-btn {
  margin-left: auto;
}

.chat-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 24px 24px 16px;
}

.chat-inner {
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
}

.welcome-state {
  padding-top: 4vh;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.welcome-head h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 650;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--ink);
}

.welcome-head p {
  margin: 10px 0 0;
  max-width: 66ch;
  font-size: 14.5px;
  line-height: 1.65;
  color: var(--ink-secondary);
}

.model-callout {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 16px;
  background: var(--bg-surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
}

.callout-info {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 13px;
  color: var(--ink-secondary);
  min-width: 0;
}

.sample-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sample-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-muted);
}

.sample-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.sample-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 13px;
  background: var(--bg-surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
  transition: border-color 150ms var(--ease), background-color 150ms var(--ease), color 150ms var(--ease);
}

.sample-chip:hover:not(:disabled) {
  border-color: var(--accent-line);
  background: var(--accent-soft);
  color: var(--accent-ink);
}

.sample-chip.is-guard:hover:not(:disabled) {
  border-color: var(--warn-line);
  background: var(--warn-soft);
  color: var(--warn);
}

.chip-icon {
  color: var(--accent);
}

.sample-chip.is-guard .chip-icon {
  color: var(--warn);
}

.msg-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-bottom: 12px;
}

.msg-row.is-user {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}

.user-bubble {
  max-width: min(82%, 580px);
  padding: 10px 15px;
  background: var(--accent);
  color: #ffffff;
  border-radius: 14px 14px 4px 14px;
  font-size: 14px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.msg-time {
  font-size: 11px;
  color: var(--ink-muted);
}

.assistant-card {
  background: var(--bg-surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  cursor: pointer;
  transition: border-color 150ms var(--ease);
}

.assistant-card:hover {
  border-color: var(--line-strong);
}

.assistant-card.selected {
  border-color: var(--accent-line);
}

.assistant-card.is-err {
  border-color: var(--err-line);
}

.assistant-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.assistant-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.meta-text {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.assistant-body {
  margin: 0;
  font-size: 14.5px;
  line-height: 1.7;
  color: var(--ink);
  overflow-wrap: anywhere;
}

.source-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.source-item {
  width: 100%;
  text-align: left;
  padding: 9px 12px;
  background: var(--bg-subtle);
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-md);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
  transition: border-color 150ms var(--ease), background-color 150ms var(--ease);
}

.source-item:hover {
  border-color: var(--accent-line);
  background: var(--accent-soft);
}

.source-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
}

.source-region {
  font-size: 11.5px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: var(--radius-sm);
  background: var(--accent-soft);
  color: var(--accent-ink);
}

.source-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}

.source-id {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--ink-muted);
}

.source-note {
  font-size: 12px;
  color: var(--ink-muted);
}

.assistant-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--line-soft);
}

.trace-chip {
  font-size: 11.5px;
  color: var(--ink-muted);
}

.foot-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.link-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12px;
  cursor: pointer;
}

.link-btn:hover {
  color: var(--accent-ink);
}

.loading-card {
  cursor: default;
}

.loading-head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--ink-secondary);
}

.pulse-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  animation: pulse 1.1s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}

.skel-bar {
  height: 13px;
  border-radius: 6px;
  background: linear-gradient(90deg, #e7edf2 25%, #f2f5f7 50%, #e7edf2 75%);
  background-size: 200% 100%;
  animation: shimmer 1.2s ease-in-out infinite;
}

.skel-bar.wide {
  width: 92%;
}

.skel-bar.mid {
  width: 60%;
}

@keyframes shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

.composer-wrap {
  flex-shrink: 0;
  padding: 12px 24px 18px;
  background: var(--bg-canvas);
}

.composer-box {
  max-width: 780px;
  margin: 0 auto;
  background: var(--bg-surface);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-lg);
  padding: 12px 14px 10px;
  transition: border-color 150ms var(--ease);
}

.composer-box:focus-within {
  border-color: var(--accent);
}

.composer-input {
  width: 100%;
  min-height: 46px;
  resize: none;
  border: 0;
  outline: none;
  background: transparent;
  font-size: 14.5px;
  line-height: 1.55;
  color: var(--ink);
  padding: 0;
}

.composer-input::placeholder {
  color: #6b8194;
}

.composer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid var(--line-soft);
}

.engine-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12.5px;
  cursor: pointer;
}

.engine-link:hover {
  background: var(--bg-hover);
  color: var(--ink);
}

.engine-cta {
  color: var(--accent-ink);
  font-weight: 500;
}

.composer-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.char-count {
  font-size: 12px;
  color: var(--ink-muted);
}

.char-count.warn {
  color: var(--warn);
}

/* Mobile inspector overlay */
.mobile-rail-backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: rgba(16, 42, 67, 0.34);
  display: flex;
  justify-content: flex-end;
}

.mobile-rail-sheet {
  width: min(360px, 92vw);
  height: 100%;
  background: var(--bg-rail);
  display: flex;
  flex-direction: column;
  box-shadow: var(--shadow-overlay);
}

.mobile-rail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--line);
}

/* Toast */
.toast {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 80;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 14px;
  border-radius: var(--radius-pill);
  background: var(--ink);
  color: #ffffff;
  font-size: 13px;
  box-shadow: var(--shadow-toast);
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 180ms var(--ease), transform 180ms var(--ease);
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 180ms var(--ease);
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media (max-width: 1079px) {
  .chat-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .desktop-rail {
    display: none;
  }
  .brand-sub {
    display: none;
  }
}

@media (max-width: 720px) {
  .topbar {
    height: auto;
    flex-wrap: wrap;
    padding: 10px 14px;
    gap: 10px;
  }
  .brand {
    flex: 1;
    min-width: 0;
  }
  .brand-title {
    font-size: 14.5px;
  }
  .topbar-actions {
    flex-shrink: 0;
  }
  .nav-tabs {
    order: 3;
    width: 100%;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .nav-tab {
    justify-content: center;
    padding: 0 6px;
    font-size: 12.5px;
    gap: 4px;
  }
  .pill-label {
    display: none;
  }
  .model-pill {
    padding: 0 9px;
  }
  .notice-strip {
    padding: 8px 14px;
    flex-wrap: wrap;
  }
  .chat-scroll {
    padding: 16px 14px 12px;
  }
  .welcome-state {
    padding-top: 16px;
  }
  .welcome-head h1 {
    font-size: 24px;
  }
  .composer-wrap {
    padding: 10px 14px 14px;
  }
  .composer-input {
    font-size: 14px;
    min-height: 44px;
  }
  .source-id {
    margin-left: 0;
  }
}
</style>
