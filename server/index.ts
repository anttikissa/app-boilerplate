// Starts the server: checks the web build, listens, logs its sizes, and on SIGTERM stops taking requests,
// lets open ones finish and exits.
import { counts, fetch } from './app'
import { config } from './config'
import { maxFileBytes } from './files'
import { log, watchStalls } from './log'
import { startPlugins } from './plugins'
import { sizeOldPhotos } from './status'
import { requireBuild } from './static'
import { closeAll, openStreams } from './sync'
import { version } from './version'

await requireBuild()

// The largest body is one uploaded file.
const server = Bun.serve({ port: config.port, hostname: config.hostname, fetch, maxRequestBodySize: maxFileBytes })
log(`${config.prod ? 'prod' : 'dev'} ${version} on http://${server.hostname}:${server.port}`)
await startPlugins()
await sizeOldPhotos()

// Sizes, after startup: logs, database, server code and client bundle.
setTimeout(() => {
	const root = new URL('..', import.meta.url).pathname
	const size = (path: string) => Bun.spawnSync(['du', '-sh', path]).stdout.toString().split('\t')[0] || '-'
	log(
		`sizes: logs ${size(config.logs)}, database ${size(config.db)}, server ${size(root + 'server')}, client ${size(config.dist)}`,
	)
}, 1000)

watchStalls()

// Once an hour: the requests since the last line, the open event streams and the memory in use.
setInterval(() => {
	const { requests, errors, slow } = counts
	const mb = Math.round(process.memoryUsage.rss() / 1e6)
	log(`stats: ${requests} requests, ${errors} server errors, ${slow} slow, ${openStreams()} streams, ${mb} MB memory`)
	Object.assign(counts, { requests: 0, errors: 0, slow: 0 })
}, 3_600_000).unref()

process.on('SIGTERM', async () => {
	log('SIGTERM: stopping')
	closeAll()
	await server.stop()
	process.exit(0)
})
