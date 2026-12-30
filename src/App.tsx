// Start the live store before showing the workspace or its sign-in screen.
import './global.css'
import { createEffect } from 'solid-js'
import Workspace from './routes/Workspace'
import Auth from './routes/Auth'
import { copy } from './copy'
import { markAppBooted } from './lib/boot'
import { installIosUndoReset } from './lib/dom'
import { start } from './state'

installIosUndoReset()

const BUILD_DEV = import.meta.env.DEV

if (BUILD_DEV) {
	document.querySelector('meta[name=theme-color]')!.setAttribute('content', '#f3821d')
	document.documentElement.classList.add('dev')
	document.title = `${copy.dev} - ${document.title}`
}
navigator.serviceWorker?.register('/sw.js')
// iOS Safari applies :active press styles on touch only when the page has a touchstart listener.
document.addEventListener('touchstart', () => {}, { passive: true })
const gallery = BUILD_DEV && location.pathname === '/components' ? (await import('./routes/Components')).default : null
const mode = gallery ? null : await start()
document.getElementById('loading')?.remove()
export default function App() {
	createEffect(() => {}, markAppBooted)
	if (gallery) return gallery()
	return <>{mode === 'auth' ? <Auth /> : <Workspace />}</>
}
