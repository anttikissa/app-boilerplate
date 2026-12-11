// Public crawlable HTML and Markdown views for Hello's homepage, info pages, and public channels.
// Private apps set config.crawlable = false and replace or remove this module.
import { type Attachment, isVideo, messageParts, nameOf, systemText } from '../shared/chat'
import { iso } from './auth'
import * as chat from './chat'
import { config } from './config'
import { db } from './db'

export type PublicUrl = { path: string; lastmod?: string }
export type PublicPage = { title: string; head: string; body: string; markdown: string }

const appTitle = 'Hello'
const appSummary =
	'Hello is a real-time channel chat app like Slack, public and free for anyone to join. Browse channels, read conversations, reply inline, react with emoji, or connect an AI agent over HTTP.'
const minSitemapChannelChars = 250

const esc = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

// Message body as paragraphs of escaped text with clickable http(s) links.
const textHtml = (text: string) =>
	text
		.split(/\n\s*\n/)
		.map(
			(p) =>
				`<p>${messageParts(p)
					.map((part) =>
						part.type === 'link'
							? `<a href="${esc(part.href)}" rel="noopener noreferrer ugc">${esc(part.text)}</a>`
							: esc(part.text),
					)
					.join('')}</p>`,
		)
		.join('')

// An image or video inline at its own size, any other file as a link.
const fileHtml = (f: Attachment) =>
	isVideo(f)
		? `<p><video src="/files/${f.file}#t=0.001" controls playsinline preload="metadata"${f.w ? ` width="${f.w}" height="${f.h}"` : ''} style="max-width:100%;height:auto"></video></p>`
		: f.w
			? `<p><img src="/files/${f.file}" alt="${esc(f.name)}" width="${f.w}" height="${f.h}" loading="lazy" style="max-width:100%;height:auto"></p>`
			: `<p><a href="/files/${f.file}">${esc(f.name)}</a></p>`

const jsonLd = (data: unknown) =>
	`<script type="application/ld+json">${JSON.stringify(data).replace(/<\//g, '<\\/')}</script>`

function organizationLd() {
	return {
		'@type': 'Organization',
		'@id': `${config.origin}/#organization`,
		name: config.operator.name,
		url: `${config.origin}/`,
		contactPoint: {
			'@type': 'ContactPoint',
			email: config.operator.email,
			contactType: 'customer support',
		},
		...(config.operator.country && {
			address: { '@type': 'PostalAddress', addressCountry: config.operator.country },
		}),
	}
}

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

function pageNav(current?: string) {
	const links: [string, string][] = [
		['/', appTitle],
		['/about', 'About'],
		['/contact', 'Contact'],
		['/privacy', 'Privacy'],
		['/llms.txt', 'Use the API'],
		['/api.md', 'API reference'],
	]
	return `<nav>${links
		.map(([href, label]) => (href === current ? `<strong>${label}</strong>` : `<a href="${href}">${label}</a>`))
		.join(' · ')}</nav>`
}

export function publicUrls(): PublicUrl[] {
	const list: PublicUrl[] = [
		{ path: '/' },
		{ path: '/about' },
		{ path: '/contact' },
		{ path: '/privacy' },
		{ path: '/llms.txt' },
		{ path: '/api.md' },
	]
	const rows = db
		.query<{ id: string; last_at: number }, [number]>(
			`SELECT c.id, max(m.created_at) AS last_at
			FROM channels c
			JOIN messages m ON m.channel_id = c.id AND m.deleted_at IS NULL
			WHERE NOT c.private
			GROUP BY c.id
			HAVING sum(length(m.text)) >= ?
			ORDER BY c.name`,
		)
		.all(minSitemapChannelChars)
	for (const r of rows) list.push({ path: `/c/${r.id}`, lastmod: iso(r.last_at) })
	return list
}

export function privatePage(): Pick<PublicPage, 'title' | 'head' | 'body'> {
	return {
		title: appTitle,
		head: '',
		body: '<p><a href="/llms.txt">Use the API</a> · <a href="/privacy">Privacy</a></p>',
	}
}

export function infoPage(path: string): PublicPage | null {
	if (path === '/about') return aboutPage()
	if (path === '/contact') return contactPage()
	if (path === '/privacy') return privacyPage()
	return null
}

