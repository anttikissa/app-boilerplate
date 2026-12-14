// Dev server: Vite with hot reload on config.port, proxying the server's own paths to the API on the next port.
// ./dev runs this under bun --watch, so server edits restart the process.
import { createServer } from 'vite'
import { fetch } from './app'
import { config } from './config'
import { maxFileBytes } from './files'
import { log } from './log'
import { startPlugins } from './plugins'

const api = Bun.serve({ port: config.port + 1, hostname: config.hostname, fetch, maxRequestBodySize: maxFileBytes })
const target = `http://${api.hostname}:${api.port}`
const paths = ['/api', '/files/', '/robots.txt', '/sitemap.xml', '/about', '/contact', '/privacy']
const vite = await createServer({
	server: {
		port: config.port,
		host: config.hostname,
		strictPort: true,
		proxy: Object.fromEntries(paths.map((p) => [p, { target, xfwd: true }])),
	},
})
await vite.listen()
log(`dev on http://${config.hostname}:${config.port}`)
await startPlugins()
