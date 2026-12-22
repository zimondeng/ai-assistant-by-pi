<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ModelTestResult, PublicModelConfig } from '../types'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  open: boolean
  config: PublicModelConfig
}>()

const emit = defineEmits<{
  close: []
  updated: [config: PublicModelConfig, message: string]
  copy: [text: string, label: string]
}>()

const PRESETS = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct' },
  { label: 'Ollama 本地', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
]

const draftBaseUrl = ref('')
const draftModel = ref('')
const draftApiKey = ref('')
const showKey = ref(false)
const saving = ref(false)
const testing = ref(false)
const formError = ref('')
const testResult = ref<ModelTestResult | null>(null)
const showEnv = ref(false)

function syncFromProps() {
  draftBaseUrl.value = props.config.baseUrl
  draftModel.value = props.config.model
  draftApiKey.value = ''
  showKey.value = false
  formError.value = ''
  testResult.value = null
}

watch(
  () => props.open,
  isOpen => {
    if (isOpen) syncFromProps()
  },
  { immediate: true }
)

const isLoopback = computed(() => {
  try {
    const h = new URL(draftBaseUrl.value.trim()).hostname
    return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]'
  } catch {
    return false
  }
})

const originChanged = computed(() => {
  try {
    return new URL(draftBaseUrl.value.trim()).origin !== new URL(props.config.baseUrl).origin
  } catch {
    return draftBaseUrl.value.trim() !== props.config.baseUrl
  }
})

const canReuseServerKey = computed(() => props.config.hasApiKey && !originChanged.value)

const envSnippet = computed(() => {
  const url = draftBaseUrl.value.trim() || 'https://api.openai.com/v1'
  const model = draftModel.value.trim() || 'Qwen4-35B-A3B-FP8'
  return [
    `KINGDON_LLM_BASE_URL=${url}`,
    `PI_MODEL=${model}`,
    'KINGDON_LLM_API_KEY=<在此填入你的密钥>',
  ].join('\n')
})

function applyPreset(preset: (typeof PRESETS)[number]) {
  draftBaseUrl.value = preset.baseUrl
  draftModel.value = preset.model
  formError.value = ''
  testResult.value = null
}

async function testConnection() {
  formError.value = ''
  testResult.value = null
  testing.value = true
  try {
    const res = await fetch('/api/model/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        baseUrl: draftBaseUrl.value.trim(),
        model: draftModel.value.trim(),
        apiKey: draftApiKey.value.trim() || undefined,
      }),
    })
    const data = (await res.json()) as ModelTestResult
    testResult.value = data
  } catch {
    testResult.value = { ok: false, error: '无法连接本地后端服务，请确认 3100 端口运行中' }
  } finally {
    testing.value = false
  }
}

