// Dev server: Vite with hot reload on config.port, proxying the server's own paths to the API on the next port.
// ./dev runs this under bun --watch, so server edits restart the process.
import { createServer } from 'vite'
import { fetch } from './app'
import { config } from './config'
import { runtime } from './runtime'
import { log } from './log'

const api = Bun.serve({
	port: config.port + 1,
	hostname: config.hostname,
	fetch,
	maxRequestBodySize: runtime.maxRequestBodySize,
})
const target = `http://${api.hostname}:${api.port}`
const vite = await createServer({
	server: {
		port: config.port,
		host: config.hostname,
		strictPort: true,
		allowedHosts: ['.local'],
		proxy: Object.fromEntries(runtime.paths.map((p) => [p, { target, xfwd: true }])),
	},
})
await vite.listen()
log(`dev on http://${config.hostname}:${config.port}`)
await runtime.start(true)
