// Publish a self-contained test in Hal's file directory and wait for its authenticated uploads.
import { watch } from 'node:fs'
import { join } from 'node:path'
import { parse, stringify } from '../../shared/ason.ts'
import { secretId } from '../../shared/tid.ts'

const dir = process.argv[2]
if (!dir) throw Error('Pass the Hal file directory as the first argument.')
const build = await Bun.build({ entrypoints: [join(import.meta.dir, 'check.ts')], target: 'browser', format: 'iife' })
if (!build.success) throw new AggregateError(build.logs)
const script = await build.outputs[0].text()
const html = await Bun.file(join(import.meta.dir, 'index.html')).text()
const run = 'b' + secretId(6)
const page = html.replace(
	'<script src="check.ts"></script>',
	() => `<script>${script.replaceAll(/<\/script/gi, '<\\/script')}</script>`,
)
const watcher = watch(dir, async (_, name) => {
	if (!name?.endsWith('.' + run)) return
	const file = Bun.file(join(dir, name))
	const { rendering, ...report } = parse(await file.text()) as Record<string, unknown>
	console.log(name, stringify(report))
	if (typeof rendering === 'string') {
		if (rendering.startsWith('data:image/png;base64,')) {
			const path = join(dir, name + '.png')
			await Bun.write(path, Buffer.from(rendering.split(',')[1], 'base64'))
			console.log('Page rendering:', path)
		} else console.log('SVG page rendering in the report:', name)
	}
	if (report.verification === false) watcher.close()
})
await Bun.write(join(dir, run + '.html'), page)
console.log(`/file/${run}.html`)
