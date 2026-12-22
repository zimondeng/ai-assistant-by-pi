import {appendFileSync,mkdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import type {FastifyInstance, FastifyRequest} from 'fastify'
import type {Call} from './app'

export function trace(app:FastifyInstance, file:string) {
  mkdirSync('.local',{recursive:true})
  const requests = new WeakMap<FastifyRequest,{traceId:string,started:number,calls:Call[]}>()
  app.addHook('onRequest',async (req,reply)=>{
    const path = req.url.split('?')[0]
    if (path !== '/api/chat') return
    const traceId = randomUUID()
    requests.set(req,{traceId,started:Date.now(),calls:[]})
    reply.header('x-trace-id',traceId)
  })
  app.addHook('onSend',async (req,reply,payload)=>{
    const record = requests.get(req)
    if(record){
      requests.delete(req)
      const {traceId,started,calls} = record
      appendFileSync(file, JSON.stringify({schemaVersion:1,traceId,time:new Date(started),
        calls,ms:Date.now()-started,status:reply.statusCode})+'\n')
    }
    return payload
  })
  return (req:FastifyRequest)=>requests.get(req)!
}
