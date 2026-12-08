// Recent commits for "What's new?", marking the ones newer than the client's version.
import { ok, route } from '../route'
import { currentVersion } from '../version'

function gitLog(args: string[]) {
	const out = Bun.spawnSync(['git', 'log', '--format=%h%x09%cI%x09%s', ...args], { cwd: import.meta.dir })
	if (out.exitCode) return []
	return out.stdout
		.toString()
		.trim()
		.split('\n')
		.filter(Boolean)
		.map((l) => {
			const [hash, date, subject] = l.split('\t')
			return { hash, date, subject }
		})
}

function isCommit(ref: string) {
	return (
		/^[0-9a-f]{4,40}$/.test(ref) &&
		Bun.spawnSync(['git', 'rev-parse', '--verify', `${ref}^{commit}`], { cwd: import.meta.dir }).exitCode === 0
	)
}

function isAncestor(ancestor: string, descendant: string) {
	return (
		Bun.spawnSync(['git', 'merge-base', '--is-ancestor', ancestor, descendant], { cwd: import.meta.dir }).exitCode === 0
	)
}

export const GET = route('public', (c) => {
	const latest = currentVersion()
	const head = isCommit(latest) ? latest : 'HEAD'
	const sinceParam = c.url.searchParams.get('since') ?? ''
	const current = /^[0-9a-f]{4,40}$/.test(sinceParam) ? sinceParam : null
	if (current && isCommit(current) && isAncestor(current, head)) {
		const newer = gitLog([`${current}..${head}`]).map((x) => ({ ...x, isNew: true, isCurrent: false }))
		const tailLimit = Math.max(5, 20 - newer.length)
		const older = gitLog(['-n', String(tailLimit), current]).map((x, i) => ({
			...x,
			isNew: false,
			isCurrent: i === 0,
		}))
		return ok({ version: latest, current, commits: [...newer, ...older] })
	}
	const commits = gitLog(['-n', '20', head]).map((x, i) => ({
		...x,
		isNew: false,
		isCurrent: current ? x.hash === current : i === 0,
	}))
	return ok({ version: latest, current, commits })
})
