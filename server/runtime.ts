// Hello needs file uploads, public pages, plugin startup and photo migration.
import { maxFileBytes } from './files'
import { startPlugins } from './plugins'
import { sizeOldPhotos } from './status'

export const runtime = {
	maxRequestBodySize: maxFileBytes,
	paths: ['/api', '/files/', '/robots.txt', '/sitemap.xml', '/about', '/contact', '/privacy'],
	async start(dev: boolean) {
		await startPlugins()
		if (!dev) await sizeOldPhotos()
	},
}
