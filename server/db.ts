import {readFileSync} from 'node:fs'
import mysql, {type RowDataPacket} from 'mysql2/promise'
import type {Guide} from './search'

export const options = {
  serverPublicKey:process.env.DB_PUBLIC_KEY ? readFileSync(process.env.DB_PUBLIC_KEY) : undefined,
  host:'127.0.0.1', port:Number(process.env.DB_PORT || 3306),
  user:process.env.DB_USER, password:process.env.DB_PASSWORD, charset:'utf8mb4'
}
export function database(test = false) {
  const pool = mysql.createPool({...options,database:test?'pi_demo_test':'pi_demo'})
  return {
    async list() {
      const [rows] = await pool.query<(Guide & RowDataPacket)[]>('SELECT * FROM knowledge ORDER BY id')
      return rows
    },
    async save(id:string, question:string, answer:string) {
      const c = await pool.getConnection()
      try {
        await c.beginTransaction()
        await c.execute('INSERT INTO sessions(id) VALUES (?)',[id])
        await c.execute("INSERT INTO messages(session_id,speaker,body) VALUES (?, 'user', ?),(?, 'assistant', ?)",[id,question,id,answer])
        await c.commit()
      } catch (e) {
        await c.rollback()
        throw e
      } finally { c.release() }
    },
    close:()=>pool.end()
  }
}

