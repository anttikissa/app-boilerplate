// Starts the plugins named by --plugins. Each plugins/<name>/index.ts exports start(), which gets a mirror
// to write outside content into the app, its own secrets (<NAME>_<KEY> in the env file) and a log.
import { config, secret } from './config'
import { log } from './log'
import { type Mirror, mirror } from './mirror'

export type Plugin = {
	start(ctx: { mirror: Mirror; secret: (key: string) => string; log: (text: string) => void }): void | Promise<void>
}

export async function startPlugins() {
	for (const name of config.plugins) {
		const plugin: Plugin = await import(`../plugins/${name}/index.ts`)
		const prefix = name.toUpperCase()
		await plugin.start({
			mirror: mirror(name),
			secret: (key) => secret(`${prefix}_${key}` as Parameters<typeof secret>[0]),
			log: (text) => log(`${name}: ${text}`),
		})
	}
}