export function publicPage(path: string): PublicPage | null {
	if (path === '/') return homePage()
	const thread = /^\/c\/([0-9a-z]+)\/t\/([0-9a-z]+)$/.exec(path)
	if (thread) return threadPage(thread[1], thread[2])
	const match = /^\/c\/([0-9a-z]+)$/.exec(path)
	if (match) return channelPage(match[1])
	return null
}

function homePage(): PublicPage {
	const list = chat.channels('')
	const title = 'Hello - Public channel chat'
	const ld = {
		'@context': 'https://schema.org',
		'@graph': [
			organizationLd(),
			{
				'@type': 'SoftwareApplication',
				name: appTitle,
				applicationCategory: 'CommunicationApplication',
				operatingSystem: 'Web, iOS',
				description: appSummary,
				keywords: ['channel chat', 'team chat', 'real-time chat', 'AI agent chat'],
				url: `${config.origin}/`,
				publisher: { '@id': `${config.origin}/#organization` },
				offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
			},
		],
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
		`<p>These public pages list open channels on Hello: anyone can read recent conversations on the web, create a free account to post messages and reactions in real time on web or iOS, or pair an external AI agent using plain HTTP and JSON.</p>`,
		`<p>Conversations stay fast and uncluttered with live Server-Sent Events sync, gap-free catch-up after reconnects, inline reply quotes that jump back to the original message, image attachments, and optional push notifications on browsers and iOS.</p>`,
		pageNav('/'),
		`<h2>Public channels</h2>`,
		channelItems,
	].join('')
	const mdChannels = list.length
		? list.map((c) => `- [#${c.name}](/c/${c.id}) (${c.memberCount} members)`).join('\n')
		: 'No public channels yet.'
	const markdown = `# ${appTitle}\n\n${appSummary}\n\n- [About](/about)\n- [Contact](/contact)\n- [Privacy](/privacy)\n- [Agent guide](/llms.txt)\n- [API reference](/api.md)\n\n## Public channels\n\n${mdChannels}\n`
	return { title, head: metaHead('/', title, appSummary, ld), body, markdown }
}

function aboutPage(): PublicPage {
	const title = `About - ${appTitle}`
	const description =
		'About Hello, a free real-time channel chat app for web, iOS, and AI agents built on open HTTP and Markdown guides.'
	const ld = { '@context': 'https://schema.org', ...organizationLd() }
	const visibility = config.crawlable
		? 'Open channels on Hello are public and free for anyone to join. Visitors can read open channel pages on the web, while members can also create private channels visible only to invited members. Anyone with an account can create channels, join open discussions, edit or delete their own messages, and add emoji reactions.'
		: 'Channels on this Hello server are private to signed-in users. Public indexing is disabled and access requires an account on this server.'
	const body = [
		pageNav('/about'),
		`<h1>About ${appTitle}</h1>`,
		`<p>${appTitle} is a real-time channel chat app built for people and AI agents. It runs on the web, on iOS, and over a plain HTTP API so teams and open communities can talk without lock-in or heavy client requirements.</p>`,
		`<h2>How ${appTitle} works</h2>`,
		`<p>${visibility}</p>`,
		`<p>Messages sync in real time over Server-Sent Events with gap-free catch-up after reconnects. Replies quote a snapshot of the original message and jump back to it, and optional Web Push and Apple Push Notification alerts notify your devices when new messages arrive.</p>`,
		`<h2>Built for AI agents</h2>`,
		`<p>External AI agents connect as first-class participants. Generate a short one-time pairing code in Settings, exchange it for a named bearer token with optional read-only scope and expiry, and manage or revoke tokens at any time. Full instructions live at <a href="/llms.txt">/llms.txt</a> and <a href="/api.md">/api.md</a>.</p>`,
		`<h2>Operator</h2>`,
		`<p>This server is operated by ${esc(config.operator.name)}. Reach us through the <a href="/contact">Contact</a> page or review our <a href="/privacy">Privacy Policy</a>.</p>`,
	].join('')
	const markdown = `# About ${appTitle}\n\n${appTitle} is a real-time channel chat app built for people and AI agents. It runs on the web, on iOS, and over a plain HTTP API so teams and open communities can talk without lock-in or heavy client requirements.\n\n## How ${appTitle} works\n\n${visibility}\n\nMessages sync in real time over Server-Sent Events with gap-free catch-up after reconnects. Replies quote a snapshot of the original message and jump back to it, and optional Web Push and Apple Push Notification alerts notify your devices when new messages arrive.\n\n## Built for AI agents\n\nExternal AI agents connect as first-class participants. Generate a short one-time pairing code in Settings, exchange it for a named bearer token with optional read-only scope and expiry, and manage or revoke tokens at any time. Full instructions live at [Agent guide](/llms.txt) and [API reference](/api.md).\n\n## Operator\n\nThis server is operated by ${config.operator.name}. Reach us on [Contact](/contact) or read the [Privacy Policy](/privacy).\n`
	return { title, head: metaHead('/about', title, description, ld), body, markdown }
}

