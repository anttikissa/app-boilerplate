// Entry point of the web client: registers the service worker, then shows the app or the login screen.
import { copy } from './copy'
import { append, scope } from './dom'
import { start } from './state'
import { appView, authView } from './views'

const BUILD_DEV = import.meta.env.DEV

if (BUILD_DEV) {
	document.querySelector('meta[name=theme-color]')!.setAttribute('content', '#f3821d')
	document.documentElement.classList.add('dev')
	document.title = `${copy.dev} - ${document.title}`
}
navigator.serviceWorker?.register('/sw.js')
// iOS Safari applies :active press styles on touch only when the page has a touchstart listener.
document.addEventListener('touchstart', () => {}, { passive: true })
if (BUILD_DEV && location.pathname === '/components') {
	const { galleryView } = await import('./components')
	document.getElementById('loading')?.remove()
	document.body.append(galleryView())
	await new Promise(() => {})
}
const mode = await start()
document.getElementById('loading')?.remove()
if (matchMedia('(display-mode: standalone)').matches)
	append(document.body, [Object.assign(document.createElement('div'), { className: 'status-strip' })])
scope(() => append(document.body, [mode === 'auth' ? authView() : appView()]))
