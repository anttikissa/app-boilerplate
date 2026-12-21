// The page shell: install metadata, the agent guide link and the slots server/static.ts fills on public pages.
import type { ParentProps } from 'solid-js'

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
			</head>
			<body>
				<div class="status-strip" aria-hidden="true" />
				<main id="loading" innerHTML="<!--body-->" />
				{props.children}
			</body>
		</html>
	)
}
