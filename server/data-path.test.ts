// Verify production and development data-location rules and deploy safety guards.
import { afterEach, describe, expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import {
	chmodSync,
	copyFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readlinkSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateDataPath } from './data-path'

const dirs: string[] = []
function tempDir(prefix: string) {
	const dir = mkdtempSync(join(tmpdir(), prefix))
	dirs.push(dir)
	return dir
}

afterEach(() => {
	while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function makeHost() {
	const root = tempDir('data-path-host-')
	const home = join(root, 'home')
	const volume = join(root, 'volume')
	mkdirSync(home, { recursive: true })
	mkdirSync(volume, { recursive: true })
	symlinkSync(volume, join(home, 'disk'))
	mkdirSync(join(volume, 'hello'), { recursive: true })
	mkdirSync(join(volume, 'kk'), { recursive: true })
	mkdirSync(join(volume, 'hal', 'scratch-run'), { recursive: true })
	mkdirSync(join(home, 'hello-prod'), { recursive: true })
	mkdirSync(join(home, 'kk-prod'), { recursive: true })
	mkdirSync(join(home, 'hello'), { recursive: true })
	mkdirSync(join(home, 'attic', 'hello-prod-next'), { recursive: true })
	return { root, home, volume }
}

describe('validateDataPath', () => {
	test('allows a regular production directory and staging directory, with or without ~/disk', () => {
		const home = tempDir('data-path-nodisk-')
		mkdirSync(join(home, 'hello-prod', 'data'), { recursive: true })
		mkdirSync(join(home, 'attic', 'hello-prod-next', 'data'), { recursive: true })

		expect(() =>
			validateDataPath({ prod: true, name: 'hello', data: 'data', cwd: join(home, 'hello-prod'), home }),
		).not.toThrow()
		expect(() =>
			validateDataPath({
				prod: true,
				name: 'hello',
				data: 'data',
				cwd: join(home, 'attic', 'hello-prod-next'),
				home,
			}),
		).not.toThrow()
	})

	test('allows an absolute symlink straight to ~/disk/<instance> in prod, staging and mirrors', () => {
		const { home } = makeHost()
		symlinkSync(join(home, 'disk', 'hello'), join(home, 'hello-prod', 'data'))
		symlinkSync(join(home, 'disk', 'hello'), join(home, 'attic', 'hello-prod-next', 'data'))
		symlinkSync(join(home, 'disk', 'kk'), join(home, 'kk-prod', 'data'))

		expect(() =>
			validateDataPath({ prod: true, name: 'hello', data: 'data', cwd: join(home, 'hello-prod'), home }),
		).not.toThrow()
		expect(() =>
			validateDataPath({
				prod: true,
				name: 'hello',
				data: 'data',
				cwd: join(home, 'attic', 'hello-prod-next'),
				home,
			}),
		).not.toThrow()
		expect(() =>
			validateDataPath({ prod: true, name: 'kk', data: 'data', cwd: join(home, 'kk-prod'), home }),
		).not.toThrow()
	})

	test('rejects missing, scratch, cross-instance, relative, broken and chained production paths', () => {
		const { home, volume } = makeHost()
		const prodCwd = join(home, 'hello-prod')

		// Missing data directory
		expect(() => validateDataPath({ prod: true, name: 'hello', data: 'data', cwd: prodCwd, home })).toThrow(
			/Missing production data/,
		)

		// Scratch directory symlink
		symlinkSync(join(home, 'disk', 'hal', 'scratch-run'), join(prodCwd, 'data'))
		expect(() => validateDataPath({ prod: true, name: 'hello', data: 'data', cwd: prodCwd, home })).toThrow(
			/must point to/,
		)
		rmSync(join(prodCwd, 'data'))

		// Cross-instance symlink
		symlinkSync(join(home, 'disk', 'kk'), join(prodCwd, 'data'))
		expect(() => validateDataPath({ prod: true, name: 'hello', data: 'data', cwd: prodCwd, home })).toThrow(
			/must point to/,
		)
		rmSync(join(prodCwd, 'data'))

		// Relative symlink
		symlinkSync('../disk/hello', join(prodCwd, 'data'))
		expect(() => validateDataPath({ prod: true, name: 'hello', data: 'data', cwd: prodCwd, home })).toThrow(
			/must be absolute/,
		)
		rmSync(join(prodCwd, 'data'))

		// Broken symlink
		symlinkSync(join(home, 'disk', 'missing'), join(prodCwd, 'data'))
		expect(() => validateDataPath({ prod: true, name: 'hello', data: 'data', cwd: prodCwd, home })).toThrow(
			/does not exist/,
		)
		rmSync(join(prodCwd, 'data'))

		// Chained symlink (even with a trailing slash on the link target)
		rmSync(join(volume, 'hello'), { recursive: true })
		symlinkSync(join(volume, 'hal', 'scratch-run'), join(volume, 'hello'))
		symlinkSync(join(home, 'disk', 'hello') + '/', join(prodCwd, 'data'))
		expect(() => validateDataPath({ prod: true, name: 'hello', data: 'data', cwd: prodCwd, home })).toThrow(
			/real directory/,
		)
		rmSync(join(prodCwd, 'data'))

		// Prod launched from dev checkout
		mkdirSync(join(home, 'hello', 'data'), { recursive: true })
		expect(() => validateDataPath({ prod: true, name: 'hello', data: 'data', cwd: join(home, 'hello'), home })).toThrow(
			/must live at/,
		)
	})

	test('allows local dev directories and rejects dev symlinks or overrides into production storage', () => {
		const { home } = makeHost()
		const devCwd = join(home, 'hello')
		const scratchInit = tempDir('init-db-')

		// Default local dir (not yet created and existing)
		expect(() => validateDataPath({ prod: false, name: 'hello', data: 'data', cwd: devCwd, home })).not.toThrow()
		mkdirSync(join(devCwd, 'data'), { recursive: true })
		expect(() => validateDataPath({ prod: false, name: 'hello', data: 'data', cwd: devCwd, home })).not.toThrow()
		expect(() =>
			validateDataPath({ prod: false, name: 'hello', data: join(scratchInit, 'fresh'), cwd: devCwd, home }),
		).not.toThrow()

		// Symlink in dev checkout
		rmSync(join(devCwd, 'data'), { recursive: true })
		symlinkSync(join(home, 'disk', 'hello'), join(devCwd, 'data'))
		expect(() => validateDataPath({ prod: false, name: 'hello', data: 'data', cwd: devCwd, home })).toThrow(
			/cannot be a symlink/,
		)
		rmSync(join(devCwd, 'data'))

		// --data into ~/disk (existing or nested new dir)
		expect(() =>
			validateDataPath({ prod: false, name: 'hello', data: join(home, 'disk', 'hello'), cwd: devCwd, home }),
		).toThrow(/production volume/)
		expect(() =>
			validateDataPath({
				prod: false,
				name: 'hello',
				data: join(home, 'disk', 'kk', 'sub'),
				cwd: devCwd,
				home,
			}),
		).toThrow(/production volume/)

		// --data into a regular-directory production instance (same or other app)
		mkdirSync(join(home, 'other-prod', 'data'), { recursive: true })
		expect(() =>
			validateDataPath({ prod: false, name: 'hello', data: join(home, 'other-prod', 'data'), cwd: devCwd, home }),
		).toThrow(/production directory/)
	})
})

function git(cwd: string, args: string[]) {
	const result = Bun.spawnSync(['git', ...args], {
		cwd,
		env: {
			...process.env,
			GIT_AUTHOR_NAME: 'Test',
			GIT_AUTHOR_EMAIL: 'test@example.com',
			GIT_COMMITTER_NAME: 'Test',
			GIT_COMMITTER_EMAIL: 'test@example.com',
		},
	})
	if (result.exitCode !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString()}`)
	return result.stdout.toString().trim()
}

function initProdDb(file: string) {
	const db = new Database(file, { create: true })
	db.exec('CREATE TABLE migrations (filename TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);')
	db.query('INSERT INTO migrations (filename, applied_at) VALUES (?, ?)').run('0001_init.sql', Date.now())
	db.close()
}

function setupDeployFixture(opts: { name?: string; testScript?: string; dbScript?: string } = {}) {
	const instance = opts.name ?? 'demo'
	const root = tempDir('deploy-fixture-')
	const home = join(root, 'home')
	const volume = join(root, 'volume')
	const bin = join(root, 'bin')
	const origin = join(root, 'origin.git')
	const work = join(root, 'work')
	mkdirSync(home, { recursive: true })
	mkdirSync(volume, { recursive: true })
	mkdirSync(bin, { recursive: true })
	mkdirSync(work, { recursive: true })
	symlinkSync(volume, join(home, 'disk'))
	mkdirSync(join(volume, instance), { recursive: true })
	mkdirSync(join(volume, 'hal', 'scratch'), { recursive: true })

	git(root, ['init', '--bare', '--initial-branch=main', origin])
	git(work, ['init', '--initial-branch=main'])
	git(work, ['remote', 'add', 'origin', origin])

	copyFileSync(new URL('../deploy', import.meta.url).pathname, join(work, 'deploy'))
	chmodSync(join(work, 'deploy'), 0o755)
	mkdirSync(join(work, 'server'), { recursive: true })
	mkdirSync(join(work, 'db', 'migrations'), { recursive: true })
	copyFileSync(new URL('./data-path.ts', import.meta.url).pathname, join(work, 'server', 'data-path.ts'))
	writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'demo' }) + '\n')
	Bun.spawnSync(['bun', 'install', '--save-text-lockfile'], { cwd: work })
	writeFileSync(join(work, 'db', 'migrations', '0001_init.sql'), 'SELECT 1;\n')
	writeFileSync(
		join(work, 'server', 'db.ts'),
		opts.dbScript ??
			`import { validateDataPath } from './data-path'
const flag = (k: string, d: string) => { const i = Bun.argv.indexOf('--' + k); return i > 0 ? Bun.argv[i + 1]! : d }
if (!Bun.argv.includes('--test-config')) {
  validateDataPath({ prod: Bun.argv.includes('--prod'), name: flag('name', 'demo'), data: flag('data', 'data') })
}
`,
	)
	writeFileSync(join(work, 'test'), opts.testScript ?? '#!/usr/bin/env bash\nexit 0\n')
	chmodSync(join(work, 'test'), 0o755)
	writeFileSync(join(work, 'build'), '#!/usr/bin/env bash\nmkdir -p dist-prod\n')
	chmodSync(join(work, 'build'), 0o755)

	git(work, ['add', '.'])
	git(work, ['commit', '-m', 'init'])
	git(work, ['push', '-u', 'origin', 'main'])
	const sha = git(work, ['rev-parse', '--short', 'HEAD'])

	const logFile = join(root, 'systemctl.log')
	writeFileSync(
		join(bin, 'systemctl'),
		`#!/usr/bin/env bash
echo "$*" >> "${logFile}"
if [[ "$*" == *" cat "* ]]; then
  echo "ExecStart=/bin/true --port 6899"
fi
exit 0
`,
	)
	chmodSync(join(bin, 'systemctl'), 0o755)
	writeFileSync(
		join(bin, 'curl'),
		`#!/usr/bin/env bash
printf '{"version":"%s"}\n' "${sha}"
`,
	)
	chmodSync(join(bin, 'curl'), 0o755)

	const app = join(home, `${instance}-prod`)
	mkdirSync(app, { recursive: true })
	writeFileSync(join(app, '.env.prod'), 'VAPID_JSON=\n')

	const runDeploy = (extraArgs: string[] = []) =>
		Bun.spawnSync([join(work, 'deploy'), ...extraArgs], {
			cwd: work,
			env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` },
		})

	return { root, home, volume, work, app, logFile, runDeploy, sha }
}

