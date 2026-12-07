// Bundles the web client (src/index.html and its imports), the service worker and public/ into the
// environment's dist folder. With --watch it rebuilds when src/, shared/ or public/ change.
import { cpSync, rmSync, watch } from 'node:fs'

const prod = Bun.argv.includes('--prod')
const root = new URL('..', import.meta.url).pathname
const out = `${root}${prod ? 'dist-prod' : 'dist-dev'}`
const version = Bun.spawnSync(['git', 'rev-parse', '--short', 'HEAD'], { cwd: root }).stdout.toString().trim()

const publicLinks = [
	'<link rel="manifest" href="/manifest.webmanifest">',
	'<link rel="icon" href="/icon-32.png">',
	'<link rel="apple-touch-icon" href="/icon-180.png">',
].join('')

async function build() {
	const tmp = `${out}.tmp`
	rmSync(tmp, { recursive: true, force: true })
	cpSync(`${root}public`, tmp, { recursive: true })
	if (!prod) for (const s of [32, 180, 192, 512]) cpSync(`${root}public/icon-dev-${s}.png`, `${tmp}/icon-${s}.png`)
	const define = { BUILD_VERSION: JSON.stringify(version), BUILD_DEV: String(!prod) }
	const page = await Bun.build({
		entrypoints: [`${root}src/index.html`],
		outdir: tmp,
		minify: prod,
		sourcemap: 'linked',
		publicPath: '/',
		naming: { entry: '[name].[ext]', chunk: 'assets/[name]-[hash].[ext]', asset: 'assets/[name]-[hash].[ext]' },
		define,
	})
	const worker = await Bun.build({ entrypoints: [`${root}src/sw.ts`], outdir: tmp, minify: prod, define })
	for (const r of [page, worker]) if (!r.success) throw new AggregateError(r.logs, 'Build failed')
	// Bun's HTML bundler would try to resolve links to public/ files, so they go in after bundling.
	const html = Bun.file(`${tmp}/index.html`)
	await Bun.write(html, (await html.text()).replace('<!--public-->', publicLinks))
	rmSync(out, { recursive: true, force: true })
	cpSync(tmp, out, { recursive: true })
	rmSync(tmp, { recursive: true, force: true })
	console.log(`built ${out.slice(root.length)} ${version}`)
}

await build()
if (Bun.argv.includes('--watch')) {
	let timer: ReturnType<typeof setTimeout> | undefined
	for (const dir of ['src', 'shared', 'public'])
		watch(`${root}${dir}`, { recursive: true }, () => {
			clearTimeout(timer)
			timer = setTimeout(() => build().catch((e) => console.error(e)), 100)
		})
}
