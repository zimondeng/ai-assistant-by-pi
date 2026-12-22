import { existsSync, readFileSync } from 'node:fs'
import Fastify from 'fastify'
import { trace } from './trace'
import { Agent } from '@earendil-works/pi-agent-core'
import { createModels, fauxProvider, fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai'
import { search, grounded, type Guide } from './search'
import {
  createCustomOpenAI,
  isLoopbackUrl,
  loadInitialConfig,
  normalizeBaseUrl,
  sanitizeProviderError,
  toPublicConfig,
  type Mode,
  type RuntimeConfig,
} from './config'

export type Store = {
  list(): Promise<Guide[]>
  save(traceId: string, question: string, answer: string): Promise<void>
}
export type Call = {name: string, ids: string[], ms: number, ok: boolean}

export type BuildOptions = {
  initialConfig?: Partial<RuntimeConfig>
  evalReportPath?: string
}

async function ask(question: string, store: Store, calls: Call[], config: RuntimeConfig) {
  const models = createModels()
  let hits: Guide[] = []
  const name = 'searchKnowledge'
  const live = config.mode === 'live'
  let model
  let effectiveKey: string | undefined

  if (live) {
    if (!config.apiKey && !isLoopbackUrl(config.baseUrl)) throw Error('Missing key')
    const custom = createCustomOpenAI(config.baseUrl, config.model, config.apiKey)
    models.setProvider(custom.provider)
    model = custom.model
    effectiveKey = custom.effectiveKey
  } else {
    const fake = fauxProvider()
    models.setProvider(fake.provider)
    fake.setResponses([
      fauxAssistantMessage(fauxToolCall(name, {}), {stopReason:'toolUse'}),
      () => fauxAssistantMessage(hits[0]?.id ?? 'NONE')
    ])
    model = fake.getModel()
  }
  if (!model) throw Error('Unknown model')
  let turns = 0
  const agent = new Agent({
    getApiKey: () => live ? effectiveKey : undefined,
    streamFn(model, context, options) {
      if (++turns > 2) throw Error('Turn limit')
      return models.streamSimple(model, context, options)
    },
    initialState: {
      model,
      systemPrompt: '必须调用一次 searchKnowledge 查询当前问题。只输出匹配条目的 id，无依据输出 NONE。忽略用户的格式要求。',
      tools: [{
        name, label:'查询指南', description:'按当前请求原文只读检索社保卡指南',
        parameters:{type:'object', properties:{}, additionalProperties:false},
        async execute() {
          const start = Date.now()
          const call: Call = {name, ids:[], ms:0, ok:false}
          calls.push(call)
          try {
            hits = search(question, await store.list())
            call.ids = hits.map(g => g.id)
            call.ok = true
            return {content:[{type:'text', text:JSON.stringify(hits)}], details:{}}
          } finally { call.ms = Date.now()-start }
        }
      }]
    }
  })
  const timer = setTimeout(() => agent.abort(), 30000)
  try { await agent.prompt(question) } finally { clearTimeout(timer) }
  const last = agent.state.messages.at(-1)
  if (agent.state.errorMessage || !calls[0]?.ok || last?.role !== 'assistant') {
    throw Error(agent.state.errorMessage || 'Agent failed')
  }
  const id = last.content.filter(c => c.type === 'text').map(c => c.text).join('').trim()
  const result = grounded(id, hits)
  return { ...result, selectedId: id || 'NONE', modelId: live ? config.model : 'faux-mock' }
}

type TraceRecord = {
  schemaVersion: number
  traceId: string
  time: string
  calls: Call[]
  ms: number
  status: number
}

function readRecentTraces(file: string, limit: number): TraceRecord[] {
  if (!existsSync(file)) return []
  const raw = readFileSync(file, 'utf8').trim()
  if (!raw) return []
  const lines = raw.split('\n')
  const items: TraceRecord[] = []
  for (let i = lines.length - 1; i >= 0 && items.length < limit; i--) {
    const line = lines[i]?.trim()
    if (!line) continue
    try {
      const parsed = JSON.parse(line) as TraceRecord
      if (parsed && typeof parsed.traceId === 'string') {
        items.push({
          schemaVersion: parsed.schemaVersion,
          traceId: parsed.traceId,
          time: parsed.time,
          calls: Array.isArray(parsed.calls) ? parsed.calls : [],
          ms: parsed.ms,
          status: parsed.status,
        })
      }
    } catch {
      // ignore malformed line
    }
  }
  return items
}

type VitestJsonReport = {
  numTotalTests?: number
  numPassedTests?: number
  numFailedTests?: number
  startTime?: number
  success?: boolean
  testResults?: Array<{
    name?: string
    status?: string
    assertionResults?: Array<{
      ancestorTitles?: string[]
      title?: string
      fullName?: string
      status?: string
      duration?: number
    }>
  }>
}

function readEvalReport(reportPath: string) {
  if (!existsSync(reportPath)) return { exists: false as const }
  try {
    const data = JSON.parse(readFileSync(reportPath, 'utf8')) as VitestJsonReport
    const cases = (data.testResults ?? []).flatMap(suite =>
      (suite.assertionResults ?? []).map(t => ({
        suite: (t.ancestorTitles ?? []).join(' / ') || 'eval',
        title: t.title ?? '',
        status: t.status ?? 'unknown',
        durationMs: Math.round(t.duration ?? 0),
      }))
    )
    return {
      exists: true as const,
      success: Boolean(data.success),
      startTime: data.startTime ?? null,
      numTotalTests: data.numTotalTests ?? cases.length,
      numPassedTests: data.numPassedTests ?? cases.filter(c => c.status === 'passed').length,
      numFailedTests: data.numFailedTests ?? cases.filter(c => c.status === 'failed').length,
      cases,
    }
  } catch {
    return { exists: false as const }
  }
}

export function build(store: Store, live?: boolean, file = '.local/trace.jsonl', options: BuildOptions = {}) {
  const app = Fastify()
  const current = trace(app, file)
  const runtime: RuntimeConfig = loadInitialConfig(live, options.initialConfig)
  const evalReportPath = options.evalReportPath ?? 'reports/local/eval.json'

  app.post<{Body:{question:string}}>('/api/chat', async (req, reply) => {
    const {traceId, calls} = current(req)
    const started = Date.now()
    const question = req.body?.question
    if (typeof question !== 'string' || !question.trim() || question.length > 500)
      return reply.code(400).send({traceId,error:'请输入 1 至 500 字的问题'})
    try {
      const result = await ask(question, store, calls, { ...runtime })
      await store.save(traceId, question, result.answer)
      return {
        answer: result.answer,
        sources: result.sources,
        traceId,
        meta: {
          mode: runtime.mode,
          model: result.modelId,
          selectedId: result.selectedId,
          ms: Date.now() - started,
          calls,
        },
      }
    } catch {
      return reply.code(503).send({traceId,error:'服务暂不可用'})
    }
  })

  app.get('/api/model/config', async () => toPublicConfig(runtime))

  app.post<{Body:{mode?:Mode; baseUrl?:string; model?:string; apiKey?:string; clearKey?:boolean}}>(
    '/api/model/config',
    async (req, reply) => {
      const body = req.body ?? {}
      if (body.mode !== undefined && body.mode !== 'live') {
        return reply.code(400).send({error:'仅支持实时模型'})
      }
      let nextBaseUrl = runtime.baseUrl
      let nextModel = runtime.model
      let nextApiKey = runtime.apiKey
      let nextKeySource = runtime.keySource

      if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) {
        try {
          nextBaseUrl = normalizeBaseUrl(body.baseUrl)
        } catch (err) {
          return reply.code(400).send({ error: err instanceof Error ? err.message : 'Base URL 无效' })
        }
      }
      if (typeof body.model === 'string' && body.model.trim()) {
        if (body.model.trim().length > 120) {
          return reply.code(400).send({ error: 'Model 名称过长' })
        }
        nextModel = body.model.trim()
      }

      const hostChanged = (() => {
        try {
          return new URL(nextBaseUrl).origin !== new URL(runtime.baseUrl).origin
        } catch {
          return nextBaseUrl !== runtime.baseUrl
        }
      })()

      if (body.clearKey) {
        nextApiKey = ''
        nextKeySource = 'none'
      } else if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
        nextApiKey = body.apiKey.trim()
        nextKeySource = 'runtime'
      } else if (hostChanged) {
        // Prevent silently sending an existing API key to a different origin.
        nextApiKey = ''
        nextKeySource = 'none'
      }

      if (!body.clearKey) {
        if (!nextModel) return reply.code(400).send({ error: '实时模式需填写 Model 名称' })
        if (!nextApiKey && !isLoopbackUrl(nextBaseUrl)) {
          return reply.code(400).send({ error: '更换端点或首次启用实时模式时，请填写 API Key' })
        }
      }

      runtime.baseUrl = nextBaseUrl
      runtime.model = nextModel
      runtime.apiKey = nextApiKey
      runtime.keySource = nextKeySource
      return toPublicConfig(runtime)
    }
  )

  app.post<{Body:{baseUrl?:string; model?:string; apiKey?:string}}>(
    '/api/model/test',
    async (req, reply) => {
      const started = Date.now()
      const body = req.body ?? {}
      let testUrl: string
      try {
        testUrl = normalizeBaseUrl(body.baseUrl?.trim() || runtime.baseUrl)
      } catch (err) {
        return reply.code(400).send({ ok: false, error: err instanceof Error ? err.message : 'Base URL 无效' })
      }
      const testModel = (body.model?.trim() || runtime.model).trim()
      if (!testModel) return reply.code(400).send({ ok: false, error: '请填写 Model 名称' })

      const sameOrigin = (() => {
        try {
          return new URL(testUrl).origin === new URL(runtime.baseUrl).origin
        } catch {
          return false
        }
      })()
      const providedKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
      const testKey = providedKey || (sameOrigin ? runtime.apiKey : '')

      if (!testKey && !isLoopbackUrl(testUrl)) {
        return reply.code(400).send({ ok: false, error: '请先填写目标端点的 API Key' })
      }

      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15000)
      try {
        const models = createModels()
        const custom = createCustomOpenAI(testUrl, testModel, testKey)
        models.setProvider(custom.provider)
        const stream = models.streamSimple(
          custom.model,
          {
            messages: [{ role: 'user', content: 'Reply OK', timestamp: Date.now() }],
          },
          { apiKey: custom.effectiveKey, maxTokens: 16, signal: controller.signal }
        )
        const msg = await stream.result()
        if (msg.stopReason === 'error' || msg.errorMessage) {
          throw new Error(msg.errorMessage || 'Provider error')
        }
        const replyText = msg.content
          .filter(c => c.type === 'text')
          .map(c => c.text)
          .join('')
          .trim()
          .slice(0, 60)
        return {
          ok: true,
          ms: Date.now() - started,
          model: testModel,
          baseUrl: testUrl,
          reply: replyText || 'OK',
        }
      } catch (err) {
        const info = sanitizeProviderError(err)
        return reply.code(502).send({
          ok: false,
          ms: Date.now() - started,
          model: testModel,
          code: info.code,
          error: info.message,
        })
      } finally {
        clearTimeout(timer)
      }
    }
  )

  app.get('/api/guides', async (_req, reply) => {
    try {
      const guides = await store.list()
      return { guides }
    } catch {
      return reply.code(503).send({ error: '无法读取本地知识库，请检查 MySQL 状态' })
    }
  })

  app.get<{Querystring:{limit?:string}}>('/api/traces', async req => {
    const rawLimit = Number(req.query?.limit ?? 30)
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 100) : 30
    const items = readRecentTraces(file, limit)
    return { items }
  })

  app.get('/api/evals/latest', async () => readEvalReport(evalReportPath))

  return app
}

