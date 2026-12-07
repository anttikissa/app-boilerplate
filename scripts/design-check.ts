// Match staged client code to the specs that name it, using the index rather than unstaged edits.
import { execFileSync } from 'node:child_process'

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' })
const paths = (text: string) => text.split('\0').filter(Boolean)
const changed = new Set(paths(git('diff', '--cached', '--name-only', '-z')))
const message = await Bun.file(Bun.argv[2]).text()
if (/^Design: no change \([^\n]+\)$/m.test(message)) process.exit(0)

const specs = new Map<string, string[]>()
for (const path of paths(git('ls-files', '-z', 'design'))) {
	if (!path.endsWith('.md')) continue
	const code = /^Code: (.+)$/m.exec(git('show', `:${path}`))?.[1]
	for (const file of code?.split(/,\s*/) ?? []) specs.set(file, [...(specs.get(file) ?? []), path])
}
for (const file of changed) {
	const named = specs.get(file)
	if (named && !named.some((path) => changed.has(path))) {
		console.error(`${file}: update ${named.join(' or ')} or add a Design: no change (<reason>) trailer.`)
		process.exitCode = 1
	}
}
