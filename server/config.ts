// Settings for the selected environment (dev, or prod with --prod) and its secrets from .env.dev or
// .env.prod. Secrets never enter process.env.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { validateDataPath } from './data-path'
import { site } from './site'
import { tmpdir } from 'node:os'
import { parseEnv } from 'node:util'

function flag(name: string, fallback: string) {
	const i = Bun.argv.indexOf(`--${name}`)
	return i > 0 ? Bun.argv[i + 1] : fallback
}

const prod = Bun.argv.includes('--prod')
const test = Bun.argv.includes('--test-config')
const envFile = prod ? '.env.prod' : '.env.dev'
const keys = ['VAPID_JSON', 'APNS_P8'] as const
const path = (name: string) => new URL(`../${name}`, import.meta.url).pathname
const secrets: Record<string, string | undefined> = test ? {} : loadSecrets()

function loadSecrets() {
	if (!existsSync(path(envFile))) {
		if (!prod && existsSync(path('.env.prod'))) throw new Error('Only .env.prod is here. Add --prod to use prod.')
		throw new Error('New checkout? Copy .env.example to .env.dev.')
	}
	const values = parseEnv(readFileSync(path(envFile), 'utf8'))
	const missing = keys.filter((key) => !values[key]?.trim())
	if (missing.length) console.warn(`${envFile}: unset keys: ${missing.join(', ')}`)
	const unknown = Object.keys(values).filter((key) => !keys.some((known) => key === known) && !pluginKey(key))
	if (unknown.length) console.warn(`${envFile}: unknown keys (typo?): ${unknown.join(', ')}`)
	return values
}

// Plugins in plugins/<name>/ may read secrets that start with their name in capitals, such as SLACK_TOKEN.
function pluginKey(key: string) {
	const name = key.split('_')[0].toLowerCase()
	return key.includes('_') && existsSync(path(`plugins/${name}/index.ts`))
}

export function optionalSecret(key: (typeof keys)[number] | `${Uppercase<string>}_${string}`) {
	return secrets[key]?.trim() || undefined
}

export function secret(key: Parameters<typeof optionalSecret>[0]) {
	const value = optionalSecret(key)
	if (!value) throw new Error(`${key} is not set in ${envFile}`)
	return value
}

// The app's name, for its log folder; another instance of the same code on one host sets its own.
const name = flag('name', (JSON.parse(readFileSync(path('package.json'), 'utf8')) as { name: string }).name)
// Both dev and prod keep data at ./data; prod allows a regular directory or a direct symlink to ~/disk/<name>.
const data = test ? mkdtempSync(`${tmpdir()}/app-test-`) : flag('data', 'data')
if (!test) validateDataPath({ prod, name, data })
export function removeTestData() {
	if (test) rmSync(data, { recursive: true, force: true })
}
if (test) process.on('exit', removeTestData)
const buildDir = test && Bun.argv.includes('--test-build') ? 'dist-test' : prod ? 'dist-prod' : 'dist-dev'
const releaseDir = path(`web-release/${buildDir}`)

export const config = {
	prod,
	test,
	name,
	envPath: test ? '' : path(envFile),
	dist: existsSync(releaseDir) ? releaseDir : path(buildDir),
	port: Number(flag('port', prod ? '6800' : '4040')),
	// Loopback only: Caddy on the same host serves prod, and dev accounts are disposable.
	hostname: flag('hostname', '127.0.0.1'),
	data,
	db: test ? flag('smoke-copy', ':memory:') : `${data}/app.sqlite`,
	// Attached files, named by their secret ids.
	files: `${data}/files`,
	logs: test ? '' : prod ? `/var/log/${name}` : `${data}/logs`,
	// The origin people and agents use; push messages, canonical links, and sitemaps name it.
	origin: flag('origin', prod ? 'https://app.example.com' : 'http://localhost:4040'),
	// --private closes the instance: no guests, crawlers or new accounts; accounts come from the CLI.
	// Public crawlability (robots.txt, sitemap.xml, server-rendered HTML/Markdown).
	crawlable: site.crawlable && !Bun.argv.includes('--private'),
	signup: !Bun.argv.includes('--private'),
	// Operator details shown on /about, /contact, /privacy, and publisher metadata.
	operator: {
		name: flag('operator', site.name),
		email: flag('contact-email', site.email),
		country: flag('operator-country', ''),
	},
	// APNs: the key id and team of APNS_P8, and the iOS app's bundle id. Empty turns APNs off.
	apns: { keyId: '', team: '', topic: '' },
}
