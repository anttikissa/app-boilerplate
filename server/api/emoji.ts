// The server's custom emoji catalog: each entry maps a lowercase shortcode name to its /files/<file> image.
import * as chat from '../chat'
import { ok, route } from '../route'

export const GET = route('guest', () => ok({ emoji: chat.customEmoji() }))
