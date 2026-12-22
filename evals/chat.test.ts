import {afterAll,expect} from 'vitest'
import {describeEval,createHarness} from 'vitest-evals'
import {readFileSync} from 'node:fs'
import {build} from '../server/app'
import {database} from '../server/db'
import cases from './golden.json'

const db = database(true)
const file = '.local/eval.jsonl'
const app = build(db,false,file)
afterAll(async()=>{await app.close();await db.close()})

type Output = {answer:string,traceId:string,sources:{region:string,id:string,source:string,title:string}[]}
const harness = createHarness<string,Output>({
  name:'fastify-pi-mock',
  async run({input}) {
    const response = await app.inject({method:'POST',url:'/api/chat',payload:{question:input}})
    expect(response.statusCode).toBe(200)
    const output = response.json<Output>()
    return {output,messages:[{role:'user',content:input},{role:'assistant',content:output.answer}]}
  }
})

describeEval('社保卡咨询',{harness},it=>{
  for(const c of cases) it(c.question,async({run})=>{
    const {output} = await run(c.question)
    const {answer,sources,traceId} = output
    expect(answer).not.toMatch(/https?:|www\.|已批准|审批通过|已通过|已办结/)
    expect(sources.map(s=>s.id)).toEqual(c.id?[c.id]:[])
    if(c.id){
      expect(sources[0].region).toBe(c.region)
      expect(sources[0].source).toContain('模拟')
      expect(answer).toContain(c.phrase)
      expect(answer).toContain(c.region)
    } else {
      expect(answer).toBe('查不到适用的指南，请向当地社保卡服务机构核实。')
    }
    const lines = readFileSync(file,'utf8').trim().split('\n').filter(line=>line.includes(traceId))
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0])).toMatchObject({schemaVersion:1,traceId,status:200,
      calls:[{name:'searchKnowledge',ok:true,ids:c.id?[c.id]:[]}]})
  })
})

