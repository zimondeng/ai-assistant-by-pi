import { createProvider, type Model } from '@earendil-works/pi-ai'
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy'

export type Mode = 'mock' | 'live'

export type RuntimeConfig = {
  mode: Mode
  baseUrl: string
  model: string
  apiKey: string
  keySource: 'env' | 'runtime' | 'none'
}

export type PublicConfig = {
  mode: Mode
  baseUrl: string
  model: string
  hasApiKey: boolean
  keySource: 'env' | 'runtime' | 'none'
  isLoopbackBaseUrl: boolean
  normalizedBaseUrl: string
}

export const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
export const DEFAULT_MODEL = 'Qwen4-35B-A3B-FP8'
export const CUSTOM_PROVIDER_ID = 'custom-openai'

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) throw new Error('请输入有效的 Base URL')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('Base URL 格式不正确，需以 http:// 或 https:// 开头')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Base URL 仅支持 http:// 或 https:// 协议')
  }
  if (parsed.username || parsed.password) {
    throw new Error('Base URL 请勿包含账号或密码')
  }
  parsed.search = ''
  parsed.hash = ''
  let clean = parsed.toString().replace(/\/+$/, '')
  if (clean.endsWith('/chat/completions')) {
    clean = clean.slice(0, -'/chat/completions'.length).replace(/\/+$/, '')
  }
  return clean
}

export function isLoopbackUrl(raw: string): boolean {
  try {
    const { hostname } = new URL(raw)
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === '[::1]'
  } catch {
    return false
  }
}

export function isOfficialOpenAI(raw: string): boolean {
  try {
    return new URL(raw).hostname === 'api.openai.com'
  } catch {
    return false
  }
}

export function loadInitialConfig(liveOverride?: boolean, overrides?: Partial<RuntimeConfig>): RuntimeConfig {
  const url = process.env.KINGDON_LLM_BASE_URL?.trim()
  const key = process.env.KINGDON_LLM_API_KEY?.trim()
  // Keep endpoint and credentials together, even when legacy variables are present.
  if (key && !url) throw Error('KINGDON_LLM_API_KEY 需配套设置 KINGDON_LLM_BASE_URL')
  const envUrl = url || process.env.PI_BASE_URL || process.env.OPENAI_BASE_URL || DEFAULT_BASE_URL
  const envKey = url ? key || '' : (process.env.PI_API_KEY || process.env.OPENAI_API_KEY || '').trim()
  const baseUrl = normalizeBaseUrl(overrides?.baseUrl ?? envUrl)
  const model = (overrides?.model ?? process.env.PI_MODEL ?? DEFAULT_MODEL).trim() || DEFAULT_MODEL
  const sameOrigin = new URL(baseUrl).origin === new URL(envUrl).origin
  const apiKey = (overrides?.apiKey ?? (sameOrigin ? envKey : '')).trim()
  // Only the offline harness passes false.
  const mode: Mode = liveOverride === false ? 'mock' : 'live'
  const keySource = !apiKey ? 'none' : overrides?.apiKey === undefined ? 'env' : 'runtime'
  return { mode, baseUrl, model, apiKey, keySource }
}

export function toPublicConfig(config: RuntimeConfig): PublicConfig {
  let normalizedBaseUrl = config.baseUrl
  try {
    normalizedBaseUrl = normalizeBaseUrl(config.baseUrl)
  } catch {
    // preserve raw display value if invalid
  }
  return {
    mode: config.mode,
    baseUrl: config.baseUrl,
    model: config.model,
    hasApiKey: config.apiKey.length > 0,
    keySource: config.keySource,
    isLoopbackBaseUrl: isLoopbackUrl(normalizedBaseUrl),
    normalizedBaseUrl,
  }
}

export function createCustomOpenAI(baseUrl: string, modelId: string, apiKey: string) {
  const normalized = normalizeBaseUrl(baseUrl)
  const official = isOfficialOpenAI(normalized)
  const model: Model<'openai-completions'> = {
    id: modelId,
    name: modelId,
    api: 'openai-completions',
    provider: CUSTOM_PROVIDER_ID,
    baseUrl: normalized,
    reasoning: false,
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128000,
    maxTokens: 1024,
    ...(official
      ? {}
      : {
          compat: {
            supportsStore: false,
            supportsDeveloperRole: false,
            supportsReasoningEffort: false,
            maxTokensField: 'max_tokens' as const,
          },
        }),
  }
  const effectiveKey = apiKey || (isLoopbackUrl(normalized) ? 'local-placeholder' : '')
  const provider = createProvider({
    id: CUSTOM_PROVIDER_ID,
    name: 'Custom OpenAI-Compatible',
    baseUrl: normalized,
    auth: {
      apiKey: {
        name: 'API Key',
        resolve: async () => ({ auth: effectiveKey ? { apiKey: effectiveKey } : {} }),
      },
    },
    models: [model],
    api: openAICompletionsApi(),
  })
  return { provider, model, effectiveKey }
}

export function sanitizeProviderError(err: unknown): { code: string; message: string } {
  const msg = err instanceof Error ? err.message : String(err ?? '')
  const lower = msg.toLowerCase()
  if (lower.includes('abort') || lower.includes('timeout')) {
    return { code: 'TIMEOUT', message: '请求超时，请检查 Base URL 网络可达性或代理设置' }
  }
  if (lower.includes('401') || lower.includes('unauthorized') || lower.includes('invalid api key') || lower.includes('authentication')) {
    return { code: 'AUTH_FAILED', message: '鉴权失败（401），请检查 API Key 是否有效' }
  }
  if (lower.includes('403') || lower.includes('forbidden')) {
    return { code: 'FORBIDDEN', message: '权限不足（403），请确认该 Key 有权访问目标模型' }
  }
  if (lower.includes('404') || lower.includes('not found') || lower.includes('does not exist')) {
    return { code: 'MODEL_NOT_FOUND', message: '接口或模型不存在（404），请确认 Base URL（含 /v1）与 Model 名称' }
  }
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
    return { code: 'RATE_LIMIT', message: '触发限流或额度不足（429），请稍后重试' }
  }
  if (lower.includes('econnrefused') || lower.includes('enotfound') || lower.includes('fetch failed') || lower.includes('network')) {
    return { code: 'NETWORK_ERROR', message: '无法连接目标端点，请确认地址、端口及本地网络可达' }
  }
  return { code: 'UPSTREAM_ERROR', message: '模型接口调用失败，请检查端点兼容性（需支持 OpenAI Chat Completions）与参数' }
}
