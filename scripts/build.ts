// Builds the web client with Vite into the environment's dist folder, then adds what Vite does not make:
// the service worker, the dev icons and manifest name, and version.txt.
import { cpSync, rmSync } from 'node:fs'

const prod = Bun.argv.includes('--prod')
const root = new URL('..', import.meta.url).pathname
const out = `${root}${Bun.argv.includes('--test-build') ? 'dist-test' : prod ? 'dist-prod' : 'dist-dev'}`
const version =
	Bun.spawnSync(['git', 'rev-parse', '--short', 'HEAD'], { cwd: root }).stdout.toString().trim() || 'unknown'
const tmp = `${out}.tmp`

const run = Bun.spawnSync(['bun', '--bun', 'vite', 'build', '--mode', prod ? 'production' : 'development'], {
	cwd: root,
	env: { ...process.env, NODE_ENV: prod ? 'production' : 'development' },
	stdout: 'ignore',
	stderr: 'inherit',
})
if (run.exitCode) process.exit(run.exitCode)
rmSync(tmp, { recursive: true, force: true })
// Vite writes dist/client (the page) and dist/server (the shell renderer, not needed after the build).
cpSync(`${root}dist/client`, tmp, { recursive: true })
rmSync(`${root}dist`, { recursive: true, force: true })
if (!prod) {
	for (const s of [32, 180, 192, 512]) cpSync(`${root}public/icon-dev-${s}.png`, `${tmp}/icon-${s}.png`)
	const manifest = await Bun.file(`${tmp}/manifest.webmanifest`).json()
	manifest.name = manifest.short_name = `${manifest.name} Dev`
	await Bun.write(`${tmp}/manifest.webmanifest`, JSON.stringify(manifest, null, '\t'))
}
const worker = await Bun.build({ entrypoints: [`${root}src/sw.ts`], outdir: tmp, minify: prod })
if (!worker.success) throw new AggregateError(worker.logs, 'Build failed')
// Single source of truth for the served client version; server/version.ts reads this file.
await Bun.write(`${tmp}/version.txt`, `${version}\n`)
rmSync(out, { recursive: true, force: true })
cpSync(tmp, out, { recursive: true })
rmSync(tmp, { recursive: true, force: true })
console.log(`built ${out.slice(root.length)} ${version}`)
