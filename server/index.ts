// Starts the server: checks the web build, listens, logs its sizes, and on SIGTERM stops taking requests,
// lets open ones finish and exits.
import { fetch, version } from './app'
import { config } from './config'
import { log } from './log'
import { requireBuild } from './static'
import { closeAll } from './sync'

await requireBuild()

const server = Bun.serve({ port: config.port, hostname: config.hostname, fetch, maxRequestBodySize: 64 * 1024 })
log(`${config.prod ? 'prod' : 'dev'} ${version} on http://${server.hostname}:${server.port}`)

// Sizes, after startup: logs, database, server code and client bundle.
setTimeout(() => {
	const root = new URL('..', import.meta.url).pathname
	const size = (path: string) => Bun.spawnSync(['du', '-sh', path]).stdout.toString().split('\t')[0] || '-'
	log(
		`sizes: logs ${size(config.logs)}, database ${size(config.db)}, server ${size(root + 'server')}, client ${size(config.dist)}`,
	)
}, 1000)

process.on('SIGTERM', async () => {
	log('SIGTERM: stopping')
	closeAll()
	await server.stop()
	process.exit(0)
})