describe('deploy safety', () => {
	test('deploys a mirror instance with a valid ~/disk/<instance> symlink', () => {
		const { home, volume, app, runDeploy } = setupDeployFixture({ name: 'mirror' })
		symlinkSync(join(home, 'disk', 'mirror'), join(app, 'data'))
		initProdDb(join(volume, 'mirror', 'app.sqlite'))

		const res = runDeploy(['--prod', '--name', 'mirror'])
		expect(res.exitCode).toBe(0)
		expect(lstatSync(join(app, 'data')).isSymbolicLink()).toBe(true)
		expect(readlinkSync(join(app, 'data'))).toBe(join(home, 'disk', 'mirror'))
	})

	test('rejects scratch symlink and missing data before stopping the service', () => {
		const { home, volume, app, logFile, runDeploy } = setupDeployFixture()
		symlinkSync(join(home, 'disk', 'hal', 'scratch'), join(app, 'data'))
		initProdDb(join(volume, 'hal', 'scratch', 'app.sqlite'))

		const badLink = runDeploy(['--prod'])
		expect(badLink.exitCode).not.toBe(0)
		expect(badLink.stderr.toString()).toContain('must point to')
		expect(readFileSync(logFile, 'utf8')).not.toContain('stop')

		rmSync(join(app, 'data'))
		const missing = runDeploy(['--prod'])
		expect(missing.exitCode).not.toBe(0)
		expect(missing.stderr.toString()).toContain('Missing production data')
		expect(existsSync(join(app, 'data'))).toBe(false)
	})

	test('refuses candidate data collisions and preserves interrupted staging data', () => {
		const { home, volume, app, logFile, runDeploy } = setupDeployFixture({
			testScript: '#!/usr/bin/env bash\nmkdir -p data\n',
		})
		symlinkSync(join(home, 'disk', 'demo'), join(app, 'data'))
		initProdDb(join(volume, 'demo', 'app.sqlite'))

		const collision = runDeploy(['--prod'])
		expect(collision.exitCode).not.toBe(0)
		expect(collision.stderr.toString()).toContain('candidate has its own data')
		expect(readFileSync(logFile, 'utf8')).not.toContain('stop')

		// Running deploy again refuses to delete a staging folder that still holds data.
		const interrupted = runDeploy(['--prod'])
		expect(interrupted.exitCode).not.toBe(0)
		expect(interrupted.stderr.toString()).toContain('candidate has its own data')
		expect(existsSync(join(home, 'attic', 'demo-prod-next', 'data'))).toBe(true)
	})

	test('restores data and restarts the service when migration fails', () => {
		const { home, volume, app, logFile, runDeploy } = setupDeployFixture({
			dbScript: `if (!Bun.argv.includes('--test-config')) { console.error('boom'); process.exit(1) }\n`,
		})
		symlinkSync(join(home, 'disk', 'demo'), join(app, 'data'))
		initProdDb(join(volume, 'demo', 'app.sqlite'))

		const res = runDeploy(['--prod'])
		expect(res.exitCode).not.toBe(0)
		expect(res.stderr.toString()).toContain('Migration failed. Restored previous release.')
		expect(lstatSync(join(app, 'data')).isSymbolicLink()).toBe(true)
		expect(existsSync(join(app, '.env.prod'))).toBe(true)
		expect(readFileSync(logFile, 'utf8')).toContain('start demo.service')
	})

	test('refuses to prune an archived release that still contains data', () => {
		const { home, volume, app, runDeploy } = setupDeployFixture()
		symlinkSync(join(home, 'disk', 'demo'), join(app, 'data'))
		initProdDb(join(volume, 'demo', 'app.sqlite'))

		const attic = join(home, 'attic')
		for (let i = 1; i <= 5; i++) {
			const dir = join(attic, `demo-prod-2026010${i}T000000Z-aaaa00${i}`)
			mkdirSync(dir, { recursive: true })
			if (i === 1) mkdirSync(join(dir, 'data'), { recursive: true })
		}

		const res = runDeploy(['--prod'])
		expect(res.exitCode).not.toBe(0)
		expect(res.stderr.toString()).toContain('still contains data')
		expect(existsSync(join(attic, 'demo-prod-20260101T000000Z-aaaa001', 'data'))).toBe(true)
	})
})
