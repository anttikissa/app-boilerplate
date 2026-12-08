// Plain lines with a local timestamp, on stdout and in one file per day under config.logs, and a watch
// that names a blocked thread.
import { appendFileSync, mkdirSync } from 'node:fs'
import { config } from './config'

if (config.logs) mkdirSync(config.logs, { recursive: true })

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

// "2026-12-08 13:50:01.123", local time.
function stamp(d = new Date()) {
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
}

// Where lines go besides the file; tests replace it.
export const out = { write: (line: string) => console.log(line) }

export function log(text: string) {
	const line = `${stamp()} ${text}`
	out.write(line)
	if (config.logs) appendFileSync(`${config.logs}/${line.slice(0, 10)}.log`, line + '\n')
}

// Logs when the one thread was blocked over 1 s: every request waited that long.
export function watchStalls() {
	let last = performance.now()
	setInterval(() => {
		const now = performance.now()
		if (now - last > 1500) log(`thread blocked ${Math.round(now - last - 500)} ms`)
		last = now
	}, 500).unref()
}