async function saveConfig() {
  formError.value = ''
  saving.value = true
  try {
    const payload = {
      baseUrl: draftBaseUrl.value.trim(),
      model: draftModel.value.trim(),
      apiKey: draftApiKey.value.trim() || undefined,
    }
    const res = await fetch('/api/model/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const data = await res.json()
    if (!res.ok) {
      formError.value = data.error || '保存配置失败'
      return
    }
    draftApiKey.value = ''
    emit(
      'updated',
      data as PublicModelConfig,
      `已切换至实时模型 ${data.model}`
    )
    emit('close')
  } catch {
    formError.value = '网络异常，无法保存至本地后端'
  } finally {
    saving.value = false
  }
}

async function clearRuntimeKey() {
  formError.value = ''
  saving.value = true
  try {
    const res = await fetch('/api/model/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clearKey: true }),
    })
    const data = await res.json()
    if (!res.ok) {
      formError.value = data.error || '清除失败'
      return
    }
    draftApiKey.value = ''
    testResult.value = null
    emit('updated', data as PublicModelConfig, '已清除进程内密钥')
  } catch {
    formError.value = '操作失败，请检查本地后端状态'
  } finally {
    saving.value = false
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) emit('close')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <Transition name="drawer">
      <div v-if="open" class="drawer-backdrop" @click.self="emit('close')">
        <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="model-drawer-title">
          <header class="drawer-head">
            <div>
              <h2 id="model-drawer-title">模型接入配置</h2>
              <p class="drawer-sub">兼容 OpenAI Chat Completions 接口，实时切换免重启。</p>
            </div>
            <button type="button" class="btn btn-ghost btn-icon" aria-label="关闭配置面板" @click="emit('close')">
              <AppIcon name="x" :size="18" />
            </button>
          </header>

          <div class="drawer-body">
              <div class="preset-block">
                <span class="field-label">端点格式快捷填入</span>
                <div class="preset-row">
                  <button
                    v-for="preset in PRESETS"
                    :key="preset.label"
                    type="button"
                    class="preset-chip"
                    @click="applyPreset(preset)"
                  >
                    {{ preset.label }}
                  </button>
                </div>
              </div>

              <div class="field">
                <label class="field-label" for="cfg-base-url">Base URL</label>
                <input
                  id="cfg-base-url"
                  v-model="draftBaseUrl"
                  class="input mono"
                  type="url"
                  placeholder="https://api.openai.com/v1"
                  autocomplete="off"
                  spellcheck="false"
                />
                <span class="field-hint">
                  自动去除末尾斜杠与 <span class="mono">/chat/completions</span>；兼容 OpenAI、DeepSeek、通义千问、硅基流动与本地 Ollama。
                </span>
              </div>

              <div class="field">
                <label class="field-label" for="cfg-model">Model 名称</label>
                <input
                  id="cfg-model"
                  v-model="draftModel"
                  class="input mono"
                  type="text"
                  placeholder="Qwen4-35B-A3B-FP8"
                  autocomplete="off"
                  spellcheck="false"
                />
              </div>

              <div class="field">
                <div class="label-row">
                  <label class="field-label" for="cfg-api-key">API Key</label>
                  <span v-if="canReuseServerKey" class="key-status">
                    <AppIcon name="check-circle" :size="13" />
                    服务端已配置（{{ config.keySource === 'env' ? '环境变量' : '进程内存' }}）
                  </span>
                  <span v-else-if="isLoopback" class="key-status neutral">本地回环可留空</span>
                </div>
                <div class="secret-wrap">
                  <input
                    id="cfg-api-key"
                    v-model="draftApiKey"
                    class="input mono"
                    :type="showKey ? 'text' : 'password'"
                    :placeholder="canReuseServerKey ? '留空以保留当前服务端密钥' : isLoopback ? '本地服务若无鉴权可留空' : 'sk-...'"
                    autocomplete="new-password"
                    spellcheck="false"
                  />
                  <button
                    type="button"
                    class="secret-toggle"
                    :aria-label="showKey ? '隐藏 API Key' : '显示 API Key'"
                    @click="showKey = !showKey"
                  >
                    <AppIcon :name="showKey ? 'eye-off' : 'eye'" :size="15" />
                  </button>
                </div>
                <span v-if="originChanged && config.hasApiKey && !isLoopback" class="field-hint warn-text">
                  已更换端点域名，出于安全考虑需重新填写该端点的 API Key，不会沿用旧域名密钥。
                </span>
              </div>

              <div class="security-box">
                <AppIcon name="shield" :size="15" class="sec-icon" />
                <p>
                  页面输入的密钥仅驻留 Fastify 进程内存。重启后端后重新读取系统环境变量和 .env。
                </p>
              </div>

              <div class="test-row">
                <button
                  type="button"
                  class="btn btn-secondary"
                  :disabled="testing || !draftBaseUrl.trim() || !draftModel.trim()"
                  @click="testConnection"
                >
                  <AppIcon :name="testing ? 'clock' : 'activity'" :size="15" />
                  {{ testing ? '正在测试连通性…' : '测试连接' }}
                </button>
                <span v-if="config.hasApiKey" class="spacer" />
                <button
                  v-if="config.hasApiKey"
                  type="button"
                  class="btn btn-danger-ghost btn-sm"
                  :disabled="saving"
                  @click="clearRuntimeKey"
                >
                  <AppIcon name="trash" :size="14" />
                  清除密钥
                </button>
              </div>

              <div
                v-if="testResult"
                :class="['result-banner', testResult.ok ? 'is-ok' : 'is-err']"
                role="status"
              >
                <AppIcon :name="testResult.ok ? 'check-circle' : 'x-circle'" :size="16" />
                <div class="result-text">
                  <strong v-if="testResult.ok">
                    连通成功 · <span class="mono tabular">{{ testResult.ms }} ms</span>
                  </strong>
                  <strong v-else>
                    测试未通过<span v-if="testResult.code" class="mono"> · {{ testResult.code }}</span>
                  </strong>
                  <p v-if="testResult.ok">
                    模型 <span class="mono">{{ testResult.model }}</span> 响应：<span class="mono">{{ testResult.reply }}</span>
                  </p>
                  <p v-else>{{ testResult.error }}</p>
                </div>
              </div>

              <div class="env-fold">
                <button type="button" class="env-toggle" @click="showEnv = !showEnv">
                  <AppIcon :name="showEnv ? 'chevron-down' : 'chevron-right'" :size="14" />
                  持久化到根目录 <span class="mono">.env</span>（可选）
                </button>
                <div v-if="showEnv" class="env-code-wrap">
                  <pre class="env-code mono">{{ envSnippet }}</pre>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm env-copy"
                    @click="emit('copy', envSnippet, '.env 配置模板')"
                  >
                    <AppIcon name="copy" :size="13" />
                    复制
                  </button>
                </div>
              </div>

            <div v-if="formError" class="result-banner is-err" role="alert">
              <AppIcon name="alert" :size="16" />
              <div class="result-text">{{ formError }}</div>
            </div>
          </div>

          <footer class="drawer-foot">
            <button type="button" class="btn btn-secondary" @click="emit('close')">取消</button>
            <button type="button" class="btn btn-primary" :disabled="saving" @click="saveConfig">
              <AppIcon name="check" :size="15" />
              {{ saving ? '应用中…' : '保存实时模型配置' }}
            </button>
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(16, 42, 67, 0.34);
  display: flex;
  justify-content: flex-end;
}

