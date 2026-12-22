import {defineConfig} from 'vitest/config'
import {existsSync} from 'node:fs'
if (existsSync('.env')) process.loadEnvFile()
export default defineConfig({test:{include:['evals/**/*.test.ts']}})
