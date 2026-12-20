// Enforce where production and development store their data directory so live data never sits in
// scratch storage and development never writes into production data.
import { lstatSync, readlinkSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export type DataPathCheck = {
	prod: boolean
	name: string
	data: string
	cwd?: string
	home?: string
}

function lstatOrNull(target: string) {
	try {
		return lstatSync(target)
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
		throw error
	}
}

function realpathOrNull(target: string) {
	try {
		return realpathSync(target)
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
		throw error
	}
}

function resolveDeepest(target: string): string {
	const parts: string[] = []
	let cur = resolve(target)
	while (true) {
		const real = realpathOrNull(cur)
		if (real !== null) return parts.length ? join(real, ...parts.reverse()) : real
		const parent = dirname(cur)
		if (parent === cur) return target
		parts.push(basename(cur))
		cur = parent
	}
}

function isInside(path: string, root: string) {
	return path === root || path.startsWith(root + sep)
}

function stripTrailingSlashes(target: string) {
	return target.length > 1 ? target.replace(/\/+$/, '') : target
}

export function validateDataPath({ prod, name, data, cwd = process.cwd(), home = homedir() }: DataPathCheck) {
	if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
		throw new Error(`Invalid instance name for data path check: ${name}`)
	}
	const resolved = stripTrailingSlashes(resolve(cwd, data))
	const realHome = realpathOrNull(home) ?? resolve(home)
	const realDisk = realpathOrNull(join(realHome, 'disk'))

	if (prod) {
		const stat = lstatOrNull(resolved)
		if (!stat) throw new Error(`Missing production data directory: ${resolved}`)

		const parent = realpathOrNull(dirname(resolved))
		const prodDir = realpathOrNull(join(realHome, `${name}-prod`)) ?? join(realHome, `${name}-prod`)
		const stagingDir =
			realpathOrNull(join(realHome, 'attic', `${name}-prod-next`)) ?? join(realHome, 'attic', `${name}-prod-next`)
		if (basename(resolved) !== 'data' || (parent !== prodDir && parent !== stagingDir)) {
			throw new Error(`Production data must live at ${join(prodDir, 'data')} (or deploy staging), got ${resolved}`)
		}

		if (stat.isSymbolicLink()) {
			const rawTarget = readlinkSync(resolved)
			if (!isAbsolute(rawTarget)) {
				throw new Error(`Production data symlink must be absolute, got ${resolved} -> ${rawTarget}`)
			}
			const cleanTarget = stripTrailingSlashes(rawTarget)
			if (!realDisk) {
				throw new Error(`Production data symlink requires ~/disk/${name}, got ${resolved} -> ${rawTarget}`)
			}
			const targetStat = lstatOrNull(cleanTarget)
			if (!targetStat) {
				throw new Error(`Production data symlink target does not exist: ${resolved} -> ${rawTarget}`)
			}
			if (targetStat.isSymbolicLink() || !targetStat.isDirectory()) {
				throw new Error(`Production data symlink must point to a real directory: ${resolved} -> ${rawTarget}`)
			}
			const realTarget = realpathSync(cleanTarget)
			const expected = join(realDisk, name)
			if (realTarget !== expected) {
				throw new Error(`Production data symlink must point to ${expected}, got ${resolved} -> ${realTarget}`)
			}
			return
		}

		if (!stat.isDirectory()) {
			throw new Error(`Production data path must be a directory or symlink: ${resolved}`)
		}
		return
	}

	const stat = lstatOrNull(resolved)
	if (stat?.isSymbolicLink()) {
		throw new Error(`Development data cannot be a symlink: ${resolved} -> ${readlinkSync(resolved)}`)
	}
	if (stat && !stat.isDirectory()) {
		throw new Error(`Development data path must be a directory: ${resolved}`)
	}
	const realData = resolveDeepest(resolved)
	if (realDisk && isInside(realData, realDisk)) {
		throw new Error(`Development data cannot live inside production volume ${realDisk}: ${resolved}`)
	}
	if (isInside(realData, realHome)) {
		const top = relative(realHome, realData).split(sep)[0]
		if (top && top.endsWith('-prod')) {
			throw new Error(`Development data cannot live inside production directory ~/${top}: ${resolved}`)
		}
	}
}

if (import.meta.main) {
	const flag = (key: string, fallback: string) => {
		const i = Bun.argv.indexOf(`--${key}`)
		return i > 0 && Bun.argv[i + 1] ? Bun.argv[i + 1]! : fallback
	}
	validateDataPath({
		prod: Bun.argv.includes('--prod'),
		name: flag('name', ''),
		data: flag('data', 'data'),
		cwd: process.cwd(),
		home: flag('home', homedir()),
	})
}