.drawer {
  width: min(440px, 100vw);
  height: 100%;
  background: var(--bg-surface);
  box-shadow: var(--shadow-overlay);
  display: flex;
  flex-direction: column;
}

.drawer-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 20px 22px 16px;
  border-bottom: 1px solid var(--line-soft);
}

.drawer-head h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 650;
  letter-spacing: -0.01em;
}

.drawer-sub {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: var(--ink-muted);
}

.drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 22px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.preset-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.preset-chip {
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-pill);
  background: var(--bg-subtle);
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 140ms var(--ease), background-color 140ms var(--ease), color 140ms var(--ease);
}

.preset-chip:hover {
  border-color: var(--accent-line);
  background: var(--accent-soft);
  color: var(--accent-ink);
}

.label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.key-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--ok);
}

.key-status.neutral {
  color: var(--ink-muted);
}

.secret-wrap {
  position: relative;
}

.secret-wrap .input {
  padding-right: 40px;
}

.secret-toggle {
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ink-muted);
  cursor: pointer;
}

.secret-toggle:hover {
  background: var(--bg-hover);
  color: var(--ink);
}

.warn-text {
  color: var(--warn);
}

.security-box {
  display: flex;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: var(--accent-soft);
  border: 1px solid var(--accent-line);
  color: var(--accent-ink);
  font-size: 12px;
  line-height: 1.5;
}

.security-box p {
  margin: 0;
}

.sec-icon {
  margin-top: 2px;
}

.test-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.spacer {
  flex: 1;
}

.result-banner {
  display: flex;
  gap: 9px;
  padding: 11px 12px;
  border-radius: var(--radius-md);
  border: 1px solid transparent;
  font-size: 12.5px;
  line-height: 1.5;
}

.result-banner.is-ok {
  background: var(--ok-soft);
  border-color: var(--ok-line);
  color: var(--ok);
}

.result-banner.is-err {
  background: var(--err-soft);
  border-color: var(--err-line);
  color: var(--err);
}

.result-text p {
  margin: 2px 0 0;
  overflow-wrap: anywhere;
}

.env-fold {
  border-top: 1px solid var(--line-soft);
  padding-top: 12px;
}

.env-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 0;
  border: 0;
  background: transparent;
  color: var(--ink-secondary);
  font-size: 12.5px;
  cursor: pointer;
}

.env-toggle:hover {
  color: var(--ink);
}

.env-code-wrap {
  position: relative;
  margin-top: 8px;
}

.env-code {
  margin: 0;
  padding: 12px;
  background: var(--bg-subtle);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  font-size: 12px;
  line-height: 1.6;
  color: var(--ink);
  overflow-x: auto;
}

.env-copy {
  position: absolute;
  top: 8px;
  right: 8px;
}

.drawer-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 14px 22px;
  border-top: 1px solid var(--line-soft);
  background: var(--bg-subtle);
}

.drawer-enter-active,
.drawer-leave-active {
  transition: opacity 200ms var(--ease);
}

.drawer-enter-active .drawer,
.drawer-leave-active .drawer {
  transition: transform 220ms var(--ease);
}

.drawer-enter-from,
.drawer-leave-to {
  opacity: 0;
}

.drawer-enter-from .drawer,
.drawer-leave-to .drawer {
  transform: translateX(100%);
}
</style>