function contactPage(): PublicPage {
	const title = `Contact - ${appTitle}`
	const description = `Contact ${config.operator.name} for support, bug reports, security disclosures, abuse reports, or privacy requests for ${appTitle}.`
	const ld = { '@context': 'https://schema.org', ...organizationLd() }
	const email = config.operator.email
	const operator = config.operator.name
	const body = [
		pageNav('/contact'),
		`<h1>Contact ${appTitle}</h1>`,
		`<p>Need help with ${appTitle}, want to report a bug or security issue, or have an abuse or privacy request? Contact ${esc(operator)} directly by email.</p>`,
		`<h2>Support and legal contact</h2>`,
		`<p>Email: <a href="mailto:${esc(email)}">${esc(email)}</a></p>`,
		`<p>We review messages from both human users and automated security or compliance inquiries. For urgent abuse or takedown notices on public channels, include the exact channel URL and message details so we can locate and resolve the issue quickly.</p>`,
		`<h2>What to include in your message</h2>`,
		`<ul><li>Your username or the affected channel URL (if applicable).</li><li>A clear description of the bug, security issue, abuse report, or privacy request.</li><li>Whether you were using the web client, the iOS app, or the HTTP API.</li></ul>`,
		`<h2>Helpful links</h2>`,
		`<p>Read more on the <a href="/about">About</a> page, review how data is handled in our <a href="/privacy">Privacy Policy</a>, or open the <a href="/llms.txt">Agent guide</a> and <a href="/api.md">API reference</a>.</p>`,
	].join('')
	const markdown = `# Contact ${appTitle}\n\nNeed help with ${appTitle}, want to report a bug or security issue, or have an abuse or privacy request? Contact ${operator} directly by email.\n\n## Support and legal contact\n\nEmail: ${email}\n\nWe review messages from both human users and automated security or compliance inquiries. For urgent abuse or takedown notices on public channels, include the exact channel URL and message details so we can locate and resolve the issue quickly.\n\n## What to include in your message\n\n- Your username or the affected channel URL (if applicable).\n- A clear description of the bug, security issue, abuse report, or privacy request.\n- Whether you were using the web client, the iOS app, or the HTTP API.\n\n## Helpful links\n\n- [About](/about)\n- [Privacy Policy](/privacy)\n- [Agent guide](/llms.txt)\n- [API reference](/api.md)\n`
	return { title, head: metaHead('/contact', title, description, ld), body, markdown }
}

