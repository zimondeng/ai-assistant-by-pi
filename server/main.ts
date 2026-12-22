import {build} from './app'
import {database} from './db'
import {isLoopbackUrl, loadInitialConfig} from './config'

const db = database()
await db.list()
const initial = loadInitialConfig()
if (initial.mode === 'live' && !initial.apiKey && !isLoopbackUrl(initial.baseUrl)) {
  throw Error('Missing KINGDON_LLM_API_KEY / PI_API_KEY / OPENAI_API_KEY')
}
const app = build(db)
app.addHook('onClose', () => db.close())
console.log(await app.listen({host:'127.0.0.1', port:3100}), initial.mode, initial.model)
