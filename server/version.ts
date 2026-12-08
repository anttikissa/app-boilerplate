// The served web build's version: one source of truth, written by scripts/build.ts into
// config.dist/version.txt, with git HEAD as the fallback when no web build exists (e.g. unit tests).
import { readFileSync } from 'node:fs'
import { config } from './config'

function gitHead() {
	const out = Bun.spawnSync(['git', 'rev-parse', '--short', 'HEAD'], { cwd: import.meta.dir })
	return out.exitCode ? 'unknown' : out.stdout.toString().trim()
}

export function currentVersion() {
	try {
		const built = readFileSync(`${config.dist}/version.txt`, 'utf8').trim()
		if (built) return built
	} catch {}
	return gitHead()
}

export const version = currentVersion()