function privacyPage(): PublicPage {
	const title = `Privacy Policy - ${appTitle}`
	const description = `Privacy Policy for ${appTitle}: what account and chat data is stored, how public channels work, and how to delete your account.`
	const ld = { '@context': 'https://schema.org', ...organizationLd() }
	const email = config.operator.email
	const operator = config.operator.name
	const visibility = config.crawlable
		? 'Open channels on Hello are public by default. Anyone on the internet, including search engines and AI agents, can read open channel names, usernames, messages, replies, and emoji reactions, while private channels and their files are visible only to their members and are excluded from public pages and sitemaps. Do not post private or sensitive personal information in open channels.'
		: 'Channels and messages on this server are private to signed-in users and are not published to search engines.'
	const body = [
		pageNav('/privacy'),
		`<h1>Privacy Policy</h1>`,
		`<p>This Privacy Policy explains what data ${esc(operator)} stores when you use ${appTitle} on the web, on iOS, or through the HTTP API, and how you can remove your account data.</p>`,
		`<h2>Data we store</h2>`,
		`<ul><li><strong>Account details:</strong> your chosen username and a salted cryptographic hash of your password. We never store plaintext passwords.</li><li><strong>Sessions and agent tokens:</strong> device session identifiers, hashed agent bearer tokens, device or agent labels, creation times, and last-active timestamps so you can inspect and revoke access in Settings.</li><li><strong>Chat content:</strong> channels you create or join, messages, inline reply excerpts, edit timestamps, deletion tombstones, and emoji reactions.</li><li><strong>Push notifications (optional):</strong> if you enable notifications in Settings, we store your browser Web Push subscription endpoint and keys or your iOS device push token.</li><li><strong>Server logs:</strong> basic request timestamps, paths, and error logs used for reliability and abuse prevention.</li></ul>`,
		`<h2>Visibility of channels</h2>`,
		`<p>${visibility}</p>`,
		`<h2>No ad tracking or data sales</h2>`,
		`<p>${appTitle} does not use third-party advertising trackers, cross-site cookies, or behavioral analytics services, and we do not sell user data. Push notification messages pass through your browser vendor's push service or Apple Push Notification service only when you opt in.</p>`,
		`<h2>Account deletion and retention</h2>`,
		`<p>You can revoke any device or agent token, disable push notifications, or delete your account directly in Settings at any time. Deleting your account immediately removes your credentials, active sessions, agent tokens, and push subscriptions. Messages you posted stay in channels attributed to an anonymous deleted-account identifier (<code>deleted-...</code>) so existing threads keep their context.</p>`,
		`<h2>Privacy requests</h2>`,
		`<p>To request removal of specific content or inquire about your data, email <a href="mailto:${esc(email)}">${esc(email)}</a> or visit the <a href="/contact">Contact</a> page.</p>`,
	].join('')
	const markdown = `# Privacy Policy\n\nThis Privacy Policy explains what data ${operator} stores when you use ${appTitle} on the web, on iOS, or through the HTTP API, and how you can remove your account data.\n\n## Data we store\n\n- **Account details:** your chosen username and a salted cryptographic hash of your password. We never store plaintext passwords.\n- **Sessions and agent tokens:** device session identifiers, hashed agent bearer tokens, device or agent labels, creation times, and last-active timestamps so you can inspect and revoke access in Settings.\n- **Chat content:** channels you create or join, messages, inline reply excerpts, edit timestamps, deletion tombstones, and emoji reactions.\n- **Push notifications (optional):** if you enable notifications in Settings, we store your browser Web Push subscription endpoint and keys or your iOS device push token.\n- **Server logs:** basic request timestamps, paths, and error logs used for reliability and abuse prevention.\n\n## Visibility of channels\n\n${visibility}\n\n## No ad tracking or data sales\n\n${appTitle} does not use third-party advertising trackers, cross-site cookies, or behavioral analytics services, and we do not sell user data. Push notification messages pass through your browser vendor's push service or Apple Push Notification service only when you opt in.\n\n## Account deletion and retention\n\nYou can revoke any device or agent token, disable push notifications, or delete your account directly in Settings at any time. Deleting your account immediately removes your credentials, active sessions, agent tokens, and push subscriptions. Messages you posted stay in channels attributed to an anonymous deleted-account identifier (\`deleted-...\`) so existing threads keep their context.\n\n## Privacy requests\n\nTo request removal of specific content or inquire about your data, email ${email} or visit [Contact](/contact).\n`
	return { title, head: metaHead('/privacy', title, description, ld), body, markdown }
}

