// Applies the account's chat typography to the whole page as CSS custom properties.
import { defaults } from '../../shared/preferences'

export const family = (face: string) => (face === 'System' ? 'system-ui' : '"' + face + '", system-ui')

export function applyChatStyle(value: typeof defaults) {
	const style = { ...defaults, ...value }
	const { face, size, leading, name, paragraph, light, dark } = style
	const root = document.documentElement.style
	root.setProperty('--chat-face', family(face))
	root.setProperty('--chat-size', size + 'px')
	root.setProperty('--chat-leading', leading + 'px')
	root.setProperty('--chat-name-gap', (name - 1) * leading + 'px')
	root.setProperty('--chat-paragraph', paragraph * leading + 'px')
	root.setProperty('--chat-detail', Math.ceil(leading / 4) + 'px')
	root.setProperty('--chat-message-gap', style.messageGap + 'px')
	root.setProperty('--chat-light', String(light))
	root.setProperty('--chat-dark', String(dark))
}
