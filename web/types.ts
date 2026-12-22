export type Mode = 'live'

export type Guide = {
  id: string
  region: string
  title: string
  body: string
  keywords: string
  source: string
}

export type GuideSource = {
  id: string
  region: string
  title: string
  source: string
}

export type ToolCallRecord = {
  name: string
  ids: string[]
  ms: number
  ok: boolean
}

export type ChatMeta = {
  mode: Mode
  model: string
  selectedId: string
  ms: number
  calls: ToolCallRecord[]
}

export type ChatMessage =
  | {
      id: string
      role: 'user'
      text: string
      createdAt: number
    }
  | {
      id: string
      role: 'assistant'
      status: 'grounded' | 'missing' | 'error'
      text: string
      sources: GuideSource[]
      traceId: string
      createdAt: number
      meta?: ChatMeta
    }

export type PublicModelConfig = {
  mode: Mode
  baseUrl: string
  model: string
  hasApiKey: boolean
  keySource: 'env' | 'runtime' | 'none'
  isLoopbackBaseUrl: boolean
  normalizedBaseUrl: string
}

export type ModelTestResult = {
  ok: boolean
  ms?: number
  model?: string
  baseUrl?: string
  reply?: string
  code?: string
  error?: string
}

export type TraceRecord = {
  schemaVersion: number
  traceId: string
  time: string
  calls: ToolCallRecord[]
  ms: number
  status: number
}

export type EvalCase = {
  suite: string
  title: string
  status: string
  durationMs: number
}

export type EvalReport =
  | { exists: false }
  | {
      exists: true
      success: boolean
      startTime: number | null
      numTotalTests: number
      numPassedTests: number
      numFailedTests: number
      cases: EvalCase[]
    }

export type TabKey = 'chat' | 'knowledge' | 'traces'
