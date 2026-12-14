// The magnifier button in pane headers; it opens the quick-search box.
import { copy } from '../copy'
import { openSearch } from '../lib/search'
import SearchIcon from './SearchIcon'

export default function SearchButton() {
	return (
		<button
			type="button"
			class="quiet search-button"
			aria-label={copy.searchPlaceholder}
			title={copy.searchPlaceholder}
			onClick={openSearch}
		>
			<SearchIcon />
		</button>
	)
}
