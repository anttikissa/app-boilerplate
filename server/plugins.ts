// Starts the plugins named by --plugins. Each plugins/<name>/index.ts exports start(), which gets a mirror
// to write outside content into the app, its own secrets (<NAME>_<KEY> in the env file) and a log.
import { config, optionalSecret, secret } from './config'
import { log } from './log'
import { type Mirror, mirror } from './mirror'

export type Plugin = {
	start(ctx: {
		mirror: Mirror
		secret: (key: string) => string
		optionalSecret: (key: string) => string | undefined
		data: string
		envPath: string
		log: (text: string) => void
	}): void | Promise<void>
}

export async function startPlugins() {
	const i = Bun.argv.indexOf('--plugins')
	for (const name of i > 0 ? Bun.argv[i + 1].split(',') : []) {
		const plugin: Plugin = await import(`../plugins/${name}/index.ts`)
		const prefix = name.toUpperCase()
		await plugin.start({
			mirror: mirror(name),
			secret: (key) => secret(`${prefix}_${key}` as Parameters<typeof secret>[0]),
			optionalSecret: (key) => optionalSecret(`${prefix}_${key}` as Parameters<typeof optionalSecret>[0]),
			data: `${config.data}/${name}`,
			envPath: config.envPath,
			log: (text) => log(`${name}: ${text}`),
		})
	}
}
