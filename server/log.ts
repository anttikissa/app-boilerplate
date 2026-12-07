// Plain lines with an ISO timestamp: on stdout, and in one file per day under config.logs.
import { appendFileSync, mkdirSync } from 'node:fs'
import { config } from './config'

if (config.logs) mkdirSync(config.logs, { recursive: true })

export function log(text: string) {
	const line = `${new Date().toISOString()} ${text}`
	console.log(line)
	if (config.logs) appendFileSync(`${config.logs}/${line.slice(0, 10)}.log`, line + '\n')
}
