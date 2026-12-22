// The page shell: install metadata, inline boot guard, the agent guide link and the slots server/static.ts fills on public pages.
import type { ParentProps } from 'solid-js'
import { bootGuardScript } from './lib/boot'

declare const BUILD_VERSION: string

const bootGuard = bootGuardScript({
	version: typeof BUILD_VERSION === 'string' ? BUILD_VERSION : 'dev',
	title: 'App failed to load',
	text: 'The app could not finish starting.',
	reloadLabel: 'Reload',
	timeoutMs: 10_000,
})

export default function Document(props: ParentProps) {
	return (
		<html lang="en">
			<head>
				<meta charset="utf-8" />
				<meta
					name="viewport"
					content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content"
				/>
				<title>Hello</title>
				<link rel="service-doc" href="/llms.txt" />
				<link rel="manifest" href="/manifest.webmanifest" />
				<link rel="icon" href="/icon-32.png" />
				<link rel="apple-touch-icon" href="/icon-180.png" />
				<meta name="theme-color" content={import.meta.env.DEV ? '#f3821d' : '#ffffff'} />
				<script innerHTML={bootGuard} />
			</head>
			<body>
				<div class="status-strip" aria-hidden="true" />
				<main id="loading" innerHTML="<!--body-->" />
				{props.children}
			</body>
		</html>
	)
}
