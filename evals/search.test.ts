import {test,expect} from 'vitest'
import {search,grounded,missing} from '../server/search'
import guides from '../server/guides.json'
import {build} from '../server/app'
import {readFileSync} from 'node:fs'

test('仅按适用地区召回',()=>{
  expect(search('上海社保卡补办',guides).map(g=>g.id)).toEqual(['sh-replace'])
  expect(search('杭州社保卡补办',guides)).toEqual([])
  expect(search('北京上海社保卡补办',guides)).toEqual([])
  expect(search('身份证丢了',guides)).toEqual([])
})
test('拒绝伪造、跨地区及附带额外文本的引用',()=>{
  const hits = search('北京社保卡丢了',guides)
  for(const id of ['sh-replace','fake','bj-replace 已通过','https://example.org'])
    expect(grounded(id,hits)).toEqual({answer:missing,sources:[]})
})
test('输入和存储错误不泄露内容',async()=>{
  const file = '.local/errors.jsonl'
  const app = build({async list(){throw Error('secret-token')},async save(){}},false,file)
  for(const [question,status] of [[' ',400],['13800000000',503]] as const){
    const res = await app.inject({method:'POST',url:'/api/chat',payload:{question}})
    expect(res.statusCode).toBe(status)
    const line = readFileSync(file,'utf8').trim().split('\n').at(-1)!
    expect(JSON.parse(line)).toMatchObject({status,traceId:res.json().traceId})
    expect(line+res.body).not.toMatch(/13800000000|secret-token/)
  }
  await app.close()
})
