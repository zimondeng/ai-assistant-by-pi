import {afterEach, beforeEach, expect, test, vi} from 'vitest'
import {loadInitialConfig} from '../server/config'
import {build} from '../server/app'

beforeEach(() => {
  vi.stubEnv('PI_MODEL', undefined)
  vi.stubEnv('PI_BASE_URL', 'https://legacy.example/v1')
  vi.stubEnv('PI_API_KEY', 'legacy-test')
  vi.stubEnv('KINGDON_LLM_BASE_URL', 'https://gateway.example/v1/chat/completions')
  vi.stubEnv('KINGDON_LLM_API_KEY', 'test-only')
})
afterEach(() => { vi.unstubAllEnvs() })

test('优先加载配套系统配置，公开接口不返回密钥', async () => {
  expect(loadInitialConfig().apiKey).toBe('test-only')
  const app = build({async list(){return []},async save(){}}, undefined, '.local/config-test.jsonl')
  try {
    const res = await app.inject({method:'GET',url:'/api/model/config'})
    expect(res.json()).toMatchObject({mode:'live',baseUrl:'https://gateway.example/v1',hasApiKey:true,keySource:'env'})
    expect(res.body).not.toContain('test-only')
    expect(res.json()).not.toHaveProperty('apiKey')
    const rejected = await app.inject({method:'POST',url:'/api/model/config',payload:{mode:'mock'}})
    expect(rejected.statusCode).toBe(400)
    expect((await app.inject('/api/model/config')).json().mode).toBe('live')
  } finally { await app.close() }
})
test('仅测试入口可显式模拟，旧环境配置不影响实时默认值',()=>{
  expect(loadInitialConfig(false).mode).toBe('mock')
  vi.stubEnv('PI_MODE','mock')
  expect(loadInitialConfig()).toMatchObject({mode:'live',model:'Qwen4-35B-A3B-FP8'})
})
test('不向不匹配的端点发送密钥',()=>{
  expect(loadInitialConfig(undefined,{baseUrl:'https://other.example'}).apiKey).toBe('')
  vi.stubEnv('KINGDON_LLM_BASE_URL','invalid')
  expect(()=>loadInitialConfig()).toThrow()
  vi.stubEnv('KINGDON_LLM_BASE_URL',undefined)
  expect(()=>loadInitialConfig()).toThrow(/KINGDON_LLM_BASE_URL/)
})
test('只设置地址时不借用旧密钥，未设置时兼容旧配置',()=>{
  vi.stubEnv('KINGDON_LLM_API_KEY',undefined)
  expect(loadInitialConfig()).toMatchObject({apiKey:'',mode:'live'})
  vi.stubEnv('KINGDON_LLM_BASE_URL',undefined)
  expect(loadInitialConfig()).toMatchObject({baseUrl:'https://legacy.example/v1',apiKey:'legacy-test'})
})