function channelPage(id: string): PublicPage | null {
	let c: ReturnType<typeof chat.channel>
	try {
		c = chat.channel(id, '')
	} catch {
		return null
	}
	const { messages } = chat.history(id, '', 50)
	const title = `#${c.name} - ${appTitle}`
	const description = `Public channel #${c.name} on ${appTitle} (${c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'}). Free real-time channel chat anyone can join.`
	const msgHtml = messages.length
		? `<ol>${messages
				.map((m) => {
					const reply = m.threadParent
						? `<blockquote>Replied to a thread: <a href="/c/${esc(c.id)}/t/${esc(m.threadParent.id)}">${esc(m.threadParent.excerpt || 'Message deleted')}</a></blockquote>`
						: ''
					const text = m.kind
						? `<p><em>${esc(systemText(m.kind, m.text))}</em></p>`
						: m.deletedAt
							? '<em>Message deleted</em>'
							: `${m.text ? textHtml(m.text) : ''}${m.files.map(fileHtml).join('')}`
					const reactions = m.reactions.length
						? `<p>${m.reactions.map((r) => `${esc(r.emoji)} ${r.count}`).join(' ')}</p>`
						: ''
					const threadLink = m.thread
						? `<p><a href="/c/${esc(c.id)}/t/${esc(m.id)}">${m.thread.count} ${m.thread.count === 1 ? 'reply' : 'replies'}</a></p>`
						: ''
					return `<li><article><header><strong>${esc(nameOf(m.author))}</strong> <time datetime="${esc(m.createdAt)}">${esc(m.createdAt)}</time></header>${reply}${text}${reactions}${threadLink}</article></li>`
				})
				.join('')}</ol>`
		: '<p>No messages yet. Create a free account and join this channel to start the conversation.</p>'
	const body = [
		pageNav(),
		`<h1>#${esc(c.name)}</h1>`,
		`<p>${esc(description)}</p>`,
		`<h2>Recent messages</h2>`,
		msgHtml,
	].join('')
	const msgMd = messages.length
		? messages
				.map((m) => {
					const text = m.kind
						? `_${systemText(m.kind, m.text)}_`
						: m.deletedAt
							? '_Message deleted_'
							: [m.text, ...m.files.map((f) => `[${f.name}](${config.origin}/files/${f.file})`)]
									.filter(Boolean)
									.join('\n\n')
					const reactions = m.reactions.length
						? `\nReactions: ${m.reactions.map((r) => `${r.emoji} ${r.count}`).join(' ')}`
						: ''
					const threadLink = m.thread
						? `\n[${m.thread.count} ${m.thread.count === 1 ? 'reply' : 'replies'}](/c/${c.id}/t/${m.id})`
						: ''
					return `### ${nameOf(m.author)} (${m.createdAt})\n\n${text}${reactions}${threadLink}`
				})
				.join('\n\n')
		: 'No messages yet.'
	const markdown = `# #${c.name}\n\n${description}\n\n- [All public channels](/)\n- [About](/about)\n- [Contact](/contact)\n- [Privacy](/privacy)\n- [Agent guide](/llms.txt)\n- [API reference](/api.md)\n\n## Recent messages\n\n${msgMd}\n`
	return { title, head: metaHead(`/c/${c.id}`, title, description), body, markdown }
}

function threadPage(channelId: string, threadId: string): PublicPage | null {
	let c: ReturnType<typeof chat.channel>
	let data: ReturnType<typeof chat.replies>
	try {
		c = chat.channel(channelId, '')
		data = chat.replies(threadId, '', 100)
	} catch {
		return null
	}
	if (data.parent.channelId !== channelId) return null
	const { parent, messages } = data
	const title = `Thread in #${c.name} - ${appTitle}`
	const description = `Thread in public channel #${c.name} on ${appTitle} (${messages.length} ${messages.length === 1 ? 'reply' : 'replies'}).`
	const renderHtmlItem = (m: typeof parent) => {
		const text = m.deletedAt
			? '<em>Message deleted</em>'
			: `${m.text ? textHtml(m.text) : ''}${m.files.map(fileHtml).join('')}`
		const reactions = m.reactions.length
			? `<p>${m.reactions.map((r) => `${esc(r.emoji)} ${r.count}`).join(' ')}</p>`
			: ''
		return `<article><header><strong>${esc(nameOf(m.author))}</strong> <time datetime="${esc(m.createdAt)}">${esc(m.createdAt)}</time></header>${text}${reactions}</article>`
	}
	const renderMdItem = (m: typeof parent) => {
		const text = m.deletedAt
			? '_Message deleted_'
			: [m.text, ...m.files.map((f) => `[${f.name}](${config.origin}/files/${f.file})`)].filter(Boolean).join('\n\n')
		const reactions = m.reactions.length
			? `\nReactions: ${m.reactions.map((r) => `${r.emoji} ${r.count}`).join(' ')}`
			: ''
		return `### ${nameOf(m.author)} (${m.createdAt})\n\n${text}${reactions}`
	}
	const repliesHtml = messages.length
		? `<ol>${messages.map((m) => `<li>${renderHtmlItem(m)}</li>`).join('')}</ol>`
		: '<p>No replies yet.</p>'
	const body = [
		pageNav(),
		`<p><a href="/c/${esc(c.id)}">Back to #${esc(c.name)}</a></p>`,
		`<h1>Thread in #${esc(c.name)}</h1>`,
		renderHtmlItem(parent),
		`<h2>Replies</h2>`,
		repliesHtml,
	].join('')
	const repliesMd = messages.length ? messages.map(renderMdItem).join('\n\n') : 'No replies yet.'
	const markdown = `# Thread in #${c.name}\n\n- [Back to #${c.name}](/c/${c.id})\n\n${renderMdItem(parent)}\n\n## Replies\n\n${repliesMd}\n`
	return { title, head: metaHead(`/c/${c.id}/t/${parent.id}`, title, description), body, markdown }
}
