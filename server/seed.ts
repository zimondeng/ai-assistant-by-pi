import mysql from 'mysql2/promise'
import {readFile} from 'node:fs/promises'
import {options} from './db'
import rows from './guides.json'

const c = await mysql.createConnection({...options,multipleStatements:true})
try {
  const schema = await readFile('server/schema.sql','utf8')
  for (const db of ['pi_demo','pi_demo_test']) {
    await c.query(`CREATE DATABASE IF NOT EXISTS ${db} CHARACTER SET utf8mb4; USE ${db}; ${schema}`)
    for (const row of rows)
      await c.query('INSERT INTO knowledge SET ? ON DUPLICATE KEY UPDATE ?', [row,row])
    console.log(db, rows.length)
  }
} finally { await c.end() }
