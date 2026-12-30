import type { SocialKind } from '../social-kinds';
// English messages: the reference dictionary (fr.ts must have the same shape).
const s = (n: number, one: string, other: string) => (n === 1 ? one : other);

export default {
	type: { movie: 'Movie', tv: 'TV show', anime: 'Anime', manga: 'Manga', book: 'Book' },
	typePlural: { movie: 'Movies', tv: 'TV shows', anime: 'Anime', manga: 'Manga', book: 'Books' },
	status: {
		planned: 'Planned',
		in_progress: 'In progress',
		completed: 'Completed',
		paused: 'Paused',
		dropped: 'Dropped'
	},
	/** Status names for one media type ("Plan to read" for manga and books); `status` when the type is unknown or mixed. */
	statusPlanned: {
		movie: 'Plan to watch',
		tv: 'Plan to watch',
		anime: 'Plan to watch',
		manga: 'Plan to read',
		book: 'Plan to read'
	} as Record<string, string>,
	releaseStatus: {
		announced: 'Announced',
		releasing: 'Releasing',
		finished: 'Finished',
		cancelled: 'Cancelled',
		hiatus: 'On hiatus',
		betweenSeasons: 'Between seasons'
	} as Record<string, string>,
	/** Plural progress unit, null when the type has none (movies). */
	unit: {
		movie: null,
		tv: 'episodes',
		anime: 'episodes',
		manga: 'chapters',
		book: 'pages'
	} as Record<'movie' | 'tv' | 'anime' | 'manga' | 'book', string | null>,
	secondaryUnit: {
		movie: null,
		tv: 'seasons',
		anime: null,
		manga: 'volumes',
		book: null
	} as Record<'movie' | 'tv' | 'anime' | 'manga' | 'book', string | null>,
	rewatch: {
		movie: { verb: 'Rewatch', done: 'Rewatched' },
		tv: { verb: 'Rewatch', done: 'Rewatched' },
		anime: { verb: 'Rewatch', done: 'Rewatched' },
		manga: { verb: 'Reread', done: 'Reread' },
		book: { verb: 'Reread', done: 'Reread' }
	},
	/** Feed verb for the events of one change. */
	activityVerb(kinds: string[], read: boolean): string {
		if (kinds.includes('completed')) return read ? 'read' : 'watched';
		if (kinds.includes('started')) return read ? 'started reading' : 'started';
		return 'rated';
	},
	auth: {
		INVALID_USERNAME: 'Usernames are 3 to 30 characters: letters, digits or underscore (_).',
		USERNAME_TAKEN: 'This username is taken.',
		USER_ALREADY_EXISTS: 'An account already exists with this e-mail address.',
		ACCOUNT_NOT_LINKED:
			'A Vulu account already exists with this e-mail address. Sign in with your password (or “Forgot password?”).',
		USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'An account already exists with this e-mail address.',
		INVALID_EMAIL: 'Invalid e-mail address.',
		INVALID_EMAIL_OR_PASSWORD: 'Wrong e-mail or password.',
		PASSWORD_TOO_SHORT: 'Passwords are at least 8 characters.',
		PASSWORD_TOO_LONG: 'This password is too long.',
		INVALID_TOKEN: 'This link has expired: ask for a new one.',
		TOO_MANY_REQUESTS: 'Too many attempts, try again in a moment.',
		INVALID_PASSWORD: 'Wrong password.',
		PASSWORD_ALREADY_SET: 'This account already has a password.',
		FAILED_TO_UNLINK_LAST_ACCOUNT: 'It is your only way to sign in: set a password first.',
		SOCIAL_ACCOUNT_ALREADY_LINKED: 'This account is already linked to another Vulu account.',
		ACCOUNT_ALREADY_LINKED_TO_DIFFERENT_USER:
			'This account is already linked to another Vulu account.',
		unknown: 'Something went wrong, try again.'
	} as Record<string, string>,
	time: {
		now: 'just now',
		minutes: (n: number) => `${n} min ago`,
		hours: (n: number) => `${n} h ago`,
		yesterday: 'yesterday',
		days: (n: number) => `${n} d ago`
	},
	episode: {
		absolute: (n: number) => `Ep. ${n}`,
		/** A movie in the calendar */
		movie: 'Release',
		special: (n: number) => `Special ${n}`,
		season: (season: number, n: number) => `S${season}E${n}`,
		/** The end of a range in one season: "S1E3 – E6" */
		short: (n: number) => `E${n}`
	},
	common: {
		undo: 'Undo',
		undoFailed: 'This could not be undone. Try again.',
		cancel: 'Cancel',
		save: 'Save',
		saved: 'Saved',
		delete: 'Delete',
		close: 'Close',
		share: 'Share',
		linkCopied: 'Link copied',
		storyImage: 'Story image',
		or: 'or',
		works: (n: number) => `${n} ${s(n, 'work', 'works')}`,
		ratings: (n: number) => `${n} ${s(n, 'rating', 'ratings')}`,
		private: 'private',
		search: 'Search',
		language: 'Language'
	},
	// When a work was watched or read (#102); `read`: manga and books
	scan: {
		open: 'Scan a book',
		title: 'Scan the bar code',
		help: 'Hold the bar code on the back of the book in the frame.',
		searching: (isbn: string) => `${isbn} found, looking for the book…`,
		notABook: 'This bar code is not a book’s (it starts with 978 or 979).',
		notFound: 'No catalogue knows this book. Try its title.',
		failed: 'The search did not work, try again.',
		noCamera: 'No camera available, or access refused. Type the number under the bar code.',
		type: 'ISBN',
		find: 'Find'
	},
	books: {
		// The book's page: where the reader is, set in place
		page: (n: number) => `Page ${n}`,
		less: 'One less',
		more: 'One more',
		edit: 'Type the page',
		editChapter: 'Type the chapter',
		confirmEdit: 'Confirm',
		outOf: (n: number, percent: number) => `of ${n} · ${percent}%`,
		reached: (unit: 'pages' | 'chapters'): string =>
			unit === 'pages' ? 'page reached' : 'chapter reached',
		ruler: 'Page reached',
		chapterOf: (n: number, count: number | null) => `Chapter ${n}${count ? ` of ${count}` : ''}`,
		over: 'Book finished',
		sinceStart: 'since the beginning',
		since: (page: number) => `since p. ${page}`,
		startsHere: 'starts here',
		chapterDone: 'Chapter done',
		chapterEnd: 'End of chapter',
		bookDone: 'Book done',
		changed: (unit: 'pages' | 'chapters', n: number) =>
			`${n < 0 ? '−' : '+'}${Math.abs(n)} ${unit === 'pages' ? 'page' : 'chapter'}${Math.abs(n) === 1 ? '' : 's'}`,
		chapterFinished: (n: number) => `Chapter ${n} done`,
		markRemoved: 'Mark removed',
		renumbered: (n: number) => `You are in chapter ${n}`,
		saved: (what: string) => `${what}, saved`,
		undo: 'Undo',
		whichChapter: 'Which chapter did you finish?',
		myChapters: 'My chapters',
		myChaptersHelp: 'Each one ends where you said so.',
		inChapter: 'I am in chapter',
		chapterRange: (from: number, to: number) => `p. ${from} to ${to}`,
		chapterUntil: (to: number) => `up to p. ${to}`,
		removeMark: (n: number) => `Remove the end of chapter ${n}`,
		readerShows: 'My e-reader shows',
		ok: 'OK',
		finished: 'I finished the book',
		removeEpub: 'Remove my EPUB’s chapters',
		chapterShort: (n: number) => `Ch. ${n}`,
		copy: 'My copy',
		copyEdition: 'Edition',
		copyCover: 'Cover',
		copyChapters: 'Chapters',
		copyTotal: (unit: 'pages' | 'chapters'): string =>
			unit === 'pages' ? 'Number of pages' : 'Number of chapters',
		totalTooLow: (unit: 'pages' | 'chapters', n: number) =>
			`You are already at ${unit === 'pages' ? 'page' : 'chapter'} ${n}: change it first`,
		copyUnit: 'Track by',
		unitName: (unit: 'pages' | 'chapters'): string => (unit === 'pages' ? 'Page' : 'Chapter'),
		coverMine: 'My photo',
		coverEdition: 'The edition’s',
		coverWork: 'The work’s',
		chaptersOnline: (n: number) => `${n}, found online`,
		chaptersEpub: (n: number) => `${n}, from my EPUB`,
		fromEpub: 'From an EPUB',
		anyCopy: 'Choose',
		editPlace: (title: string) => `Type the page reached in ${title}`,
		marker: (unit: 'pages' | 'chapters', n: number) => (unit === 'pages' ? `p. ${n}` : `ch. ${n}`),
		chapter: (n: number) => `Chapter ${n}`,
		chaptersTitle: 'Chapters',
		readUpTo: (n: number, title: string) => `Read up to chapter ${n}, ${title}`,
		addEpub: 'Get the chapters from my EPUB',
		changeEpub: 'Chapters from my EPUB (change)',
		epubUnreadable: 'No table of contents found in this file',
		inSeries: (series: string, n: number) => `${series}, vol. ${n}`,
		setChapters: 'Set the number of chapters',
		suggested: (n: number, from: 'members' | 'edition') =>
			from === 'members' ? `${n}, like most readers` : `${n}, from your edition`,
		byChapter: 'Track by chapter',
		byPage: 'Track by page',
		chaptersField: 'Chapters in this book',
		chaptersHelp: 'Leave it empty if you do not know yet.',
		becomes: (unit: 'pages' | 'chapters', n: number) =>
			`Your progress becomes ${unit === 'chapters' ? 'chapter' : 'page'} ${n}.`,
		restarts: 'Your progress starts over at 0.',
		editionsTitle: 'Which edition are you reading?',
		editionsFilter: (n: number) => (n === 1 ? 'Search the edition' : `Search ${n} editions`),
		yourEdition: 'Your edition',
		noEdition: 'No particular edition',
		unknownLanguage: 'Language unknown',
		editionCount: (n: number) => (n === 1 ? '1 edition' : `${n} editions`),
		chapters: (n: number) => (n === 1 ? '1 chapter' : `${n} chapters`),
		anyEdition: 'Any edition',
		anyEditionHelp: 'The work’s cover and page count',
		pages: (n: number) => `${n} p.`,
		loading: 'Loading the editions…',
		noEditions: 'No catalogue lists an edition of this book.',
		editionsFailed: 'The editions could not be loaded, try again later.',
		progressMoves: (from: number, to: number) =>
			`Your progress moves from page ${from} to page ${to}.`,
		confirm: 'Choose it',
		addPhoto: 'Use my photo',
		changePhoto: 'Change my photo',
		removePhoto: 'Remove it',
		failed: 'That did not work, try again'
	},
	progressSheet: {
		title: (type: string) =>
			({ book: 'Page reached', manga: 'Chapter reached' })[type] ?? 'Episode reached',
		unit: (type: string) => ({ book: 'Page', manga: 'Chapter' })[type] ?? 'Episode',
		mode: 'Type a number or a percentage',
		equals: (type: string, n: number) =>
			`${{ book: 'page', manga: 'chapter' }[type] ?? 'episode'} ${n}`,
		add: (type: string, n: number) =>
			`+${n} ${{ book: 'pages', manga: 'chapters' }[type] ?? 'episodes'}`,
		finished: (read: boolean): string => (read ? 'Finished reading' : 'Finished'),
		confirmFinished: 'Yes, finished',
		openLabel: (title: string) => `Set the progress of ${title}`
	},
	rate: {
		done: (read: boolean): string => (read ? 'Finished reading' : 'Finished watching'),
		cta: 'Rate it',
		episodeSeen: 'Episode seen',
		episodeTitle: (label: string) => `What did you think of ${label}?`,
		dismiss: 'Not now',
		title: (read: boolean): string =>
			read ? 'Finished! How was the read?' : 'Finished! How was it?',
		review: 'A word about it? (optional, a review other members can read)',
		later: 'Later',
		failed: 'The rating could not be saved.',
		editTitle: 'My rating and review',
		reviewEdit: 'My review (optional, other members can read it)'
	},
	/** Several episodes marked at once: catching up, or a day's marathon. */
	seenWhen: {
		title: (n: number | null): string =>
			n ? `When did you watch these ${n} episodes?` : 'When did you watch it?',
		before: 'Before today',
		beforeHint: 'I am catching up: no date, my stats for today stay right',
		now: 'Just now',
		nowHint: 'Counted today in my stats and my history'
	},
	completion: {
		title: (read: boolean): string => (read ? 'When did you read it?' : 'When did you watch it?'),
		today: 'Today',
		yesterday: 'Yesterday',
		atRelease: 'At release',
		day: 'On a day',
		month: 'In a month',
		year: 'In a year',
		unknown: "I don't remember",
		set: 'Set',
		other: 'Or another date',
		noDate: 'No date',
		more: 'Other…',
		assumed: (choice: 'unknown' | 'today', read: boolean): string =>
			`${read ? 'Read' : 'Watched'}${choice === 'today' ? ' today' : ', no date'}`,
		precision: 'Precision',
		precisions: { day: 'Day', month: 'Month', year: 'Year' },
		unknownDate: 'date unknown',
		failed: 'Could not change the date',
		label: (
			precision: 'day' | 'month' | 'year' | 'release' | 'unknown',
			date: string,
			read: boolean
		) => {
			const verb = read ? 'Read' : 'Watched';
			if (precision === 'unknown') return `${verb} (date unknown)`;
			if (precision === 'release') return `${verb} at release (${date})`;
			return precision === 'day' ? `${verb} on ${date}` : `${verb} in ${date}`;
		}
	},
	// Every finished viewing / read of a work (#102)
	views: {
		title: (read: boolean): string => (read ? 'My reads' : 'My viewings'),
		count: (n: number, read: boolean) =>
			`${read ? 'Read' : 'Watched'} ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`}`,
		inProgress: (read: boolean): string => (read ? 'Reading now' : 'Watching now'),
		since: (date: string) => `since ${date}`,
		undated: (n: number) => `+${n} without a date`,
		change: 'Change date',
		remove: 'Remove',
		add: (read: boolean): string => (read ? 'I reread it' : 'I rewatched it'),
		addTitle: (read: boolean): string =>
			read ? 'When did you reread it?' : 'When did you rewatch it?',
		times: (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`),
		before: (n: number, read: boolean) =>
			`${read ? 'Read' : 'Watched'} ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`} before`,
		addedOn: (date: string) => `Added on ${date}`,
		addBefore: (read: boolean): string => (read ? 'I read it before' : 'I watched it before'),
		edition: (count: string, catalogue: number) =>
			`${count} in my edition (catalogue: ${catalogue})`,
		changeStarted: 'Change the start date',
		failed: 'That did not work, try again'
	},
	error: {
		notFoundTitle: 'Not found',
		errorTitle: 'Error',
		oops: 'Oops',
		status: (n: number) => `Error ${n}`,
		notFound: 'This page does not exist or has moved.',
		server: 'Something went wrong on our side. Try again in a moment.',
		home: 'Back to home'
	},
	theme: { label: 'Switch between light and dark theme', title: 'Light or dark theme' },
	social: { continueWith: (provider: string) => `Continue with ${provider}` },
	startHere: {
		text: 'Search for a work to add it, or bring your library over from AniList, MyAnimeList, Trakt, TV Time or Goodreads.',
		search: 'Search for a work',
		import: 'Import my library',
		importFrom: 'Import from Letterboxd, MAL, AniList…',
		trending: 'See what’s trending',
		quickStart: 'Quick start'
	},
	quickStart: {
		pick: 'What do you follow?',
		pickText: 'Pick one or more types: we only show you those. Nothing picked shows everything.',
		go: 'Start',
		title: 'Quick start',
		step: (n: number, of: number) => `${n} of ${of}`,
		/** `kinds`: whether the types picked are watched, read, or both. */
		tap: (kinds: 'seen' | 'read' | 'both') =>
			`Tap what you have ${{ seen: 'seen', read: 'read', both: 'seen or read' }[kinds]}`,
		moreOf: (types: string) => `More ${types.toLowerCase()}`,
		allShown: (types: string) => `No more ${types.toLowerCase()} here.`,
		skipStep: 'Skip',
		rateMine: (n: number) => (n === 1 ? 'Rate this work' : `Rate my ${n} works`),
		rateTitle: 'Rate what you know',
		yourRating: (read: boolean) => `${read ? 'Read' : 'Seen'}. Your rating?`,
		noRating: 'No rating',
		skipRatings: 'Skip ratings',
		next: 'Next',
		undo: 'Undo',
		back: 'Back',
		intro: 'Or swipe: → seen, ← not for me, ↑ want to, ↓ in progress.',
		seen: 'Seen',
		read: 'Read',
		notSeen: 'Not for me',
		want: 'Want to',
		current: 'In progress',
		added: (n: number) => `${n} added`,
		done: 'Finish',
		importInstead: 'Import instead',
		end: 'That’s all for now',
		endText: 'Your library is ready. Come back to it any time from the Library tab.',
		loading: 'Finding more works…',
		failed: (title: string) => `${title} could not be saved.`
	},
	empty: {
		calendarTitle: 'Nothing coming up',
		addAiring: 'Add a show that is airing',
		listsTitle: 'No list yet',
		listsText: 'Gather works by theme, mood or ranking, then share them.',
		createList: 'Create a list',
		activityTitle: 'Your feed is quiet',
		activityText: 'Follow members to see what they start, finish and rate.',
		findMembers: 'Find members',
		suggested: 'Active members',
		statsTitle: 'No statistics yet'
	},
	histogram: {
		range: (from: number, to: number) => `${from} to ${to}`,
		bar: (n: number, range: string) => `${n} ${s(n, 'rating', 'ratings')} from ${range}`
	},
	browse: {
		prev: (title: string) => `Previous work: ${title}`,
		next: (title: string) => `Next work: ${title}`,
		loading: 'Loading the work…'
	},
	stars: {
		group: 'Star rating',
		half: (n: number) => `${n} ${n === 1 ? 'star' : 'stars'} out of 5`
	},
	offline: {
		pending: 'Not synced yet',
		refused: (n: number) =>
			n === 1
				? 'A change made offline could not be saved'
				: `${n} changes made offline could not be saved`
	},
	tonight: {
		side: 'Watch or read',
		watch: 'Watch',
		read: 'Read',
		pages: (n: number) => (n === 1 ? '1 page' : `${n} pages`),
		chapters: (n: number) => (n === 1 ? '1 chapter' : `${n} chapters`),
		other: 'Something else',
		title: 'Tonight',
		time: 'Time available',
		minutes: (n: number): string => (n === 30 ? '30 min' : n === 60 ? '1 h' : '2 h+'),
		episodes: (n: number) => (n === 1 ? '1 episode' : `${n} episodes`),
		movie: 'Movie',
		duration: (min: number) =>
			min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ''}`,
		plusOne: '+1',
		plusOneLabel: (title: string) => `+1 episode for ${title}`,
		start: 'Start',
		startLabel: (title: string) => `Start ${title}`,
		seen: 'Seen',
		seenLabel: (title: string) => `Mark ${title} seen`,
		nothing: 'Nothing in your library fits in that time.',
		failed: 'Could not save, try again'
	},
	celebrate: {
		completed: (title: string) => `Finished: ${title}`,
		streak: (n: number) => `${n}-day streak!`,
		goal: (type: string) => `Yearly goal reached: ${type}`
	},
	palette: {
		title: 'Command palette',
		placeholder: 'Search works, pages, actions…',
		hint: 'Ctrl+K',
		actions: 'Actions',
		works: 'Works',
		pages: 'Pages',
		searchPage: 'Search',
		plusOne: (title: string) => `+1 ${title}`,
		complete: (title: string) => `Mark ${title} completed`,
		searchFor: (q: string) => `Search “${q}”`,
		empty: 'Nothing found',
		failed: 'The action failed, try again'
	},
	searchBox: {
		placeholder: 'Movie, TV show, anime, manga, book…',
		shortcut: 'Shortcut: /',
		suggestions: 'Suggestions',
		everywhere: (q: string, type: string | null) =>
			type ? `Search “${q}” in ${type}` : `Search “${q}” everywhere`,
		looking: 'Searching…',
		coming: 'Books and anime are on their way…',
		recent: 'Recent searches',
		forget: (q: string) => `Remove “${q}” from recent searches`,
		clear: 'Clear all',
		types: 'Search in'
	},
	entryMenu: {
		lists: 'Add to a list',
		listsLoading: 'Loading your lists…',
		newList: 'New list',
		createList: 'Create',
		label: (title: string) => `Status of ${title}`,
		confirm: 'Mark as completed?',
		back: 'Back',
		complete: 'Complete',
		open: 'Open the page',
		notInterested: 'Not interested any more',
		interested: 'Interested again',
		notForMe: 'Not for me',
		forSuggestions: 'Suggest it again',
		add: 'Add to the library as',
		signIn: 'Sign in to track'
	},
	unitOne: {
		movie: null,
		tv: 'Episode',
		anime: 'Episode',
		manga: 'Chapter',
		book: 'Page'
	} as Record<'movie' | 'tv' | 'anime' | 'manga' | 'book', string | null>,
	quickAdd: {
		title: 'Add a work',
		add: 'Add',
		placeholder: 'Which work do you want to add?',
		type: 'Type of work',
		all: 'All',
		nothing: (q: string) => `Nothing found for “${q}”.`,
		fullSearch: 'Open the full search',
		searching: 'Searching…',
		remote: 'Searching TMDB, AniList and Open Library…',
		hint: 'Type the title of a movie, TV show, anime, manga or book.',
		notFound: 'Not found?',
		results: 'Results',
		count: (n: number) => `${n} ${n === 1 ? 'result' : 'results'}`,
		inLibrary: 'In your library',
		inLibraryShort: 'In your library',
		status: 'Status',
		progress: 'Progress',
		prevUnit: (unit: string) => `Previous ${unit.toLowerCase()}`,
		nextUnit: (unit: string) => `Next ${unit.toLowerCase()}`,
		myRating: 'My rating',
		view: 'View the page',
		adding: 'Adding…',
		addToLibrary: 'Add to my library',
		pick: 'Pick a work on the left to see it here and add it.',
		addFailed: 'Adding failed, try again.',
		failed: 'Failed, try again.'
	},
	people: {
		/** What someone did, as the heading of their works (#159). */
		role: {
			director: 'Director',
			creator: 'Creator',
			author: 'Author',
			story: 'Story',
			art: 'Art',
			writer: 'Writer',
			music: 'Music',
			cast: 'Actor',
			voice: 'Voice actor',
			self: 'Appearances'
		} as Record<string, string>,
		born: (date: string) => `Born ${date}`,
		works: (n: number) => (n === 1 ? '1 work' : `${n} works`),
		empty: 'No works found for this person.',
		openPerson: (name: string) => `See ${name}’s works`,
		/** An episode's guest star (#160) */
		guest: 'Guest'
	},
	nav: {
		home: 'Home',
		library: 'Library',
		lists: 'Lists',
		calendar: 'Calendar',
		activity: 'Activity',
		stats: 'Statistics',
		history: 'History',
		import: 'Import',
		integrations: 'Integrations',
		settings: 'Settings',
		main: 'Main navigation',
		openSearch: 'Open the search',
		account: 'My account',
		profile: 'View my profile',
		signOut: 'Sign out',
		signIn: 'Sign in',
		data: 'Data: TMDB, AniList, Open Library and BnF ·',
		sources: 'Sources and privacy'
	},
	authLayout: { tagline: 'Movies, TV shows, anime, manga and books. One library.' },
	login: {
		title: 'Sign in',
		needAccount: 'Sign in or create a free account to track your movies, shows and reading.',
		email: 'E-mail',
		password: 'Password',
		forgot: 'Forgot password?',
		changed: 'Password changed. Sign in with the new one.',
		noAccount: 'No account yet?',
		signUp: 'Sign up'
	},
	signup: {
		title: 'Sign up',
		username: 'Username',
		usernameHint: 'Letters, digits and _ only, at least 3.',
		usernameFree: 'Available.',
		usernameTaken: 'This username is taken.',
		password: 'Password',
		passwordHint: 'At least 8 characters',
		showPassword: 'Show the password',
		hidePassword: 'Hide the password',
		submit: 'Create my account',
		already: 'Already have an account?'
	},
	forgot: {
		title: 'Forgot password',
		sent: 'If an account exists with this address, an e-mail is on its way with a link to choose a new password. It is valid for one hour.',
		intro: 'Enter your account’s address: we will send you a link to choose a new password.',
		submit: 'Send the link',
		back: 'Back to sign in'
	},
	reset: {
		title: 'New password',
		mismatch: 'The two passwords do not match.',
		invalid: 'This link is no longer valid: it may have expired or been used already.',
		newLink: 'Ask for a new link',
		confirm: 'Confirm',
		submit: 'Change the password',
		sessions: 'Your other sessions will be signed out.'
	},
	errors: {
		eventNotFound: 'Activity not found',
		entryNotFound: 'Entry not found',
		workNotFound: 'Work not found',
		episodeNotFound: 'Episode not found',
		seasonNotFound: 'Season not found',
		profileNotFound: 'Profile not found',
		pageNotFound: 'Page not found',
		listNotFound: 'List not found',
		invalidWork: 'Invalid work',
		invalidStatus: 'Invalid status.',
		invalidProgress: 'Invalid progress.',
		invalidSubscription: 'Invalid subscription.',
		traktLink: 'Invalid Trakt sign-in link.',
		personNotFound: 'Person not found',
		personUnavailable: 'This page could not be loaded. Try again in a moment.'
	},
	home: {
		justDone: (type: string, n: number) =>
			type === 'manga' || type === 'book'
				? n === 1
					? '1 chapter read'
					: `${n} chapters read`
				: n === 1
					? '1 episode seen'
					: `${n} episodes seen`,
		next: 'Next:',
		undoLabel: (title: string) => `Undo the last +1 on ${title}`,
		today: 'Today',
		tomorrow: 'Tomorrow',
		inDays: (n: number) => `In ${n} d`,
		episodeRange: (first: string, last: string) => `${first} to ${last}`,
		pitches: [
			{
				title: 'One progress, five formats',
				text: 'Episodes, chapters, pages: one +1 is enough, the status and dates follow on their own.'
			},
			{
				title: 'What comes out, right on time',
				text: 'The calendar gathers the next episodes of everything you follow.'
			},
			{
				title: 'Bring your history',
				text: 'Import your library in a few clicks, and Jellyfin ticks off episodes for you.'
			}
		],
		/** "Terminé" fills the progress from `first` to `total`: asked first. */
		completeJump(type: 'tv' | 'anime' | 'manga' | 'book', first: number, total: number) {
			const unit = { tv: 'episode', anime: 'episode', manga: 'chapter', book: 'page' }[type];
			const seen = type === 'manga' || type === 'book' ? 'read' : 'watched';
			return first === total
				? `${unit[0].toUpperCase()}${unit.slice(1)} ${total} will be counted as ${seen}.`
				: `${unit[0].toUpperCase()}${unit.slice(1)}s ${first} to ${total} will be counted as ${seen}.`;
		},
		statusFailed: 'The status could not be changed.',
		types: 'Tracked types',
		hero: 'Everything you watch and read,',
		heroAccent: 'in one place.',
		intro:
			'Rate your movies, move one episode or chapter ahead in a single tap, and see what comes out this week for everything you follow.',
		explore: 'Explore without an account',
		importFrom:
			'Import your library from Letterboxd, TV Time, MyAnimeList, AniList, Trakt or Goodreads.',
		recapOut: 'It’s out',
		recapSoon: 'Coming soon',
		recapTitle: (year: number) => `Your ${year} Recap`,
		recapDiscover: 'Discover your year',
		recapIn: (days: number, release: string) => `In ${days} days, on ${release}`,
		resume: 'Continue',
		newEpisodes: (n: number) => `${n} to watch`,
		newEpisodesLabel: (n: number) => `${n} episode${n > 1 ? 's' : ''} out to watch`,
		upToDate: 'Up to date',
		nextSeason: (n: number, date: string | null) =>
			date ? `Season ${n} on ${date}` : `Season ${n} announced`,
		changeStatus: (title: string) => `Change the status of ${title}`,
		progressSeason: (title: string, season: number) => `Progress of ${title}, season ${season}`,
		progress: (title: string) => `Progress of ${title}`,
		ep: 'Ep.',
		progressFailed: 'The progress could not be saved.',
		plusOne: (unit: string, title: string) => `+1 ${unit.toLowerCase()} for ${title}`,
		nothing: 'Nothing in progress yet',
		seePlanned: 'Pick a planned work',
		trending: 'Trending this week',
		trendingType: 'Trending type',
		trendingLoading: 'Loading trends',
		trendingLabel: (type: string) => `Trending: ${type}`,
		trendingDown: 'Trends are unavailable for now.',
		discover: 'Picked for you',
		discoverLoading: 'Loading suggestions',
		becauseYou: (title: string, read: boolean) =>
			`Because you ${read ? 'read' : 'watched'} ${title}`,
		continueSaga: 'Continue the saga',
		sagaLoading: 'Loading what comes next',
		planned: 'Your planned list',
		plannedSince: (date: string) => `Planned since ${date}`,
		comingSoon: 'Coming soon',
		comingSoonLoading: 'Loading upcoming releases',
		announced: 'Announced',
		releaseIn: (n: number) => `In ${n} ${n === 1 ? 'day' : 'days'}`,
		sequelOf: (title: string) => `After ${title}`,
		by: (name: string) => `By ${name}`,
		popular: 'Popular on Vulu',
		members: (n: number) => `${n} ${n === 1 ? 'member' : 'members'} this week`,
		week: 'This week',
		allCalendar: 'Full calendar',
		episodes: (n: number) => `${n} episodes`,
		seen: 'seen',
		following: 'People you follow',
		allActivity: 'All activity',
		noActivity:
			'No activity yet. Find members from the search bar and follow them to see what they watch and read.'
	},
	// Reactions and comments on feed events (#80)
	feed: {
		react: 'React',
		reactWith: (emoji: string) => `React with ${emoji}`,
		reaction: (emoji: string, n: number) => `${emoji} ${n}: press to react or remove yours`,
		comment: 'Comment',
		comments: (n: number) => `${n} ${n === 1 ? 'comment' : 'comments'}`,
		placeholder: 'Add a comment…',
		send: 'Send',
		deleteComment: 'Delete the comment',
		commentInvalid: 'A comment is 1 to 500 characters.'
	},
	history: {
		intro: 'Everything you watched and read, newest first.',
		today: 'Today',
		yesterday: 'Yesterday',
		unknownDate: 'Date unknown',
		search: 'Search a title',
		filters: 'Filter the history',
		hideImports: 'Hide imports',
		showImports: 'Show imports',
		imported: 'imported',
		rewatch: (n: number, read: boolean) => `${read ? 'Reread' : 'Rewatch'} #${n}`,
		more: 'Older',
		menu: 'Options for this row',
		delete: 'Delete',
		deleted: 'Deleted from your history',
		undo: 'Undo',
		changeDate: 'Change the date',
		cancel: 'Cancel',
		failed: 'The history could not be changed, try again',
		emptyTitle: 'Nothing seen yet',
		emptyText: 'The episodes, chapters and works you finish show up here, day by day.',
		nothingFound: 'Nothing matches these filters.'
	},
	activity: {
		more: 'See more',
		empty:
			'Nothing here yet. Find members from the search bar and follow them to see what they watch and read.'
	},
	calendar: {
		late: 'Out this week, not seen yet',
		seen: 'Seen',
		markSeen: (title: string, episode: string) => `Mark ${title} ${episode} as seen`,
		nothingAhead: (days: number) => `Nothing planned in the next ${days} days.`,
		days: 'Days with releases',
		intro: 'Next episodes and movies you follow · Paris time',
		view: 'View',
		list: 'List',
		month: 'Month',
		empty: (days: number) =>
			`Nothing planned in the next ${days} days. Add shows that are airing or upcoming movies to your library: their releases will show up here.`,
		prev: 'Previous month',
		next: 'Next month',
		weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
		day: (label: string, n: number) =>
			`${label}, ${n ? `${n} ${n === 1 ? 'release' : 'releases'}` : 'no release'}`,
		nothing: 'Nothing planned that day.',
		/** Signed out (#182) */
		publicIntro: 'This week on Vulu: releases of the most followed works · Paris time',
		publicEmpty: 'No release of the most followed works this week.'
	},
	rateAll: {
		title: 'Rate your finished works',
		start: 'Rate one by one',
		stop: 'Stop',
		skip: 'Skip',
		previous: 'Previous',
		progress: (n: number, total: number) => `${n} of ${total}`,
		finished: (n: number) => (n === 1 ? '1 work rated' : `${n} works rated`),
		nothing: 'Every finished work has a rating.',
		more: 'Next works',
		failed: 'The rating could not be saved, try again'
	},
	dateAll: {
		title: 'Date your finished works',
		intro: 'A month or a year is enough: they then count in your stats of the period.',
		choose: 'Pick a date',
		more: 'Next works',
		nothing: 'Every finished work has a date.'
	},
	library: {
		views: 'Saved views',
		saveView: 'Save this filter',
		saveViewHint: 'It will be shown first among the filters.',
		viewName: 'Name, “Short books to read” for instance',
		saveViewAction: 'Save',
		deleteView: 'Delete this view',
		deleteViewNamed: (name: string) => `Delete the view “${name}”`,
		viewFailed: 'The view could not be saved (12 at most).',
		unrated: 'Not rated',
		more: 'Load more',
		loadingMore: 'Loading…',
		moreFailed: 'The library could not be read, try again',
		byType: 'Filter by type',
		all: 'All',
		favorites: 'Favourites',
		notInterested: 'Not interested',
		notInterestedHint: 'Its new episodes stay out of your calendar and notifications',
		favorite: 'Favourite',
		tools: 'Search, filter and sort',
		genre: 'Genre',
		anyGenre: 'Any genre',
		length: 'Length',
		anyLength: 'Any length',
		/** A film, or one episode */
		lengths: {
			short: 'Under 30 min',
			medium: '30 min to 1 h',
			long: '1 h to 2 h',
			longer: '2 h or more'
		},
		decade: 'Years',
		anyDecade: 'Any year',
		decades: (d: number): string => `${d}s`,
		byStatus: 'Filter by status',
		allStatuses: 'All statuses',
		search: 'Search my library',
		sortBy: 'Sort by',
		sorts: {
			updated: 'Recent activity',
			seen: 'Recently watched / read',
			added: 'Date added',
			title: 'Title',
			score: 'Rating'
		},
		plusOne: (title: string) => `+1 for ${title}`,
		pages: 'Pages',
		prev: 'Previous',
		next: 'Next',
		page: (n: number, of: number) => `Page ${n} of ${of}`,
		noMatch: 'No work matches.',
		empty: 'Your library is empty',
		view: 'View',
		grid: 'Posters',
		list: 'List',
		select: 'Select',
		selectWork: (title: string) => `Select ${title}`,
		selected: (n: number) => `${n} selected`,
		selectAll: (n: number) => `Select all (${n})`,
		setStatus: 'Change the status',
		addToList: 'Add to a list',
		apply: 'Apply',
		bulkFailed: 'The change failed, try again.',
		lastActivity: (date: string) => `Last activity on ${date}`
	},
	// Signed-out visitors of a shared link (#82)
	prompt: {
		profile: (name: string) => `Compare your tastes with ${name}`,
		profileText:
			'Track your movies, TV shows, anime, manga and books on Vulu, then see how close your tastes are.',
		list: 'Make this list yours',
		listText: 'Create a free account to copy it into your lists and track what you watch and read.',
		compat: (name: string) => `And you, how close are you to ${name}?`,
		compatText: 'Create a free account, rate a few works and find out.',
		signIn: 'I have an account',
		/** Signed-out tabs (#182) */
		library: 'Your library, all in one place',
		libraryText:
			'Movies, TV shows, anime, manga and books: track your progress, rate what you finish and see what comes next. Bring your history from Letterboxd, TV Time, MyAnimeList, Goodreads or Trakt.',
		lists: 'Make your own lists',
		listsText: 'Gather works by theme, mood or ranking, share them, and copy the ones you like.',
		calendar: 'Your own calendar',
		calendarText:
			'Follow shows and anime: their next episodes land here, with a reminder on release day.'
	},
	lists: {
		rankOf: (title: string) => `Rank of ${title}`,
		drag: 'Drag to reorder',
		moveFailed: 'The order could not be saved, try again',
		ranked: 'Ranked',
		rankedHelp: 'numbered in list order, like a top 10',
		moveUp: (title: string) => `Move ${title} up`,
		moveDown: (title: string) => `Move ${title} down`,
		copy: 'Copy to my lists',
		like: 'Like',
		liked: 'Liked',
		likes: (n: number) => `${n} ${n === 1 ? 'like' : 'likes'}`,
		popular: 'Popular lists',
		recent: 'Recent lists',
		nameRequired: 'Give the list a name.',
		nameTooLong: (n: number) => `The name is at most ${n} characters.`,
		descriptionTooLong: (n: number) => `The description is at most ${n} characters.`,
		mine: 'My lists',
		new: 'New list',
		namePlaceholder: 'E.g.: My favourite horror movies',
		name: 'List name',
		descriptionPlaceholder: 'Description (optional)',
		description: 'Description',
		public: 'Visible on my profile',
		create: 'Create',
		none: 'No list yet. Create one here, then add works from their page.',
		by: (name: string) => `List by ${name}`,
		of: 'List by',
		onProfile: 'visible on your profile',
		edit: 'Edit',
		confirmDelete: 'Delete the list? The works stay in your library.',
		addPlaceholder: 'Add a work: movie, TV show, anime, manga, book…',
		addLabel: 'Search for a work to add',
		search: 'Search',
		inList: 'In the list',
		addWork: (title: string) => `Add ${title}`,
		notInCatalogue: 'Nothing in the Vulu catalogue yet.',
		searchProviders: 'Search TMDB, AniList and Open Library',
		thenAdd: ', then add the work from its page.',
		sort: 'Sort',
		sorts: {
			position: 'List order',
			recent: 'Recently added',
			title: 'Title',
			year: 'Release date',
			score: 'My rating'
		},
		remove: 'Remove',
		removeWork: (title: string) => `Remove ${title} from the list`,
		emptyOwner: 'Empty list. Search for a work above, or add it from its page (“My lists”).',
		empty: 'This list is empty.'
	},
	cards: {
		now: 'Watching and reading now',
		nothingNow: 'Nothing in progress right now',
		completed: (type: 'movie' | 'tv' | 'anime' | 'manga' | 'book', n: number) =>
			`${n === 1 ? { movie: 'movie', tv: 'TV show', anime: 'anime', manga: 'manga', book: 'book' }[type] : { movie: 'movies', tv: 'TV shows', anime: 'anime', manga: 'manga', book: 'books' }[type]} completed`,
		followers: (n: number): string => (n === 1 ? 'follower' : 'followers'),
		list: 'LIST',
		listBy: (owner: string, n: number) => `by @${owner} · ${n} ${n === 1 ? 'work' : 'works'}`,
		ratings: (n: number) => `${n} ${n === 1 ? 'rating' : 'ratings'} on Vulu`,
		notEnough: 'Not enough works in common yet',
		compatible: 'compatible',
		soon: 'Coming soon on Vulu',
		recap: 'Recap',
		on: (date: string) => `On ${date}`,
		verdict: 'VERDICT',
		verdictLine: (title: string) => `Verdict: ${title}`,
		fiveStars: (n: number) => `${n} rated 5/5`,
		recapYear: (year: number) => `${year} Recap`,
		hours: 'hours',
		top: (n: number) => `Top ${n}`,
		wants: (read: boolean): string => (read ? 'wants to read' : 'wants to watch'),
		doing: (read: boolean): string => (read ? 'is reading' : 'is watching')
	},
	compat: {
		verdicts: [
			'Cultural soulmates',
			'On the same wavelength',
			'Tastes that cross paths',
			'There will be debates',
			'Total opposites'
		],
		with: (name: string) => `Compatibility with ${name}`,
		summary: (percent: number, shared: number, verdict: string) =>
			`${percent}% compatible over ${shared} works rated by both. ${verdict}.`,
		invite: (name: string) =>
			`Compare your taste in movies, TV shows, anime, manga and books with ${name} on Vulu.`,
		you: 'You',
		teaser: (name: string) =>
			`How well does your taste match ${name}’s? Create your account, rate a few works and find out.`,
		self: 'That’s you! Compare yourself with someone else instead.',
		tooFew: (n: number) =>
			`${n} ${n === 1 ? 'work' : 'works'} rated by both of you: at least 3 are needed.`,
		over: (n: number) => `Over ${n} works rated by both of you`,
		profileOf: (name: string) => `${name}’s profile`,
		loved: 'You both loved',
		clashes: 'Where you disagree',
		scoreOf: (name: string, score: string) => `${name}: ★ ${score}`
	},
	recap: {
		personalities: {
			movie: { title: 'Cinephile', text: 'The dark room is your second home.' },
			tv: { title: 'Binge-watcher', text: 'One more episode… and then another.' },
			anime: { title: 'Proud otaku', text: 'You know the openings by heart.' },
			manga: { title: 'Manga devourer', text: 'A volume never waits long.' },
			book: { title: 'Bookworm', text: 'Your to-read pile does not scare you.' },
			night: { title: 'Night owl', text: 'You live while others sleep.' },
			all: { title: 'Jack of all trades', text: 'You do not choose: you take it all.' }
		}
	},
	bell: {
		title: 'Notifications',
		count: (n: number) => (n === 1 ? 'Notifications, 1 new' : `Notifications, ${n} new`),
		fresh: 'New',
		empty: 'Nothing yet. New followers, comments, reactions and likes will show here.',
		find: 'See the activity feed',
		// Followed by the work or the list; `n`: how many people
		did: (kind: SocialKind, n: number): string =>
			({
				follow: n === 1 ? 'follows you' : 'follow you',
				comment: 'commented on your activity about',
				reaction: 'reacted to your activity about',
				list_like: 'liked your list',
				review_like: 'liked your review of'
			})[kind],
		settings: 'What others do',
		settingsHelp: 'Shown under the bell, never sent by e-mail.',
		kinds: {
			follow: 'New followers',
			comment: 'Comments on my activity',
			reaction: 'Reactions to my activity',
			list_like: 'Likes on my lists',
			review_like: 'Likes on my reviews'
		}
	},
	ical: {
		name: 'Vulu releases',
		title: 'In your own calendar',
		help: 'A private address that Google Calendar, Apple Calendar or another app follows: your releases show up there and stay up to date.',
		link: 'Add to my calendar app',
		address: 'Address of your calendar',
		copy: 'Copy the address',
		copied: 'Copied',
		open: 'Open in my calendar app',
		google: 'Add to Google Calendar',
		secret:
			'Whoever has this address sees your upcoming releases. Google can take several hours to show a change.',
		renew: 'Change the address',
		remove: 'Turn it off',
		create: 'Create my address'
	},
	notify: {
		seen: 'Seen',
		justOut: (episode: string) => `${episode} is out`,
		at: (time: string) => `, at ${time}`,
		two: (a: string, b: string) => `${a} and ${b}`,
		more: (first: string, n: number) => `${first} and ${n} ${n === 1 ? 'other' : 'others'}`,
		andMore: (n: number) => `and ${n} ${n === 1 ? 'other' : 'others'}`,
		subject: (titles: string) => `Out today: ${titles}`,
		title: 'Out today',
		hello: (name: string) => `Hello ${name},`,
		today: 'Out today:',
		calendar: (url: string) => `Your calendar: ${url}`,
		unsubscribe: (url: string) => `To stop receiving these e-mails: ${url}`,
		testBody: 'Notifications work on this device.'
	},
	resetMail: {
		you: 'there',
		subject: 'Reset your Vulu password',
		text: (name: string, url: string) =>
			[
				`Hello ${name},`,
				'',
				'Someone (probably you) asked to reset your Vulu password.',
				'To choose a new one, open this link within the hour:',
				'',
				url,
				'',
				'If it was not you, ignore this e-mail: your password does not change.'
			].join('\n')
	},
	profile: {
		followers: (n: number) => `${n} ${n === 1 ? 'follower' : 'followers'}`,
		completedWorks: (n: number) => `${n} ${n === 1 ? 'work' : 'works'} completed`,
		private: 'private profile',
		following: (n: number): string => (n === 1 ? 'following' : 'following'),
		favoriteEarlier: (title: string) => `Move ${title} earlier in favorites`,
		favoriteLater: (title: string) => `Move ${title} later in favorites`,
		favoritesHint: 'Long press a favorite, then drag it to move it.',
		compare: 'Compare our tastes',
		followed: 'Following',
		follow: 'Follow',
		completed: 'Completed works',
		recent: 'Recent activity',
		nothing: 'Nothing yet.',
		followersTitle: 'Followers',
		followingTitle: 'Following',
		of: (title: string, name: string) => `${name}’s ${title.toLowerCase()}`,
		nobody: 'Nobody yet.'
	},
	recapPage: {
		days: 'days',
		stubHours: 'Hours',
		stubStars: 'Rated 5/5',
		stubDays: 'Active days',
		stubGenre: 'Favourite genre',
		episodes: (n: string) => `${n} episodes watched`,
		chapters: (n: string) => `${n} chapters read`,
		pages: (n: string) => `${n} pages turned`,
		of: (year: number, name: string) => `${name}’s ${year} Recap`,
		summary: (hours: string, n: number) =>
			`${hours} hours, ${n} ${n === 1 ? 'work' : 'works'} completed`,
		coming: (year: number, date: string) =>
			`The ${year} Recap arrives on ${date}. Your year in movies, TV shows, anime, manga and books.`,
		teaser: (name: string | null) =>
			`${name ? `${name}’s` : 'Your'} year in movies, TV shows, anime, manga and books. The hours, the top 5, the favourite genre… and a little verdict.`,
		timer: 'Time before the release',
		meet: (date: string) => `See you on ${date}.`,
		mine: 'My recap',
		seeMine: 'See my recap',
		slideshow: 'slideshow',
		slide: (n: number, of: number) => `Slide ${n} of ${of}`,
		position: (n: number, of: number) => `${n} of ${of}`,
		yearOf: (year: number) => `The ${year} of`,
		opening: (n: string, count: number) =>
			`${n} ${count === 1 ? 'work' : 'works'} completed in twelve months. Here is what remains.`,
		nothing: 'Nothing completed this year, yet.',
		screen: 'hours in front of the screen',
		overYear: 'End to end, more than a whole year, without sleeping.',
		until: (date: string) => `End to end, from 1 January to ${date}, without sleeping or eating.`,
		underDay: 'Less than a day end to end.',
		covered: (year: number, date: string) =>
			`The days of ${year} covered, from 1 January to ${date}`,
		doneIn: (year: number) => `Completed in ${year}`,
		along: (units: string) => `And along the way: ${units}.`,
		busiest: (month: string, hours: string | null) =>
			`${month} was the busiest month${hours ? `, with ${hours} hours` : ''}.`,
		monthHours: (month: string, hours: string) => `${month}: ${hours} hours`,
		stars: (self: boolean) => `${self ? 'My' : 'The'} 5 stars of the year`,
		starsLine: (
			n: string,
			scale: number,
			name: string | null,
			total: string,
			shown: number | null
		) =>
			`${n} works rated ${scale}/${scale}${name ? ` by ${name}` : ''}, out of ${total} completed${shown ? ` (the last ${shown} here)` : ''}.`,
		top: (n: number) => `The top ${n} of the year`,
		verdict: 'The verdict',
		next: (year: number) => `${year} starts soon.`,
		story: 'Image for your story',
		prev: 'Previous',
		next2: 'Next'
	},
	stats: {
		screen: 'in front of the screen',
		days: (n: string) => `that is ${n} days`,
		completed: 'works completed',
		episodes: 'episodes watched',
		chapters: 'chapters read',
		pages: (n: string) => `and ${n} pages`,
		empty:
			'No numbers yet. Move ahead in a work or import your library, and your statistics will show up here.',
		emptyPeriod: 'Nothing in this period.',
		filters: 'Filters',
		allTypes: 'All',
		undated: (n: number) =>
			n === 1 ? '1 finished work without a date' : `${n} finished works without a date`,
		undatedHere: 'Counted here, but not in “12 months” nor in the charts by month.',
		undatedOut: 'Not counted over this period, only in “All time”.',
		addDates: 'Add dates',
		periods: { '4w': '4 weeks', '12m': '12 months', all: 'All time' } as Record<string, string>,
		longest: 'longest streak',
		current: 'current streak',
		dayCount: (n: string, one: boolean) => `${n} ${one ? 'day' : 'days'}`,
		activity: 'Activity',
		dayLine: (day: string, n: number) =>
			n ? `${day}: ${n} ${n === 1 ? 'activity' : 'activities'}` : `${day}: nothing`,
		less: 'Less',
		more: 'More',
		calendar: 'Calendar',
		prevMonth: 'Previous month',
		nextMonth: 'Next month',
		pickDay: 'Pick a day to see what you watched and read.',
		nothingThatDay: 'Nothing on this day.',
		seeDay: 'See this day in your history',
		perWeek: 'Per week',
		perMonth: 'Per month',
		time: 'Time',
		units: 'Episodes, chapters, pages',
		done: 'Completed',
		byType: 'By type',
		shareTime: 'Share of time',
		shareCompleted: 'Share of completions',
		type: 'Type',
		scores: 'My ratings',
		noScores: 'No work rated in this period.',
		weekdays: 'Day of the week',
		hours: 'Hour of the day',
		genres: 'Top genres',
		works: (n: number) => `${n} ${n === 1 ? 'work' : 'works'}`,
		episodeCount: (n: number) => `+${n} ${n === 1 ? 'episode' : 'episodes'}`,
		chapterCount: (n: number) => `+${n} ${n === 1 ? 'chapter' : 'chapters'}`,
		pageCount: (n: number) => `+${n} ${n === 1 ? 'page' : 'pages'}`
	},
	challenge: {
		title: (year: number) => `${year} challenge`,
		intro: 'Set how many works you want to complete this year, per type.',
		set: 'Set my goals',
		change: 'Change my goals',
		hint: 'Leave a type empty for no goal.',
		save: 'Save',
		invalid: 'Goals are whole numbers up to 10,000.',
		progress: (type: string, done: number, goal: number) => `${type}: ${done} of ${goal}`,
		reached: 'Goal reached',
		summary: (year: number, done: number, goal: number) =>
			`${year} challenge: ${done} of ${goal} works completed`
	},
	search: {
		tryOriginal: 'Check the spelling, or try the original title: some works are only known by it.',
		everywhere: 'Search every type',
		reword: 'Change the search',
		scan: 'Scan a book’s bar code',
		volumes: (n: number) => `${n} volumes`,
		importFailed: 'Adding failed, try again in a moment.',
		notAtProvider: 'This work cannot be found at the provider.',
		hint: 'Type a title in the search bar at the top.',
		resultsFor: 'Results for',
		quoted: (q: string) => `“${q}”`,
		members: 'Members',
		works: 'Works',
		/** The two buttons of a result: `status` is the status name ("Plan to watch", "Completed"). */
		addAs: (title: string, status: string) => `Add ${title} as “${status}”`,
		providers: 'Searching the providers…',
		failed: 'Some providers did not answer: results may be missing.',
		retry: 'Try again',
		none: (q: string) => `No results for “${q}”.`
	},
	settings: {
		timing: 'When to notify',
		timingHelp:
			'Without a known time, a release is announced in the morning. E-mails always come in the morning.',
		timings: { morning: 'In the morning, at 8:00 (Paris)', release: 'As soon as it is out' },
		widget: 'Now watching / reading widget',
		widgetHelp:
			'An image of what you are watching and reading, kept up to date: paste it in a Discord bio, a GitHub README or a forum signature. Works marked private are left out.',
		widgetPrivate: 'Your profile is private: the widget is only available for a public profile.',
		widgetUrl: 'Image URL',
		badImage: 'Pick a PNG, JPEG or WebP image.',
		heavyImage: 'This image is too heavy.',
		badVisibility: 'Invalid visibility.',
		badScale: 'Invalid rating scale.',
		pushFailed: 'Notifications could not be turned on on this device.',
		profile: 'Profile',
		photo: 'Change the photo',
		displayName: 'Display name',
		handle: (username: string) => `Your handle stays @${username}.`,
		visibility: 'Profile visibility',
		visibilities: {
			public: {
				label: 'Public',
				help: 'Members see your profile, ratings and activity, and can follow you.'
			},
			private: { label: 'Private', help: 'Nobody else sees your library.' }
		},
		hideOne: 'A single work can also be hidden from its page (“Hide from my profile”).',
		scale: 'Rating scale',
		outOf: (n: number) => `Out of ${n}`,
		scaleHelp: {
			5: 'Like stars, half points allowed.',
			10: 'Half points allowed.',
			100: 'Like on AniList.'
		} as Record<number, string>,
		converted: 'Your existing ratings are converted, nothing is lost.',
		spoilers: 'Spoilers',
		spoilerModes: {
			off: { label: 'Show everything', help: 'Synopses, images and titles of every episode.' },
			blur: {
				label: 'Blur unseen episodes',
				help: 'Synopses and images past your progress are blurred, tap to reveal.'
			},
			titles: { label: 'Blur their titles too', help: 'Only the episode number stays readable.' }
		},
		spoilersHelp: 'Only for works in your library.',
		badSpoilers: 'Unknown spoiler setting.',
		bookUnit: 'Books',
		bookUnits: {
			pages: { label: 'Track by page', help: 'Page 120 / 352.' },
			chapters: {
				label: 'Track by chapter',
				help: 'Chapter 4 / 13: handy on e-readers, where page numbers mean little.'
			}
		},
		bookUnitHelp:
			'For books you add from now on. Each book can switch from its page, and keeps its progress.',
		badBookUnit: 'Unknown book unit.',
		notifications: 'Release notifications',
		notificationsHelp:
			'Episodes and movies coming out among the works you follow (planned, in progress or paused).',
		byEmail: 'By e-mail',
		emailHelp: (email: string) => `An e-mail to ${email} on days when something comes out.`,
		device: 'On this device',
		pushOn: 'On: you will get a notification on release days.',
		pushIos:
			'On iPhone and iPad, first add Vulu to the home screen (Share button, “Add to Home Screen”), then open Vulu from its icon and come back here.',
		pushUnsupported: 'This browser does not support notifications.',
		pushDenied:
			'Notifications are blocked for Vulu: allow them in the browser settings, then reload the page.',
		pushOff: 'A notification on your phone or computer, even when Vulu is closed.',
		disable: 'Turn off',
		test: 'Send a test',
		enable: 'Turn on notifications',
		testSent: 'Sent, it arrives in a few seconds.',
		devices: (n: number) =>
			`${n} ${n === 1 ? 'device receives' : 'devices receive'} the notifications.`,
		appearance: 'Appearance',
		themes: { system: 'System', light: 'Light', dark: 'Dark' },
		systemHelp: '“System” follows your device’s light or dark setting.',
		layout: 'Page width',
		layouts: { normal: 'Normal', wide: 'Whole window' },
		layoutHelp: 'On this device. “Whole window” uses all the width of large screens.',
		haptics: 'Vibrations',
		hapticsHelp: 'A light feedback when you tap a button, on this device.',
		try: 'Try',
		vibrate: 'If nothing vibrates, check that vibrations are on in the phone settings.',
		ios: 'On iPhone, turn on “System Haptics” in Settings › Sounds & Haptics.',
		iosOld: 'On iPhone, vibrations need iOS 18 or later.',
		noHaptics: 'This browser does not allow vibrations.',
		export: 'Export my data',
		exportHelp:
			'Your library, with TMDB, AniList, MAL and Open Library ids to import it elsewhere. The JSON also holds your history.',
		exportTypes: 'Types to export',
		languageHelp: 'Saved on your account: it also applies to e-mails and notifications.',
		// Sections (#186)
		sections: {
			profile: 'Profile',
			account: 'Account',
			privacy: 'Privacy',
			tracking: 'Tracking',
			notifications: 'Notifications',
			appearance: 'Appearance & language',
			data: 'Data',
			goals: 'Goals'
		},
		sectionsLabel: 'Settings sections',
		notSaved: 'Not saved, try again.',
		saveHint: 'Each choice is saved as soon as you make it.',
		emailOn: 'E-mail on',
		emailOff: 'E-mail off',
		goalsOf: (n: number, year: number) =>
			n ? `${n} ${n === 1 ? 'goal' : 'goals'} for ${year}` : `No goal for ${year}`,
		dataRow: 'Import, integrations, export, widget',
		email: 'E-mail',
		emailUsed: 'The address you sign in with and receive e-mails at.',
		password: 'Password',
		currentPassword: 'Current password',
		newPassword: 'New password',
		changePassword: 'Change the password',
		passwordChanged: 'Password changed: your other sessions are signed out.',
		noPassword:
			'You sign in with Google or GitHub. Set a password to also sign in with your e-mail.',
		setPassword: 'Set a password',
		passwordSet: 'Password set.',
		connected: 'Connected accounts',
		connectedHelp: 'Sign in with them instead of a password.',
		linked: 'Linked',
		notLinked: 'Not linked',
		link: 'Link',
		unlink: 'Unlink',
		sessions: 'Signed-in devices',
		thisDevice: 'This device',
		lastSeen: (when: string) => `Last active ${when}`,
		unknownDevice: 'Unknown device',
		signOutOthers: 'Sign out everywhere else',
		deleteAccount: 'Delete my account',
		deleteHelp:
			'Your library, lists, ratings, journal and profile are deleted for good. Export your data first to keep a copy.',
		exportFirst: 'Export my data',
		deleteConfirm: (username: string) => `Type ${username} to confirm`,
		deleteForGood: 'Delete my account for good',
		deleteMismatch: 'The username does not match.',
		muted: 'Muted works',
		mutedHelp: 'Their releases leave your calendar, home and notifications.',
		noMuted: 'No muted work: mute one from its page or the Continue menu.',
		unmute: 'Unmute',
		devicesTitle: 'Devices receiving notifications',
		pushServices: {
			apple: 'Safari (Apple)',
			google: 'Chrome, Edge or Android',
			mozilla: 'Firefox',
			microsoft: 'Windows',
			other: 'Browser'
		},
		addedOn: (date: string) => `Added ${date}`,
		importHelp: 'From AniList, MyAnimeList, Trakt, TV Time, Letterboxd or Goodreads.',
		integrationsHelp: 'Jellyfin marks what you watch.'
	},
	imports: {
		looking: 'Looking for likely works…',
		maybe: (title: string) => `Works that may be ${title}`,
		noMatch: 'Nothing close to this title.',
		otherTitle: 'Another title',
		ignore: 'Ignore',
		more: (n: number) => `Show more (${n} left)`,
		matchFailed: 'This row could not be attached. Try again.',
		homeLeft: (n: number) => (n === 1 ? '1 title to check' : `${n} titles to check`),
		homeDismiss: 'Hide this message',
		whereFrom: 'Where are you coming from?',
		otherSource: 'Another service',
		holds: {
			anilist: 'Anime and manga',
			goodreads: 'Books',
			letterboxd: 'Movies',
			mal: 'Anime and manga',
			trakt: 'Movies and TV shows',
			tvtime: 'TV shows and movies'
		},
		steps: {
			anilist: ['Check that your AniList profile is public.', 'Type your username below.'],
			goodreads: [
				'On Goodreads, open My Books, then Import and export.',
				'Tap Export Library and download the CSV file.',
				'Send it here.'
			],
			letterboxd: [
				'On Letterboxd, open Settings, then Import & Export.',
				'Tap Export your data and download the ZIP file.',
				'Send it here, as is: watched films, ratings, diary and watchlist.'
			],
			mal: [
				'On MyAnimeList, open your profile, then Export.',
				'Download your anime list or your manga list (one at a time).',
				'Send the .xml.gz file here, as is.'
			],
			trakt: ['Check that your Trakt profile is public, or connect below.', 'Type your username.'],
			tvtime: [
				'Find the personal data archive TV Time sent you (ZIP file).',
				'Send it here, as is: shows, episodes seen, movies and watchlist.'
			]
		},
		homeRunning: (source: string) => `Importing from ${source}`,
		homeDone: (source: string) => `${source} import finished`,
		homeFailed: (source: string) => `${source} import failed`,
		homeDetails: 'See the details',
		errors: {
			goodreadsColumns: 'This file does not look like a Goodreads export (missing columns).',
			malFormat: 'This file does not look like a MyAnimeList export.',
			malTooLarge: 'File too large once decompressed (50 MB max).',
			zipUnreadable: 'Unreadable ZIP archive.',
			zipTooLarge: 'File too large once decompressed (20 MB max).',
			letterboxdNoFiles:
				'No Letterboxd file found (watched.csv, diary.csv, ratings.csv or watchlist.csv).',
			tvtimeNoFiles:
				'No TV Time file found (tracking-prod-records-v2.csv or tracking-prod-records.csv).'
		},
		unreadable: 'This file could not be read.',
		busy: 'An import is already running, wait for it to finish.',
		unavailable: 'The import service is unavailable, try again later.',
		badAnilist: 'Invalid AniList username.',
		badTrakt: 'Invalid Trakt username.',
		traktOff: 'Trakt import is not configured.',
		pickGoodreads: 'Pick the CSV file exported from Goodreads.',
		pickLetterboxd: 'Pick the Letterboxd export (ZIP file).',
		pickTvTime: 'Pick the TV Time export (ZIP file).',
		pickMal: 'Pick the file exported from MyAnimeList.',
		tooBig: 'File too large (5 MB max).',
		noBook: 'No book found in this file.',
		noFilm: 'No film found in this file.',
		noWork: 'No work found in this file.',
		tooManyRows: (n: number) => `Too many rows (${n} max).`,
		status: {
			pending: 'Waiting',
			running: 'Running…',
			done: 'Done',
			failed: 'Failed'
		} as Record<string, string>,
		jobErrors: {
			anilist_user_not_found: 'AniList profile not found or private.',
			trakt_user_not_found: 'Trakt profile not found or private.',
			trakt_not_configured: 'Trakt import is not configured on this server.',
			trakt_auth_failed: 'Signing in to Trakt failed or expired, try again.'
		} as Record<string, string>,
		trakt: {
			denied: 'Trakt sign-in cancelled.',
			busy: 'An import is already running, wait for it to finish.',
			unavailable: 'The import service is unavailable, try again later.'
		} as Record<string, string>,
		intro: 'Works already in your Vulu library are not changed.',
		started: 'Import started.',
		anilistUser: 'AniList username',
		from: (source: string) => `Import from ${source}`,
		csvFile: 'CSV file',
		exportFile: 'Export file',
		traktUser: 'Trakt username (public profile)',
		traktPrivate: 'Private profile: sign in to Trakt to import it.',
		traktConnect: 'Sign in to Trakt',
		notHere: 'Not available on this server yet.',
		recent: 'Recent imports',
		animeMatched: 'Anime matched on AniList',
		animeCount: (done: number, total: number) => `Anime: ${done} / ${total}`,
		progress: 'Import progress',
		summary: (added: number, kept: number, unmatched: number, total: number) =>
			`${added} added, ${kept} already there, ${unmatched} not found out of ${total}.`,
		failed: 'The import failed. Try again later.',
		unmatched: (n: number) => `Works not found (${n}): pick the right one`,
		search: 'search'
	},
	integrations: {
		userTooLong: 'User name too long.',
		notFound: 'Integration not found.',
		regenerateQ: 'The old URL will stop working. Continue?',
		generate: 'Generate',
		removeQ: 'Delete the Jellyfin integration?',
		results: {
			updated: 'progress updated',
			unchanged: 'already up to date',
			duplicate: 'duplicate ignored',
			unmatched: 'work not recognised',
			ignored: 'not watched to the end'
		} as Record<string, string>,
		intro:
			'Automatically ticks off the movies and episodes you finish watching on your Jellyfin server.',
		enable: 'Turn on Jellyfin',
		step1: [
			'In Jellyfin: Dashboard, Plugins, Catalog, install the ',
			' plugin, then restart the server.'
		],
		step2: ['In the plugin settings, add a ', ' destination with this URL:'],
		webhookUrl: 'Webhook URL',
		copy: 'Copy',
		copied: 'Copied',
		secret:
			'Keep this URL secret: it is enough to change your library. If Jellyfin runs on another machine or in Docker, replace “localhost” with this server’s network address (for example 192.168.1.x): in a container, “localhost” is the container itself.',
		step3: ['Tick the ', ' and ', ' notifications, and the ', ' and ', ' types'],
		step4: 'Paste this template into “Template”:',
		user: 'Jellyfin user (optional)',
		allUsers: 'All users',
		enabled: 'Enabled',
		recent: 'Last events received',
		none: 'None yet. Watch the end of an episode on Jellyfin to check.',
		regenerate: 'Generate a new URL'
	},
	media: {
		goOn: 'What’s next?',
		sections: 'Sections of the page',
		firstList: 'Put it in a list of yours',
		scoreRange: (scale: number) => `The rating must be between 0 and ${scale}.`,
		badProgress: 'Invalid progress.',
		badDate: 'Invalid date.',
		episodes: 'Episodes',
		specials: 'Specials',
		allEpisodes: 'All episodes',
		season: (n: number) => `Season ${n}`,
		seasonWord: 'Season',
		episode: (n: number) => `Episode ${n}`,
		seen: 'Seen',
		seenShort: 'seen',
		nextShort: 'next',
		seenOn: (date: string) => `Seen on ${date}`,
		aired: (date: string) => `Aired on ${date}`,
		airs: (date: string) => `Airs on ${date}`,
		breadcrumb: 'Breadcrumb',
		seeShow: 'See the show',
		position: (n: number, of: number) => `Episode ${n} of ${of}`,
		seasonSeen: 'Episodes of the season seen',
		tracking: 'My tracking',
		markSeen: 'Mark seen',
		seenUndo: 'Seen · undo',
		notAired: 'Not aired yet',
		marksBefore: 'Also marks the episodes before',
		notSeen: 'Not seen yet',
		episodeRating: 'My rating for this episode',
		episodeRatingHelp: 'Separate from the show’s rating. Click again to clear it.',
		signIn: 'Sign in',
		toMarkEpisode: ' to mark this episode as seen and rate it.',
		community: 'Members’ rating',
		noRating: 'No rating yet.',
		ratingsTitle: 'Ratings',
		byStars: 'Members’ ratings by stars',
		starRow: (stars: number, n: number) =>
			`${stars} ${stars === 1 ? 'star' : 'stars'}: ${n} ${n === 1 ? 'rating' : 'ratings'}`,
		neighbours: 'Neighbouring episodes',
		inSeason: 'In this season',
		thisEpisode: 'this episode',
		nextEpisode: 'Next episode',
		format: 'Format',
		author: 'Author',
		studio: 'Studio',
		airing: 'Airing',
		release: 'Release',
		runtime: 'Runtime',
		originalTitle: 'Original title',
		sources: {
			manual: null,
			jellyfin: 'via Jellyfin',
			plex: 'via Plex',
			import: 'import',
			api: 'API'
		} as Record<string, string | null>,
		volumes: (n: number) => `+${n} ${n === 1 ? 'volume' : 'volumes'}`,
		started: 'Started',
		rated: (score: string) => `Rated ${score}`,
		statusChanged: 'Status changed',
		startedOn: (date: string) => `Started on ${date}`,
		genres: 'Genres',
		nextRelease: 'Next release:',
		upNext: 'Up next',
		upNextShort: 'Up next',
		seriesVolumes: 'Volumes of the series',
		volume: (n: number) => `Volume ${n}`,
		spoiler: 'Spoiler: tap to reveal',
		hiddenTitle: (n: number) => `Episode ${n}, title hidden`,
		markAll: 'Mark the whole show as seen',
		freeAccount: 'Create a free account to track this work.',
		already: (read: boolean): string => (read ? 'Already read' : 'Already seen'),
		hide: 'Hide from my profile',
		notInterested: 'Not interested any more',
		mutedNote:
			'Not interested: its new episodes stay out of your calendar, notifications and Continue shelf.',
		removeQ: 'Remove this work from your library?',
		removeFromLibrary: 'Remove from my library',
		moreActions: 'More actions',
		writeReview: 'Write a review',
		myReview: 'My review',
		startDate: 'Start date',
		seasonCount: (season: number, seen: number, count: number) =>
			`S${season} · ${seen}/${count} seen`,
		minusOne: 'Remove one',
		markLabel: (label: string) => `Mark ${label} seen`,
		seasonProgress: (n: number) => `Progress of season ${n}`,
		seasonLine: (season: number, percent: number, total: string) =>
			`Season ${season}: ${percent}% · ${total} in total`,
		leftAbout: (time: string) => `about ${time} left`,
		left: (n: number) => `${n} left`,
		about: (time: string) => `about ${time}`,
		next: 'next:',
		outOf: (n: number) => `of ${n}`,
		editionUnits: (unit: string) => `${unit[0]?.toUpperCase()}${unit.slice(1)} in my edition`,
		synopsis: 'Synopsis',
		synopsisNote: { tmdb: 'Synopsis: TMDB', english: 'Synopsis: AniList' },
		/** Trailer (#184) and where to watch (#183) */
		trailer: 'Trailer',
		trailerOf: (title: string) => `Trailer: ${title}`,
		watchOn: (site: string) => `Watch on ${site}`,
		watch: 'Where to watch',
		watchKind: { stream: 'Subscription', free: 'Free', rent: 'Rent', buy: 'Buy' },
		justWatch: 'Offers in France, from JustWatch',
		related: 'Related',
		relatedLoading: 'Loading related works',
		similar: 'Similar',
		similarLoading: 'Loading similar works',
		relation: {
			source: 'Based on',
			adaptation: 'Adaptation',
			prequel: 'Prequel',
			sequel: 'Sequel',
			collection: 'In the saga',
			spin_off: 'Spin-off',
			side_story: 'Side story'
		},
		part: (n: number) => `Part ${n}`,
		less: 'Show less',
		more: 'Read more',
		gridHelp: (unit: string) => `Click a ${unit} to set your progress there`,
		tickHelp: 'Tick an episode: everything before it is seen',
		markSeason: (n: number | null) =>
			n === null
				? 'Mark all aired episodes as seen'
				: n === 0
					? 'Mark the specials as seen'
					: `Mark season ${n} as seen`,
		tick: (n: number, title: string | null, seen: boolean) =>
			`Episode ${n}${title ? `, ${title}` : ''}: ${seen ? 'seen, mark as not seen' : 'mark as seen'}`,
		review: 'My review',
		reviewPlaceholder: 'What you thought of it. Visible on your profile and here, among members.',
		spoilers: 'Contains spoilers',
		spoilersHidden: 'hidden for others',
		notes: 'Private notes',
		notesHelp: 'visible to you only',
		journal: 'My journal',
		journalEpisodes: (from: number, to: number) => `Episodes ${from} – ${to}`,
		journalSeason: (n: number) => `Season ${n} seen`,
		journalChapter: (n: number) => `Chapter ${n}`,
		journalChapters: (from: number, to: number) => `Chapters ${from} – ${to}`,
		journalPage: (n: number) => `Page ${n}`,
		journalPages: (from: number, to: number) => `Pages ${from} – ${to}`,
		journalNote:
			'Deleting a row only changes the journal and your stats: progress, status and score stay as they are.',
		journalMenu: 'Options for this journal row',
		journalDelete: 'Delete',
		journalViewing: 'Remove viewings from the list above',
		journalDeleted: 'Deleted from your journal',
		journalUndo: 'Undo',
		journalClear: 'Clear my journal',
		journalClearAsk:
			'Delete every row of this journal? Your stats change and it cannot be undone. Progress, status, score and viewings stay.',
		journalClearYes: 'Clear it',
		journalCancel: 'Cancel',
		/** Where a deletion takes the progress back: "S1E4", "chapter 40", "page 120" */
		journalTo: (kind: string, n: number, name?: string): string =>
			kind === 'chapter'
				? `chapter ${n}`
				: kind === 'pages'
					? `page ${n}`
					: (name ?? `episode ${n}`),
		journalRewind: (to: string) => `Delete and go back to ${to}`,
		journalRewindStart: 'Delete and go back to the start',
		journalRewindPlanned: 'Delete and go back to Planned',
		journalRewound: (to: string) => `Deleted, back to ${to}`,
		journalRewoundStart: 'Deleted, back to the start',
		journalRewoundPlanned: 'Deleted, back to Planned',
		journalFailed: 'The journal could not be changed, try again',
		providerRatings: 'Ratings on other sites',
		providerName: {
			tmdb: 'TMDB',
			anilist: 'AniList',
			openlibrary: 'Open Library',
			imdb: 'IMDb',
			trakt: 'Trakt',
			mal: 'MyAnimeList',
			google_books: 'Google Books'
		},
		providerRatingTitle: (site: string) => `What ${site} users think, on ${site}`,
		providerVotes: (source: string, n: number, count: string): string =>
			source === 'anilist'
				? `${count} ${n === 1 ? 'member' : 'members'}`
				: `${count} ${n === 1 ? (source === 'openlibrary' || source === 'google_books' ? 'rating' : 'vote') : source === 'openlibrary' || source === 'google_books' ? 'ratings' : 'votes'}`,
		credits: (type: string): string =>
			type === 'book' || type === 'manga'
				? 'Authors'
				: type === 'anime'
					? 'Staff and characters'
					: 'Cast and crew',
		voicedBy: (name: string) => `Voiced by ${name}`,
		crewRole: {
			director: 'Director',
			creator: 'Creator',
			author: 'Author',
			story: 'Story',
			art: 'Art',
			writer: 'Writer',
			music: 'Music'
		},
		newListName: 'Name of the new list',
		info: 'Details',
		readingTime: 'My reading time',
		timeSpent: 'My time spent',
		seeOn: (source: string) => `See on ${source}`,
		members: 'Among members',
		ratings: 'Ratings',
		reviews: 'Reviews',
		show: 'Show',
		like: 'Like',
		unlike: 'Unlike'
	}
};
