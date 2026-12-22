// The mobile viewport, inline boot guard, and public agent guide are available before JavaScript loads.
import type { ParentProps } from 'solid-js'
import { bootGuardScript } from './lib/boot'

declare const BUILD_VERSION: string

const bootGuard = bootGuardScript({
	version: typeof BUILD_VERSION === 'string' ? BUILD_VERSION : 'dev',
	title: 'App failed to load',
	text: 'The app could not finish starting.',
	reloadLabel: 'Reload',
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
				<title>{import.meta.env.DEV ? 'Dev - Shared Note' : 'Shared Note'}</title>
				<link rel="service-doc" href="/llms.txt" />
				<link rel="manifest" href="/manifest.webmanifest" />
				{import.meta.env.DEV && <meta name="theme-color" content="#f3821d" />}
				<link rel="icon" href={import.meta.env.DEV ? '/icon-dev-32.png' : '/icon-32.png'} />
				<link rel="apple-touch-icon" href="/icon-180.png" />
				<script innerHTML={bootGuard} />
			</head>
			<body>
				<div class="status-strip" aria-hidden="true" />
				{props.children}
			</body>
		</html>
	)
}
