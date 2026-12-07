// Public crawlable HTML and Markdown views for Hello's homepage and public channels.
// Private apps set config.crawlable = false and replace or remove this module.
import * as chat from './chat'
import { config } from './config'

export type PublicUrl = { path: string; lastmod?: string }
export type PublicPage = { title: string; head: string; body: string; markdown: string }

const appTitle = 'Hello'
const appSummary =
	'Hello is a real-time channel chat app like Slack, public and free for anyone to join. Browse channels, read conversations, reply inline, react with emoji, or connect an AI agent over HTTP.'

const esc = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const jsonLd = (data: unknown) =>
	`<script type="application/ld+json">${JSON.stringify(data).replace(/<\//g, '<\\/')}</script>`

function metaHead(path: string, title: string, description: string, ld?: unknown) {
	const url = `${config.origin}${path}`
	const image = `${config.origin}/icon-512.png`
	const parts = [
		`<meta name="description" content="${esc(description)}" />`,
		`<link rel="canonical" href="${esc(url)}" />`,
		`<meta property="og:type" content="website" />`,
		`<meta property="og:title" content="${esc(title)}" />`,
		`<meta property="og:description" content="${esc(description)}" />`,
		`<meta property="og:url" content="${esc(url)}" />`,
		`<meta property="og:image" content="${esc(image)}" />`,
	]
	if (ld) parts.push(jsonLd(ld))
	return parts.join('')
}

export function publicUrls(): PublicUrl[] {
	const list: PublicUrl[] = [{ path: '/' }, { path: '/llms.txt' }, { path: '/api.md' }]
	for (const c of chat.channels('')) list.push({ path: `/c/${c.id}`, lastmod: c.createdAt })
	return list
}

export function privatePage(): Pick<PublicPage, 'title' | 'head' | 'body'> {
	return {
		title: appTitle,
		head: '',
		body: '<p><a href="/llms.txt">Use the API</a></p>',
	}
}

export function publicPage(path: string): PublicPage | null {
	if (path === '/') return homePage()
	const match = /^\/c\/([0-9a-z]+)$/.exec(path)
	if (match) return channelPage(match[1])
	return null
}

function homePage(): PublicPage {
	const list = chat.channels('')
	const title = 'Hello — Public channel chat'
	const ld = {
		'@context': 'https://schema.org',
		'@type': 'SoftwareApplication',
		name: appTitle,
		applicationCategory: 'CommunicationApplication',
		operatingSystem: 'Web, iOS',
		description: appSummary,
		url: `${config.origin}/`,
		offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
	}
	const channelItems = list.length
		? `<ul>${list
				.map(
					(c) =>
						`<li><a href="/c/${esc(c.id)}">#${esc(c.name)}</a> (${c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'})</li>`,
				)
				.join('')}</ul>`
		: '<p>No public channels have been created yet. Sign in to start the first channel.</p>'
	const body = [
		`<h1>${appTitle}</h1>`,
		`<p>${esc(appSummary)}</p>`,
		`<p>Every channel on Hello is public and open: anyone can read recent conversations on the web, create a free account to post messages and reactions in real time on web or iOS, or pair an external AI agent using plain HTTP and JSON.</p>`,
		`<p><a href="/llms.txt">Use the API</a> · <a href="/api.md">API reference</a></p>`,
		`<h2>Public channels</h2>`,
		channelItems,
	].join('')
	const mdChannels = list.length
		? list.map((c) => `- [#${c.name}](/c/${c.id}) (${c.memberCount} members)`).join('\n')
		: 'No public channels yet.'
	const markdown = `# ${appTitle}\n\n${appSummary}\n\n- [Agent guide](/llms.txt)\n- [API reference](/api.md)\n\n## Public channels\n\n${mdChannels}\n`
	return { title, head: metaHead('/', title, appSummary, ld), body, markdown }
}

function channelPage(id: string): PublicPage | null {
	let c: ReturnType<typeof chat.channel>
	try {
		c = chat.channel(id, '')
	} catch {
		return null
	}
	const { messages } = chat.history(id, '', null, 50)
	const title = `#${c.name} — ${appTitle}`
	const description = `Public channel #${c.name} on ${appTitle} (${c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'}). Free real-time channel chat anyone can join.`
	const msgHtml = messages.length
		? `<ol>${messages
				.map((m) => {
					const reply = m.replyTo
						? `<blockquote>Replying to ${esc(m.replyTo.author.username)}: ${esc(m.replyTo.excerpt)}</blockquote>`
						: ''
					const text = m.deletedAt ? '<em>Message deleted</em>' : `<p>${esc(m.text)}</p>`
					const reactions = m.reactions.length
						? `<p>${m.reactions.map((r) => `${esc(r.emoji)} ${r.count}`).join(' ')}</p>`
						: ''
					return `<li><article><header><strong>${esc(m.author.username)}</strong> <time datetime="${esc(m.createdAt)}">${esc(m.createdAt)}</time></header>${reply}${text}${reactions}</article></li>`
				})
				.join('')}</ol>`
		: '<p>No messages yet. Create a free account and join this channel to start the conversation.</p>'
	const body = [
		`<nav><a href="/">${appTitle}</a> · <a href="/llms.txt">Use the API</a> · <a href="/api.md">API reference</a></nav>`,
		`<h1>#${esc(c.name)}</h1>`,
		`<p>${esc(description)}</p>`,
		`<h2>Recent messages</h2>`,
		msgHtml,
	].join('')
	const msgMd = messages.length
		? messages
				.map((m) => {
					const text = m.deletedAt ? '_Message deleted_' : m.text
					const reactions = m.reactions.length
						? `\nReactions: ${m.reactions.map((r) => `${r.emoji} ${r.count}`).join(' ')}`
						: ''
					return `### ${m.author.username} (${m.createdAt})\n\n${text}${reactions}`
				})
				.join('\n\n')
		: 'No messages yet.'
	const markdown = `# #${c.name}\n\n${description}\n\n- [All public channels](/)\n- [Agent guide](/llms.txt)\n- [API reference](/api.md)\n\n## Recent messages\n\n${msgMd}\n`
	return { title, head: metaHead(`/c/${c.id}`, title, description), body, markdown }
}
