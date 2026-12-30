// French messages, same shape as en.ts.
import type { Messages } from './index';

// French: 0 and 1 are singular
const s = (n: number, one: string, other: string) => (n > 1 ? other : one);

const fr: Messages = {
	type: { movie: 'Film', tv: 'Série', anime: 'Anime', manga: 'Manga', book: 'Livre' },
	typePlural: { movie: 'Films', tv: 'Séries', anime: 'Anime', manga: 'Mangas', book: 'Livres' },
	status: {
		planned: 'Prévu',
		in_progress: 'En cours',
		completed: 'Terminé',
		paused: 'En pause',
		dropped: 'Abandonné'
	},
	/** Status names for one media type ("Plan to read" for manga and books); `status` when the type is unknown or mixed. */
	statusPlanned: {
		movie: 'À voir',
		tv: 'À voir',
		anime: 'À voir',
		manga: 'À lire',
		book: 'À lire'
	} as Record<string, string>,
	releaseStatus: {
		announced: 'Annoncé',
		releasing: 'En cours de sortie',
		finished: 'Sortie terminée',
		cancelled: 'Annulé',
		hiatus: 'En suspens',
		betweenSeasons: 'Entre deux saisons'
	},
	unit: { movie: null, tv: 'épisodes', anime: 'épisodes', manga: 'chapitres', book: 'pages' },
	secondaryUnit: { movie: null, tv: 'saisons', anime: null, manga: 'volumes', book: null },
	rewatch: {
		movie: { verb: 'Revoir', done: 'Revu' },
		tv: { verb: 'Revoir', done: 'Revu' },
		anime: { verb: 'Revoir', done: 'Revu' },
		manga: { verb: 'Relire', done: 'Relu' },
		book: { verb: 'Relire', done: 'Relu' }
	},
	activityVerb(kinds, read) {
		if (kinds.includes('completed')) return read ? 'a lu' : 'a vu';
		if (kinds.includes('started')) return read ? 'a commencé à lire' : 'a commencé';
		return 'a noté';
	},
	auth: {
		INVALID_USERNAME:
			'Le pseudo doit faire 3 à 30 caractères : lettres, chiffres ou tiret bas (_).',
		USERNAME_TAKEN: 'Ce pseudo est déjà pris.',
		USER_ALREADY_EXISTS: 'Un compte existe déjà avec cette adresse e-mail.',
		ACCOUNT_NOT_LINKED:
			'Un compte Vulu existe déjà avec cette adresse e-mail. Connecte-toi avec ton mot de passe (ou « Mot de passe oublié ? »).',
		USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'Un compte existe déjà avec cette adresse e-mail.',
		INVALID_EMAIL: 'Adresse e-mail invalide.',
		INVALID_EMAIL_OR_PASSWORD: 'E-mail ou mot de passe incorrect.',
		PASSWORD_TOO_SHORT: 'Le mot de passe doit faire au moins 8 caractères.',
		PASSWORD_TOO_LONG: 'Le mot de passe est trop long.',
		INVALID_TOKEN: 'Ce lien n’est plus valable : demande un nouveau lien.',
		TOO_MANY_REQUESTS: 'Trop de tentatives, réessaie dans un moment.',
		INVALID_PASSWORD: 'Mot de passe incorrect.',
		PASSWORD_ALREADY_SET: 'Ce compte a déjà un mot de passe.',
		FAILED_TO_UNLINK_LAST_ACCOUNT:
			'C’est votre seul moyen de connexion : définissez d’abord un mot de passe.',
		SOCIAL_ACCOUNT_ALREADY_LINKED: 'Ce compte est déjà lié à un autre compte Vulu.',
		ACCOUNT_ALREADY_LINKED_TO_DIFFERENT_USER: 'Ce compte est déjà lié à un autre compte Vulu.',
		unknown: 'Une erreur est survenue, réessaie.'
	},
	time: {
		now: 'à l’instant',
		minutes: (n) => `il y a ${n} min`,
		hours: (n) => `il y a ${n} h`,
		yesterday: 'hier',
		days: (n) => `il y a ${n} j`
	},
	episode: {
		absolute: (n) => `Ép. ${n}`,
		movie: 'Sortie',
		special: (n) => `Spécial ${n}`,
		season: (season, n) => `S${season}E${n}`,
		short: (n) => `E${n}`
	},
	common: {
		undo: 'Annuler',
		undoFailed: 'L’annulation a échoué. Réessaie.',
		cancel: 'Annuler',
		save: 'Enregistrer',
		saved: 'Enregistré',
		delete: 'Supprimer',
		close: 'Fermer',
		share: 'Partager',
		linkCopied: 'Lien copié',
		storyImage: 'Image pour story',
		or: 'ou',
		works: (n) => `${n} ${s(n, 'œuvre', 'œuvres')}`,
		ratings: (n) => `${n} ${s(n, 'note', 'notes')}`,
		private: 'privée',
		search: 'Rechercher',
		language: 'Langue'
	},
	scan: {
		open: 'Scanner un livre',
		title: 'Scanner le code-barres',
		help: 'Place le code-barres du dos du livre dans le cadre.',
		searching: (isbn) => `${isbn} trouvé, recherche du livre…`,
		notABook: 'Ce code-barres n’est pas celui d’un livre (il commence par 978 ou 979).',
		notFound: 'Aucun catalogue ne connaît ce livre. Essaie par son titre.',
		failed: 'La recherche n’a pas marché, réessaie.',
		noCamera: 'Pas de caméra, ou accès refusé. Saisis le numéro sous le code-barres.',
		type: 'ISBN',
		find: 'Chercher'
	},
	books: {
		// La page du livre : où en est le lecteur, réglé sur place
		page: (n) => `Page ${n}`,
		less: 'Un de moins',
		more: 'Un de plus',
		edit: 'Modifier la page',
		editChapter: 'Modifier le chapitre',
		confirmEdit: 'Valider',
		outOf: (n, percent) => `sur ${n} · ${percent} %`,
		reached: (unit) => (unit === 'pages' ? 'page atteinte' : 'chapitre atteint'),
		ruler: 'Page atteinte',
		chapterOf: (n, count) => `Chapitre ${n}${count ? ` sur ${count}` : ''}`,
		over: 'Lecture finie',
		sinceStart: 'depuis le début',
		since: (page) => `depuis la p. ${page}`,
		startsHere: 'commence ici',
		chapterDone: 'Chapitre fini',
		chapterEnd: 'Fin du chapitre',
		bookDone: 'Livre fini',
		changed: (unit, n) =>
			`${n < 0 ? '−' : '+'}${Math.abs(n)} ${unit === 'pages' ? 'page' : 'chapitre'}${Math.abs(n) === 1 ? '' : 's'}`,
		chapterFinished: (n) => `Chapitre ${n} fini`,
		markRemoved: 'Repère retiré',
		renumbered: (n) => `Tu es au chapitre ${n}`,
		saved: (what) => `${what}, enregistré`,
		undo: 'Annuler',
		whichChapter: 'Quel chapitre as-tu fini ?',
		myChapters: 'Mes chapitres',
		myChaptersHelp: 'Chacun finit là où tu l’as dit.',
		inChapter: 'Je suis au chapitre',
		chapterRange: (from, to) => `p. ${from} à ${to}`,
		chapterUntil: (to) => `jusqu’à la p. ${to}`,
		removeMark: (n) => `Retirer la fin du chapitre ${n}`,
		readerShows: 'Ma liseuse affiche',
		ok: 'OK',
		finished: 'J’ai fini le livre',
		removeEpub: 'Retirer les chapitres de mon EPUB',
		chapterShort: (n) => `Ch. ${n}`,
		copy: 'Mon exemplaire',
		copyEdition: 'Édition',
		copyCover: 'Couverture',
		copyChapters: 'Chapitres',
		copyTotal: (unit) => (unit === 'pages' ? 'Nombre de pages' : 'Nombre de chapitres'),
		totalTooLow: (unit, n) =>
			`Tu es déjà ${unit === 'pages' ? 'à la page' : 'au chapitre'} ${n} : corrige d’abord ta progression`,
		copyUnit: 'Suivre par',
		unitName: (unit) => (unit === 'pages' ? 'Page' : 'Chapitre'),
		coverMine: 'Ma photo',
		coverEdition: 'Celle de l’édition',
		coverWork: 'Celle de l’œuvre',
		chaptersOnline: (n) => `${n}, trouvés en ligne`,
		chaptersEpub: (n) => `${n}, de mon EPUB`,
		fromEpub: 'Depuis un EPUB',
		anyCopy: 'Choisir',
		editPlace: (title) => `Modifier la page de ${title}`,
		marker: (unit, n) => (unit === 'pages' ? `p. ${n}` : `ch. ${n}`),
		chapter: (n) => `Chapitre ${n}`,
		chaptersTitle: 'Chapitres',
		readUpTo: (n, title) => `Lu jusqu’au chapitre ${n}, ${title}`,
		addEpub: 'Récupérer les chapitres de mon EPUB',
		changeEpub: 'Chapitres de mon EPUB (changer)',
		epubUnreadable: 'Pas de table des matières lisible dans ce fichier',
		inSeries: (series, n) => `${series}, tome ${n}`,
		setChapters: 'Indiquer le nombre de chapitres',
		suggested: (n, from) =>
			from === 'members' ? `${n}, comme la plupart des lecteurs` : `${n}, d’après ton édition`,
		byChapter: 'Suivre par chapitre',
		byPage: 'Suivre par page',
		chaptersField: 'Chapitres dans ce livre',
		chaptersHelp: 'Laisse vide si tu ne sais pas encore.',
		becomes: (unit, n) =>
			`Ta progression devient ${unit === 'chapters' ? 'le chapitre' : 'la page'} ${n}.`,
		restarts: 'Ta progression repart de 0.',
		editionsTitle: 'Quelle édition lis-tu ?',
		editionsFilter: (n) => (n === 1 ? 'Chercher l’édition' : `Chercher parmi ${n} éditions`),
		yourEdition: 'Votre édition',
		noEdition: 'Ne pas préciser d’édition',
		unknownLanguage: 'Langue inconnue',
		editionCount: (n) => (n === 1 ? '1 édition' : `${n} éditions`),
		chapters: (n) => (n === 1 ? '1 chapitre' : `${n} chapitres`),
		anyEdition: 'N’importe quelle édition',
		anyEditionHelp: 'La couverture et le nombre de pages de l’œuvre',
		pages: (n) => `${n} p.`,
		loading: 'Chargement des éditions…',
		noEditions: 'Aucun catalogue ne liste d’édition de ce livre.',
		editionsFailed: 'Les éditions n’ont pas pu être chargées, réessaie plus tard.',
		progressMoves: (from, to) => `Ta progression passe de la page ${from} à la page ${to}.`,
		confirm: 'La choisir',
		addPhoto: 'Mettre ma photo',
		changePhoto: 'Changer ma photo',
		removePhoto: 'La retirer',
		failed: 'Ça n’a pas marché, réessaie'
	},
	progressSheet: {
		title: (type: string) =>
			({ book: 'Page atteinte', manga: 'Chapitre atteint' })[type] ?? 'Épisode atteint',
		unit: (type: string) => ({ book: 'Page', manga: 'Chapitre' })[type] ?? 'Épisode',
		mode: 'Saisir un numéro ou un pourcentage',
		equals: (type: string, n: number) =>
			`${{ book: 'page', manga: 'chapitre' }[type] ?? 'épisode'} ${n}`,
		add: (type: string, n: number) =>
			`+${n} ${{ book: 'pages', manga: 'chapitres' }[type] ?? 'épisodes'}`,
		finished: (read: boolean) => (read ? 'Lecture terminée' : 'Terminé'),
		confirmFinished: 'Oui, terminé',
		openLabel: (title: string) => `Saisir la progression de ${title}`
	},
	rate: {
		done: (read: boolean): string => (read ? 'Lecture terminée' : 'Visionnage terminé'),
		cta: 'Noter',
		episodeSeen: 'Épisode vu',
		episodeTitle: (label) => `Ton avis sur ${label} ?`,
		dismiss: 'Pas maintenant',
		title: (read: boolean) => (read ? 'Terminé ! Ta lecture ?' : 'Terminé ! Ton avis ?'),
		review: 'Un mot dessus ? (facultatif, une critique que les autres membres peuvent lire)',
		later: 'Plus tard',
		failed: 'La note n’a pas pu être enregistrée.',
		editTitle: 'Ma note et ma critique',
		reviewEdit: 'Ma critique (facultative, lisible par les autres membres)'
	},
	seenWhen: {
		title: (n) => (n ? `Quand as-tu vu ces ${n} épisodes ?` : 'Quand l’as-tu vu ?'),
		before: 'Avant aujourd’hui',
		beforeHint: 'Je rattrape mon retard : sans date, mes stats du jour restent justes',
		now: 'À l’instant',
		nowHint: 'Compté aujourd’hui dans mes stats et mon historique'
	},
	completion: {
		title: (read: boolean) => (read ? 'Lu quand ?' : 'Vu quand ?'),
		today: 'Aujourd’hui',
		yesterday: 'Hier',
		atRelease: 'À sa sortie',
		day: 'Un jour précis',
		month: 'Un mois',
		year: 'Une année',
		unknown: 'Je ne sais plus',
		set: 'Valider',
		other: 'Ou une autre date',
		noDate: 'Sans date',
		more: 'Autre…',
		assumed: (choice, read) =>
			`${read ? 'Lu' : 'Vu'} ${choice === 'today' ? 'aujourd’hui' : 'sans date'}`,
		precision: 'Précision',
		precisions: { day: 'Jour', month: 'Mois', year: 'Année' },
		unknownDate: 'date inconnue',
		failed: 'Impossible de changer la date',
		label: (
			precision: 'day' | 'month' | 'year' | 'release' | 'unknown',
			date: string,
			read: boolean
		) => {
			const verb = read ? 'Lu' : 'Vu';
			if (precision === 'unknown') return `${verb} (date inconnue)`;
			if (precision === 'release') return `${verb} à sa sortie (${date})`;
			return precision === 'day' ? `${verb} le ${date}` : `${verb} en ${date}`;
		}
	},
	views: {
		title: (read: boolean) => (read ? 'Mes lectures' : 'Mes visionnages'),
		count: (n: number, read: boolean) => `${read ? 'Lu' : 'Vu'} ${n} fois`,
		inProgress: (read: boolean) => (read ? 'Lecture en cours' : 'Visionnage en cours'),
		since: (date: string) => `depuis le ${date}`,
		undated: (n: number) => `+${n} sans date`,
		change: 'Changer la date',
		remove: 'Retirer',
		add: (read: boolean) => (read ? 'Je l’ai relu' : 'Je l’ai revu'),
		addTitle: (read: boolean) => (read ? 'Relu quand ?' : 'Revu quand ?'),
		times: (n: number) => `${n} fois`,
		before: (n: number, read: boolean) => `${read ? 'Lu' : 'Vu'} ${n} fois avant`,
		addedOn: (date: string) => `Ajouté le ${date}`,
		addBefore: (read: boolean) => (read ? 'Je l’ai déjà lu avant' : 'Je l’ai déjà vu avant'),
		edition: (count: string, catalogue: number) =>
			`${count} dans mon édition (catalogue : ${catalogue})`,
		changeStarted: 'Changer la date de début',
		failed: 'Ça n’a pas marché, réessaie'
	},
	error: {
		notFoundTitle: 'Introuvable',
		errorTitle: 'Erreur',
		oops: 'Oups',
		status: (n) => `Erreur ${n}`,
		notFound: 'Cette page n’existe pas ou a été déplacée.',
		server: 'Une erreur est survenue de notre côté. Réessaie dans un instant.',
		home: 'Retour à l’accueil'
	},
	theme: { label: 'Basculer entre thème clair et sombre', title: 'Thème clair ou sombre' },
	social: { continueWith: (provider) => `Continuer avec ${provider}` },
	startHere: {
		text: 'Cherche une œuvre pour l’ajouter, ou récupère ta bibliothèque depuis AniList, MyAnimeList, Trakt, TV Time ou Goodreads.',
		search: 'Chercher une œuvre',
		import: 'Importer ma bibliothèque',
		importFrom: 'Importer depuis Letterboxd, MAL, AniList…',
		trending: 'Voir les tendances',
		quickStart: 'Démarrage rapide'
	},
	quickStart: {
		pick: 'Qu’est-ce que tu suis ?',
		pickText:
			'Choisis un ou plusieurs types : on ne te montrera que ceux-là. Sans choix, tout y passe.',
		go: 'Commencer',
		title: 'Démarrage rapide',
		step: (n, of) => `${n} sur ${of}`,
		tap: (kinds) => `Touche ce que tu as ${{ seen: 'vu', read: 'lu', both: 'vu ou lu' }[kinds]}`,
		moreOf: (types) => `Plus ${/^[aeiou]/i.test(types) ? 'd’' : 'de '}${types.toLowerCase()}`,
		allShown: (types) => `Plus rien à proposer côté ${types.toLowerCase()}.`,
		skipStep: 'Passer',
		rateMine: (n) => (n === 1 ? 'Noter cette œuvre' : `Noter mes ${n} œuvres`),
		rateTitle: 'Note ce que tu connais',
		yourRating: (read) => `${read ? 'Lu' : 'Vu'}. Ta note ?`,
		noRating: 'Sans note',
		skipRatings: 'Passer les notes',
		next: 'Suivant',
		undo: 'Annuler',
		back: 'Retour',
		intro: 'Ou glisse : → vu, ← pas pour moi, ↑ envie, ↓ en cours.',
		seen: 'Vu',
		read: 'Lu',
		notSeen: 'Pas pour moi',
		want: 'Envie',
		current: 'En cours',
		added: (n) => `${n} ${n > 1 ? 'ajoutées' : 'ajoutée'}`,
		done: 'Finir',
		importInstead: 'Importer plutôt',
		end: 'C’est tout pour le moment',
		endText: 'Ta bibliothèque est prête. Retrouve-la quand tu veux dans l’onglet Bibliothèque.',
		loading: 'On cherche d’autres œuvres…',
		failed: (title) => `${title} : l’enregistrement a échoué.`
	},
	empty: {
		calendarTitle: 'Rien à venir',
		addAiring: 'Ajouter une série en cours',
		listsTitle: 'Pas encore de liste',
		listsText: 'Rassemble des œuvres par thème, humeur ou classement, puis partage-les.',
		createList: 'Créer une liste',
		activityTitle: 'Ton fil est calme',
		activityText: 'Suis des membres pour voir ce qu’ils commencent, terminent et notent.',
		findMembers: 'Trouver des membres',
		suggested: 'Membres actifs',
		statsTitle: 'Pas encore de statistiques'
	},
	histogram: {
		range: (from, to) => `${from} à ${to}`,
		bar: (n, range) => `${n} ${s(n, 'note', 'notes')} de ${range}`
	},
	browse: {
		prev: (title) => `Œuvre précédente : ${title}`,
		next: (title) => `Œuvre suivante : ${title}`,
		loading: 'Chargement de l’œuvre…'
	},
	stars: {
		group: 'Note en étoiles',
		half: (n) => `${String(n).replace('.', ',')} ${n >= 2 ? 'étoiles' : 'étoile'} sur 5`
	},
	offline: {
		pending: 'Pas encore synchronisé',
		refused: (n: number) =>
			n === 1
				? "Un changement fait hors ligne n'a pas pu être enregistré"
				: `${n} changements faits hors ligne n'ont pas pu être enregistrés`
	},
	tonight: {
		side: 'À voir ou à lire',
		watch: 'À voir',
		read: 'À lire',
		pages: (n) => `${n} ${s(n, 'page', 'pages')}`,
		chapters: (n) => `${n} ${s(n, 'chapitre', 'chapitres')}`,
		other: 'Autre idée',
		title: 'Ce soir',
		time: 'Temps disponible',
		minutes: (n: number) => (n === 30 ? '30 min' : n === 60 ? '1 h' : '2 h et +'),
		episodes: (n: number) => (n === 1 ? '1 épisode' : `${n} épisodes`),
		movie: 'Film',
		duration: (min: number) =>
			min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ''}`,
		plusOne: '+1',
		plusOneLabel: (title: string) => `+1 épisode pour ${title}`,
		start: 'Commencer',
		startLabel: (title: string) => `Commencer ${title}`,
		seen: 'Vu',
		seenLabel: (title: string) => `Marquer ${title} comme vu`,
		nothing: 'Rien dans ta bibliothèque ne tient dans ce temps-là.',
		failed: "Impossible d'enregistrer, réessaie"
	},
	celebrate: {
		completed: (title: string) => `Terminé : ${title}`,
		streak: (n: number) => `Série de ${n} jours !`,
		goal: (type: string) => `Objectif de l'année atteint : ${type}`
	},
	palette: {
		title: 'Palette de commandes',
		placeholder: 'Chercher une œuvre, une page, une action…',
		hint: 'Ctrl+K',
		actions: 'Actions',
		works: 'Œuvres',
		pages: 'Pages',
		searchPage: 'Recherche',
		plusOne: (title: string) => `+1 ${title}`,
		complete: (title: string) => `Marquer ${title} comme terminé`,
		searchFor: (q: string) => `Chercher « ${q} »`,
		empty: 'Rien trouvé',
		failed: "L'action n'a pas abouti, réessaie"
	},
	searchBox: {
		placeholder: 'Film, série, anime, manga, livre…',
		shortcut: 'Raccourci : /',
		suggestions: 'Suggestions',
		everywhere: (q, type) =>
			type ? `Chercher « ${q} » dans ${type}` : `Chercher « ${q} » partout`,
		looking: 'Recherche…',
		coming: 'Livres et anime arrivent…',
		recent: 'Recherches récentes',
		forget: (q) => `Retirer « ${q} » des recherches récentes`,
		clear: 'Tout effacer',
		types: 'Chercher dans'
	},
	entryMenu: {
		lists: 'Ajouter à une liste',
		listsLoading: 'Chargement de tes listes…',
		newList: 'Nouvelle liste',
		createList: 'Créer',
		label: (title) => `Statut de ${title}`,
		confirm: 'Marquer comme terminé ?',
		back: 'Retour',
		complete: 'Terminer',
		open: 'Ouvrir la fiche',
		notInterested: 'Ne plus m’intéresser',
		interested: 'M’intéresse à nouveau',
		notForMe: 'Pas pour moi',
		forSuggestions: 'Le suggérer à nouveau',
		add: 'Ajouter à la bibliothèque comme',
		signIn: 'Se connecter pour suivre'
	},
	unitOne: { movie: null, tv: 'Épisode', anime: 'Épisode', manga: 'Chapitre', book: 'Page' },
	quickAdd: {
		title: 'Ajouter une œuvre',
		add: 'Ajouter',
		placeholder: 'Quelle œuvre veux-tu ajouter ?',
		type: 'Type d’œuvre',
		all: 'Tout',
		nothing: (q) => `Rien trouvé pour « ${q} ».`,
		fullSearch: 'Ouvrir la recherche complète',
		searching: 'Recherche…',
		remote: 'Recherche chez TMDB, AniList et Open Library…',
		hint: 'Tape le titre d’un film, d’une série, d’un anime, d’un manga ou d’un livre.',
		notFound: 'Pas trouvé ?',
		results: 'Résultats',
		count: (n) => `${n} ${s(n, 'résultat', 'résultats')}`,
		inLibrary: 'Dans ta bibliothèque',
		inLibraryShort: 'Dans ta biblio',
		status: 'Statut',
		progress: 'Progression',
		prevUnit: (unit) => `${unit} précédent`,
		nextUnit: (unit) => `${unit} suivant`,
		myRating: 'Ma note',
		view: 'Voir la fiche',
		adding: 'Ajout…',
		addToLibrary: 'Ajouter à ma bibliothèque',
		pick: 'Choisis une œuvre à gauche pour la voir ici et l’ajouter.',
		addFailed: 'L’ajout a échoué, réessaie.',
		failed: 'Échec, réessaie.'
	},
	people: {
		role: {
			director: 'Réalisation',
			creator: 'Création',
			author: 'Auteur',
			story: 'Scénario',
			art: 'Dessin',
			writer: 'Écriture',
			music: 'Musique',
			cast: 'Interprétation',
			voice: 'Doublage',
			self: 'Apparitions'
		},
		born: (date) => `Naissance : ${date}`,
		works: (n) => (n === 1 ? '1 œuvre' : `${n} œuvres`),
		empty: 'Aucune œuvre trouvée pour cette personne.',
		openPerson: (name) => `Voir les œuvres de ${name}`,
		guest: 'Invité'
	},
	nav: {
		home: 'Accueil',
		library: 'Bibliothèque',
		lists: 'Listes',
		calendar: 'Calendrier',
		activity: 'Activité',
		stats: 'Statistiques',
		history: 'Historique',
		import: 'Importer',
		integrations: 'Intégrations',
		settings: 'Paramètres',
		main: 'Navigation principale',
		openSearch: 'Ouvrir la recherche',
		account: 'Mon compte',
		profile: 'Voir mon profil',
		signOut: 'Se déconnecter',
		signIn: 'Se connecter',
		data: 'Données : TMDB, AniList, Open Library et BnF ·',
		sources: 'Sources et confidentialité'
	},
	authLayout: { tagline: 'Films, séries, anime, mangas et livres. Une seule bibliothèque.' },
	login: {
		title: 'Connexion',
		needAccount:
			'Connecte-toi ou crée un compte gratuit pour suivre tes films, séries et lectures.',
		email: 'E-mail',
		password: 'Mot de passe',
		forgot: 'Mot de passe oublié ?',
		changed: 'Mot de passe changé. Connecte-toi avec le nouveau.',
		noAccount: 'Pas encore de compte ?',
		signUp: 'S’inscrire'
	},
	signup: {
		title: 'Inscription',
		username: 'Pseudo',
		usernameHint: 'Lettres, chiffres et _ seulement, 3 au minimum.',
		usernameFree: 'Disponible.',
		usernameTaken: 'Ce pseudo est déjà pris.',
		password: 'Mot de passe',
		passwordHint: '8 caractères minimum',
		showPassword: 'Afficher le mot de passe',
		hidePassword: 'Masquer le mot de passe',
		submit: 'Créer mon compte',
		already: 'Déjà inscrit ?'
	},
	forgot: {
		title: 'Mot de passe oublié',
		sent: 'Si un compte existe avec cette adresse, un e-mail vient de partir avec un lien pour choisir un nouveau mot de passe. Il est valable une heure.',
		intro:
			'Indique l’adresse de ton compte : on t’envoie un lien pour choisir un nouveau mot de passe.',
		submit: 'Envoyer le lien',
		back: 'Retour à la connexion'
	},
	reset: {
		title: 'Nouveau mot de passe',
		mismatch: 'Les deux mots de passe ne correspondent pas.',
		invalid: 'Ce lien n’est plus valable : il a peut-être expiré ou déjà servi.',
		newLink: 'Demander un nouveau lien',
		confirm: 'Confirmer',
		submit: 'Changer le mot de passe',
		sessions: 'Tes autres sessions seront déconnectées.'
	},
	errors: {
		eventNotFound: 'Activité introuvable',
		entryNotFound: 'Entrée introuvable',
		workNotFound: 'Œuvre introuvable',
		episodeNotFound: 'Épisode introuvable',
		seasonNotFound: 'Saison introuvable',
		profileNotFound: 'Profil introuvable',
		pageNotFound: 'Page introuvable',
		listNotFound: 'Liste introuvable',
		invalidWork: 'Œuvre invalide',
		invalidStatus: 'Statut invalide.',
		invalidProgress: 'Progression invalide.',
		invalidSubscription: 'Abonnement invalide.',
		traktLink: 'Lien de connexion Trakt invalide.',
		personNotFound: 'Personne introuvable',
		personUnavailable: 'Cette page n’a pas pu être chargée. Réessayez dans un instant.'
	},
	home: {
		justDone: (type, n) =>
			type === 'manga' || type === 'book'
				? `${n} ${s(n, 'chapitre lu', 'chapitres lus')}`
				: `${n} ${s(n, 'épisode vu', 'épisodes vus')}`,
		next: 'Prochain :',
		undoLabel: (title) => `Annuler le dernier +1 sur ${title}`,
		today: 'Aujourd’hui',
		tomorrow: 'Demain',
		inDays: (n) => `Dans ${n} j`,
		episodeRange: (first, last) => `${first} à ${last}`,
		pitches: [
			{
				title: 'Une progression, cinq formats',
				text: 'Épisodes, chapitres, pages : un +1 suffit, le statut et les dates suivent tout seuls.'
			},
			{
				title: 'Ce qui sort, au bon moment',
				text: 'Le calendrier réunit les prochains épisodes de tout ce que tu suis.'
			},
			{
				title: 'Arrive avec ton historique',
				text: 'Importe ta bibliothèque en quelques clics, et Jellyfin coche les épisodes pour toi.'
			}
		],
		completeJump(type, first, total) {
			const unit = { tv: 'épisode', anime: 'épisode', manga: 'chapitre', book: 'page' }[type];
			const seen = { tv: 'vu', anime: 'vu', manga: 'lu', book: 'lue' }[type];
			const feminine = type === 'book';
			if (first === total) {
				const the = { tv: 'L’', anime: 'L’', manga: 'Le ', book: 'La ' }[type];
				return `${the}${unit} ${total} sera compté${feminine ? 'e' : ''} comme ${seen}.`;
			}
			return `Les ${unit}s ${first} à ${total} seront compté${feminine ? 'es' : 's'} comme ${seen}s.`;
		},
		statusFailed: 'Le statut n’a pas pu être changé.',
		types: 'Types suivis',
		hero: 'Tout ce que tu regardes et lis,',
		heroAccent: 'au même endroit.',
		intro:
			'Note tes films, avance d’un épisode ou d’un chapitre en un geste, et vois ce qui sort cette semaine pour tout ce que tu suis.',
		explore: 'Explorer sans compte',
		importFrom:
			'Importe ta bibliothèque depuis Letterboxd, TV Time, MyAnimeList, AniList, Trakt ou Goodreads.',
		recapOut: 'C’est sorti',
		recapSoon: 'Bientôt',
		recapTitle: (year) => `Ton Récap ${year}`,
		recapDiscover: 'Découvrir ton année',
		recapIn: (days, release) => `Dans ${days} jours, le ${release}`,
		resume: 'Reprendre',
		newEpisodes: (n) => `${n} à voir`,
		newEpisodesLabel: (n) =>
			`${n} épisode${n > 1 ? 's' : ''} déjà sorti${n > 1 ? 's' : ''}, à voir`,
		upToDate: 'À jour',
		nextSeason: (n: number, date: string | null) =>
			date ? `Saison ${n} le ${date}` : `Saison ${n} annoncée`,
		changeStatus: (title) => `Changer le statut de ${title}`,
		progressSeason: (title, season) => `Progression de ${title}, saison ${season}`,
		progress: (title) => `Progression de ${title}`,
		ep: 'Ép.',
		progressFailed: 'La progression n’a pas pu être enregistrée.',
		plusOne: (unit, title) => `+1 ${unit.toLowerCase()} pour ${title}`,
		nothing: 'Rien en cours pour l’instant',
		seePlanned: 'Choisir une œuvre prévue',
		trending: 'Tendances de la semaine',
		trendingType: 'Type de tendances',
		trendingLoading: 'Chargement des tendances',
		trendingLabel: (type) => `Tendances : ${type}`,
		trendingDown: 'Tendances indisponibles pour le moment.',
		discover: 'Découvertes pour toi',
		discoverLoading: 'Chargement des découvertes',
		becauseYou: (title, read) => `Parce que tu as ${read ? 'lu' : 'vu'} ${title}`,
		continueSaga: 'Continuer la saga',
		sagaLoading: 'Chargement de la suite',
		planned: 'Ta liste à voir',
		plannedSince: (date) => `Prévu depuis ${date}`,
		comingSoon: 'Bientôt',
		comingSoonLoading: 'Chargement des sorties à venir',
		announced: 'Annoncé',
		releaseIn: (n) => `Dans ${n} ${n === 1 ? 'jour' : 'jours'}`,
		sequelOf: (title) => `Après ${title}`,
		by: (name) => `Par ${name}`,
		popular: 'Populaire sur Vulu',
		members: (n) => `${n} ${s(n, 'membre', 'membres')} cette semaine`,
		week: 'Cette semaine',
		allCalendar: 'Tout le calendrier',
		episodes: (n) => `${n} épisodes`,
		seen: 'vus',
		following: 'Tes abonnements',
		allActivity: 'Toute l’activité',
		noActivity:
			'Pas encore d’activité. Cherche des membres depuis la barre de recherche et abonne-toi pour voir ce qu’ils regardent et lisent.'
	},
	feed: {
		react: 'Réagir',
		reactWith: (emoji) => `Réagir avec ${emoji}`,
		reaction: (emoji, n) => `${emoji} ${n} : appuie pour réagir ou retirer ta réaction`,
		comment: 'Commenter',
		comments: (n) => `${n} ${s(n, 'commentaire', 'commentaires')}`,
		placeholder: 'Ajouter un commentaire…',
		send: 'Envoyer',
		deleteComment: 'Supprimer le commentaire',
		commentInvalid: 'Un commentaire fait de 1 à 500 caractères.'
	},
	history: {
		intro: 'Tout ce que tu as vu et lu, du plus récent au plus ancien.',
		today: 'Aujourd’hui',
		yesterday: 'Hier',
		unknownDate: 'Date inconnue',
		search: 'Chercher un titre',
		filters: 'Filtrer l’historique',
		hideImports: 'Masquer les imports',
		showImports: 'Afficher les imports',
		imported: 'importé',
		rewatch: (n, read) => `${read ? 'Relecture' : 'Revisionnage'} n° ${n}`,
		more: 'Plus ancien',
		menu: 'Options de cette ligne',
		delete: 'Supprimer',
		deleted: 'Supprimé de ton historique',
		undo: 'Annuler',
		changeDate: 'Changer la date',
		cancel: 'Annuler',
		failed: 'L’historique n’a pas pu être modifié, réessaie',
		emptyTitle: 'Rien de vu pour l’instant',
		emptyText: 'Les épisodes, chapitres et œuvres que tu termines s’affichent ici, jour par jour.',
		nothingFound: 'Rien ne correspond à ces filtres.'
	},
	activity: {
		more: 'Voir plus',
		empty:
			'Rien ici pour l’instant. Cherche des membres depuis la barre de recherche et abonne-toi pour voir ce qu’ils regardent et lisent.'
	},
	calendar: {
		late: 'Sortis cette semaine, pas encore vus',
		seen: 'Vu',
		markSeen: (title, episode) => `Marquer ${title} ${episode} comme vu`,
		nothingAhead: (days) => `Rien de prévu dans les ${days} prochains jours.`,
		days: 'Jours avec des sorties',
		intro: 'Prochains épisodes et films que tu suis · heure de Paris',
		view: 'Affichage',
		list: 'Liste',
		month: 'Mois',
		empty: (days) =>
			`Rien de prévu sur ${days} jours. Ajoute des séries en cours de diffusion ou des films à venir à ta bibliothèque : leurs sorties apparaîtront ici.`,
		prev: 'Mois précédent',
		next: 'Mois suivant',
		weekdays: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'],
		day: (label, n) => `${label}, ${n ? `${n} ${s(n, 'sortie', 'sorties')}` : 'aucune sortie'}`,
		nothing: 'Rien de prévu ce jour-là.',
		publicIntro: 'Cette semaine sur Vulu : sorties des œuvres les plus suivies · heure de Paris',
		publicEmpty: 'Aucune sortie des œuvres les plus suivies cette semaine.'
	},
	rateAll: {
		title: 'Noter tes œuvres terminées',
		start: 'Noter à la suite',
		stop: 'Arrêter',
		skip: 'Passer',
		previous: 'Précédente',
		progress: (n, total) => `${n} sur ${total}`,
		finished: (n) => `${n} ${s(n, 'œuvre notée', 'œuvres notées')}`,
		nothing: 'Toutes tes œuvres terminées ont une note.',
		more: 'Œuvres suivantes',
		failed: 'La note n’a pas pu être enregistrée, réessaie'
	},
	dateAll: {
		title: 'Dater tes œuvres terminées',
		intro:
			'Un mois ou une année suffit : elles comptent alors dans les statistiques de la période.',
		choose: 'Choisir une date',
		more: 'Œuvres suivantes',
		nothing: 'Toutes tes œuvres terminées ont une date.'
	},
	library: {
		views: 'Vues enregistrées',
		saveView: 'Enregistrer ce filtre',
		saveViewHint: 'Il apparaîtra en premier parmi les filtres.',
		viewName: 'Nom, par exemple « Livres courts à lire »',
		saveViewAction: 'Enregistrer',
		deleteView: 'Supprimer cette vue',
		deleteViewNamed: (name) => `Supprimer la vue « ${name} »`,
		viewFailed: 'La vue n’a pas pu être enregistrée (12 au maximum).',
		unrated: 'Sans note',
		more: 'Charger la suite',
		loadingMore: 'Chargement…',
		moreFailed: 'La bibliothèque n’a pas pu être lue, réessaie',
		byType: 'Filtrer par type',
		all: 'Tous',
		favorites: 'Favoris',
		notInterested: 'Plus intéressé',
		notInterestedHint:
			'Ses nouveaux épisodes restent hors de ton calendrier et de tes notifications',
		favorite: 'Favori',
		tools: 'Rechercher, filtrer et trier',
		genre: 'Genre',
		anyGenre: 'Tous les genres',
		length: 'Durée',
		anyLength: 'Toutes les durées',
		lengths: {
			short: 'Moins de 30 min',
			medium: '30 min à 1 h',
			long: '1 h à 2 h',
			longer: '2 h ou plus'
		},
		decade: 'Années',
		anyDecade: 'Toutes les années',
		decades: (d) => `Années ${d}`,
		byStatus: 'Filtrer par statut',
		allStatuses: 'Tous les statuts',
		search: 'Chercher dans ma bibliothèque',
		sortBy: 'Trier par',
		sorts: {
			updated: 'Activité récente',
			seen: 'Vu / lu récemment',
			added: 'Date d’ajout',
			title: 'Titre',
			score: 'Note'
		},
		plusOne: (title) => `+1 pour ${title}`,
		pages: 'Pages',
		prev: 'Précédent',
		next: 'Suivant',
		page: (n, of) => `Page ${n} sur ${of}`,
		noMatch: 'Aucune œuvre ne correspond.',
		empty: 'Ta bibliothèque est vide',
		view: 'Affichage',
		grid: 'Affiches',
		list: 'Liste',
		select: 'Sélectionner',
		selectWork: (title) => `Sélectionner ${title}`,
		selected: (n) => `${n} ${n > 1 ? 'sélectionnées' : 'sélectionnée'}`,
		selectAll: (n) => `Tout sélectionner (${n})`,
		setStatus: 'Changer le statut',
		addToList: 'Ajouter à une liste',
		apply: 'Appliquer',
		bulkFailed: 'La modification a échoué, réessaie.',
		lastActivity: (date) => `Dernière activité le ${date}`
	},
	prompt: {
		profile: (name) => `Compare tes goûts avec ceux de ${name}`,
		profileText:
			'Suis tes films, séries, animes, mangas et livres sur Vulu, puis découvre à quel point vos goûts se rapprochent.',
		list: 'Fais-en ta liste',
		listText:
			'Crée un compte gratuit pour la copier dans tes listes et suivre ce que tu regardes et lis.',
		compat: (name) => `Et toi, à quel point es-tu proche de ${name} ?`,
		compatText: 'Crée un compte gratuit, note quelques œuvres et découvre-le.',
		signIn: 'J’ai déjà un compte',
		library: 'Toute ta bibliothèque au même endroit',
		libraryText:
			'Films, séries, anime, mangas et livres : suis ta progression, note ce que tu termines et vois ce qui arrive. Ramène ton historique de Letterboxd, TV Time, MyAnimeList, Goodreads ou Trakt.',
		lists: 'Crée tes propres listes',
		listsText:
			'Rassemble des œuvres par thème, humeur ou classement, partage-les et copie celles qui te plaisent.',
		calendar: 'Ton propre calendrier',
		calendarText:
			'Suis des séries et des anime : leurs prochains épisodes arrivent ici, avec un rappel le jour de la sortie.'
	},
	lists: {
		rankOf: (title) => `Rang de ${title}`,
		drag: 'Glisse pour réordonner',
		moveFailed: 'L’ordre n’a pas pu être enregistré, réessaie',
		ranked: 'Classée',
		rankedHelp: 'numérotée dans l’ordre de la liste, comme un top 10',
		moveUp: (title: string) => `Monter ${title}`,
		moveDown: (title: string) => `Descendre ${title}`,
		copy: 'Copier dans mes listes',
		like: 'J’aime',
		liked: 'Aimée',
		likes: (n) => `${n} ${s(n, 'j’aime', 'j’aime')}`,
		popular: 'Listes populaires',
		recent: 'Listes récentes',
		nameRequired: 'Donne un nom à la liste.',
		nameTooLong: (n) => `Le nom fait au plus ${n} caractères.`,
		descriptionTooLong: (n) => `La description fait au plus ${n} caractères.`,
		mine: 'Mes listes',
		new: 'Nouvelle liste',
		namePlaceholder: 'Ex. : Mes films d’horreur préférés',
		name: 'Nom de la liste',
		descriptionPlaceholder: 'Description (facultative)',
		description: 'Description',
		public: 'Visible sur mon profil',
		create: 'Créer',
		none: 'Pas encore de liste. Crée-en une ici, puis ajoute des œuvres depuis leur fiche.',
		by: (name) => `Liste de ${name}`,
		of: 'Liste de',
		onProfile: 'visible sur ton profil',
		edit: 'Modifier',
		confirmDelete: 'Supprimer la liste ? Les œuvres restent dans ta bibliothèque.',
		addPlaceholder: 'Ajouter une œuvre : film, série, anime, manga, livre…',
		addLabel: 'Chercher une œuvre à ajouter',
		search: 'Chercher',
		inList: 'Dans la liste',
		addWork: (title) => `Ajouter ${title}`,
		notInCatalogue: 'Rien dans le catalogue Vulu pour l’instant.',
		searchProviders: 'Chercher chez TMDB, AniList et Open Library',
		thenAdd: ', puis ajoute l’œuvre depuis sa fiche.',
		sort: 'Trier',
		sorts: {
			position: 'Ordre de la liste',
			recent: 'Ajout récent',
			title: 'Titre',
			year: 'Date de sortie',
			score: 'Ma note'
		},
		remove: 'Retirer',
		removeWork: (title) => `Retirer ${title} de la liste`,
		emptyOwner:
			'Liste vide. Cherche une œuvre ci-dessus, ou ajoute-la depuis sa fiche (« Mes listes »).',
		empty: 'Cette liste est vide.'
	},
	cards: {
		now: 'En cours en ce moment',
		nothingNow: 'Rien en cours pour le moment',
		completed: (type, n) =>
			`${{ movie: 'film', tv: 'série', anime: 'anime', manga: 'manga', book: 'livre' }[type]}${n > 1 && type !== 'anime' ? 's' : ''} ${type === 'tv' ? 'terminée' : 'terminé'}${n > 1 ? 's' : ''}`,
		followers: (n) => s(n, 'abonné', 'abonnés'),
		list: 'LISTE',
		listBy: (owner, n) => `par @${owner} · ${n} ${s(n, 'œuvre', 'œuvres')}`,
		ratings: (n) => `${n} ${s(n, 'note', 'notes')} sur Vulu`,
		notEnough: 'Pas encore assez d’œuvres en commun',
		compatible: 'compatibles',
		soon: 'Bientôt sur Vulu',
		recap: 'Récap',
		on: (date) => `Le ${date}`,
		verdict: 'VERDICT',
		verdictLine: (title) => `Verdict : ${title}`,
		fiveStars: (n) => `${n} notées 5/5`,
		recapYear: (year) => `Récap ${year}`,
		hours: 'heures',
		top: (n) => `Top ${n}`,
		wants: (read) => (read ? 'veut lire' : 'veut voir'),
		doing: (read) => (read ? 'lit' : 'regarde')
	},
	compat: {
		verdicts: [
			'Âmes sœurs culturelles',
			'Sur la même longueur d’onde',
			'Des goûts qui se croisent',
			'Ça va débattre',
			'Tout vous oppose'
		],
		with: (name) => `Compatibilité avec ${name}`,
		summary: (percent, shared, verdict) =>
			`${percent} % compatibles sur ${shared} œuvres notées en commun. ${verdict}.`,
		invite: (name) =>
			`Compare tes goûts en films, séries, anime, mangas et livres avec ${name} sur Vulu.`,
		you: 'Toi',
		teaser: (name) =>
			`À quel point tes goûts collent-ils à ceux de ${name} ? Crée ton compte, note quelques œuvres et découvre-le.`,
		self: 'C’est toi ! Compare-toi plutôt avec quelqu’un d’autre.',
		tooFew: (n) =>
			`${n} ${s(n, 'œuvre notée', 'œuvres notées')} par vous deux : il en faut au moins 3.`,
		over: (n) => `Sur ${n} œuvres notées par vous deux`,
		profileOf: (name) => `Profil de ${name}`,
		loved: 'Vous avez adoré tous les deux',
		clashes: 'Là où ça coince',
		scoreOf: (name, score) => `${name} : ★ ${score}`
	},
	recap: {
		personalities: {
			movie: { title: 'Cinéphile', text: 'La salle obscure, c’est ta deuxième maison.' },
			tv: { title: 'Binge-watcher', text: 'Encore un épisode… et puis un autre.' },
			anime: { title: 'Otaku assumé', text: 'Les openings, tu les connais par cœur.' },
			manga: { title: 'Dévoreur de mangas', text: 'Un tome n’attend jamais longtemps.' },
			book: { title: 'Rat de bibliothèque', text: 'Ta pile à lire ne fait pas peur.' },
			night: { title: 'Oiseau de nuit', text: 'Tu vis quand les autres dorment.' },
			all: { title: 'Touche-à-tout', text: 'Tu ne choisis pas : tu prends tout.' }
		}
	},
	bell: {
		title: 'Notifications',
		count: (n) => `Notifications, ${n} ${s(n, 'nouvelle', 'nouvelles')}`,
		fresh: 'Nouveau',
		empty:
			'Rien pour l’instant. Les nouveaux abonnés, commentaires, réactions et j’aime apparaîtront ici.',
		find: 'Voir le fil d’activité',
		did: (kind, n) =>
			({
				follow: n === 1 ? 'te suit' : 'te suivent',
				comment: n === 1 ? 'a commenté ton activité sur' : 'ont commenté ton activité sur',
				reaction: n === 1 ? 'a réagi à ton activité sur' : 'ont réagi à ton activité sur',
				list_like: n === 1 ? 'aime ta liste' : 'aiment ta liste',
				review_like: n === 1 ? 'aime ton avis sur' : 'aiment ton avis sur'
			})[kind],
		settings: 'Ce que font les autres',
		settingsHelp: 'Affiché sous la cloche, jamais envoyé par e-mail.',
		kinds: {
			follow: 'Nouveaux abonnés',
			comment: 'Commentaires sur mon activité',
			reaction: 'Réactions à mon activité',
			list_like: 'J’aime sur mes listes',
			review_like: 'J’aime sur mes avis'
		}
	},
	ical: {
		name: 'Sorties Vulu',
		title: 'Dans ton agenda',
		help: 'Une adresse privée que Google Agenda, le Calendrier d’Apple ou une autre appli peut suivre : tes sorties y apparaissent et restent à jour.',
		link: 'Ajouter à mon agenda',
		address: 'Adresse de ton calendrier',
		copy: 'Copier l’adresse',
		copied: 'Copiée',
		open: 'Ouvrir dans mon appli d’agenda',
		google: 'Ajouter à Google Agenda',
		secret:
			'Toute personne qui a cette adresse voit tes prochaines sorties. Google peut mettre plusieurs heures à afficher un changement.',
		renew: 'Changer l’adresse',
		remove: 'Désactiver',
		create: 'Créer mon adresse'
	},
	notify: {
		seen: 'Vu',
		justOut: (episode) => `${episode} vient de sortir`,
		at: (time) => `, à ${time}`,
		two: (a, b) => `${a} et ${b}`,
		more: (first, n) => `${first} et ${n} ${s(n, 'autre', 'autres')}`,
		andMore: (n) => `et ${n} ${s(n, 'autre', 'autres')}`,
		subject: (titles) => `Sorties du jour : ${titles}`,
		title: 'Sorties du jour',
		hello: (name) => `Bonjour ${name},`,
		today: 'Aujourd’hui sortent :',
		calendar: (url) => `Ton calendrier : ${url}`,
		unsubscribe: (url) => `Pour ne plus recevoir ces e-mails : ${url}`,
		testBody: 'Les notifications fonctionnent sur cet appareil.'
	},
	resetMail: {
		you: 'toi',
		subject: 'Réinitialiser ton mot de passe Vulu',
		text: (name, url) =>
			[
				`Bonjour ${name},`,
				'',
				'Quelqu’un (sans doute toi) a demandé à réinitialiser ton mot de passe Vulu.',
				'Pour en choisir un nouveau, ouvre ce lien dans l’heure :',
				'',
				url,
				'',
				'Si ce n’est pas toi, ignore cet e-mail : ton mot de passe ne change pas.'
			].join('\n')
	},
	profile: {
		followers: (n) => `${n} ${s(n, 'abonné', 'abonnés')}`,
		completedWorks: (n) => `${n} ${s(n, 'œuvre terminée', 'œuvres terminées')}`,
		private: 'profil privé',
		following: (n) => s(n, 'abonnement', 'abonnements'),
		favoriteEarlier: (title) => `Avancer ${title} dans les favoris`,
		favoriteLater: (title) => `Reculer ${title} dans les favoris`,
		favoritesHint: 'Appuie longuement sur un favori, puis fais-le glisser pour le déplacer.',
		compare: 'Comparer nos goûts',
		followed: 'Abonné',
		follow: 'Suivre',
		completed: 'Œuvres terminées',
		recent: 'Activité récente',
		nothing: 'Rien pour l’instant.',
		followersTitle: 'Abonnés',
		followingTitle: 'Abonnements',
		of: (title, name) => `${title} de ${name}`,
		nobody: 'Personne pour l’instant.'
	},
	recapPage: {
		days: 'jours',
		stubHours: 'Heures',
		stubStars: 'Notées 5/5',
		stubDays: 'Jours actifs',
		stubGenre: 'Genre fétiche',
		episodes: (n) => `${n} épisodes vus`,
		chapters: (n) => `${n} chapitres lus`,
		pages: (n) => `${n} pages tournées`,
		of: (year, name) => `Récap ${year} de ${name}`,
		summary: (hours, n) => `${hours} heures, ${n} ${s(n, 'œuvre terminée', 'œuvres terminées')}`,
		coming: (year, date) =>
			`Le Récap ${year} arrive le ${date}. Ton année en films, séries, anime, mangas et livres.`,
		teaser: (name) =>
			`${name ? 'L’' : 'Ton '}année en films, séries, anime, mangas et livres${name ? ` de ${name}` : ''}. Les heures, le top 5, le genre préféré… et un petit verdict.`,
		timer: 'Temps avant la sortie',
		meet: (date) => `Rendez-vous le ${date}.`,
		mine: 'Mon récap',
		seeMine: 'Voir mon récap',
		slideshow: 'diaporama',
		slide: (n, of) => `Diapositive ${n} sur ${of}`,
		position: (n, of) => `${n} sur ${of}`,
		yearOf: (year) => `L’année ${year} de`,
		opening: (n, count) =>
			`${n} ${s(count, 'œuvre terminée', 'œuvres terminées')} en douze mois. Voici ce qu’il en reste.`,
		nothing: 'Rien de terminé cette année, pour l’instant.',
		screen: 'heures devant l’écran',
		overYear: 'Bout à bout, plus d’une année entière, sans dormir.',
		until: (date) => `Bout à bout, du 1er janvier au ${date}, sans dormir ni manger.`,
		underDay: 'Moins d’une journée bout à bout.',
		covered: (year, date) => `Les jours de ${year} couverts, du 1er janvier au ${date}`,
		doneIn: (year) => `Terminés en ${year}`,
		along: (units) => `Et en chemin : ${units}.`,
		busiest: (month, hours) =>
			`${month} a été le mois le plus chargé${hours ? `, avec ${hours} heures` : ''}.`,
		monthHours: (month, hours) => `${month} : ${hours} heures`,
		stars: (self) => `${self ? 'Mes' : 'Les'} 5 étoiles de l’année`,
		starsLine: (n, scale, name, total, shown) =>
			`${n} œuvres notées ${scale}/${scale}${name ? ` par ${name}` : ''}, sur ${total} terminées${shown ? ` (les ${shown} dernières ici)` : ''}.`,
		top: (n) => `Le top ${n} de l’année`,
		verdict: 'Le verdict',
		next: (year) => `L’année ${year} commence bientôt.`,
		story: 'Image pour ta story',
		prev: 'Précédente',
		next2: 'Suivante'
	},
	stats: {
		screen: 'devant l’écran',
		days: (n) => `soit ${n} jours`,
		completed: 'œuvres terminées',
		episodes: 'épisodes vus',
		chapters: 'chapitres lus',
		pages: (n) => `et ${n} pages`,
		empty:
			'Pas encore de chiffres. Avance dans une œuvre ou importe ta bibliothèque, et tes statistiques apparaîtront ici.',
		emptyPeriod: 'Rien sur cette période.',
		filters: 'Filtres',
		allTypes: 'Tous',
		undated: (n) => `${n} ${s(n, 'œuvre terminée', 'œuvres terminées')} sans date`,
		undatedHere: 'Comptées ici, mais pas dans « 12 mois » ni dans les graphiques par mois.',
		undatedOut: 'Pas comptées sur cette période, seulement dans « Depuis le début ».',
		addDates: 'Ajouter des dates',
		periods: { '4w': '4 semaines', '12m': '12 mois', all: 'Depuis le début' },
		longest: 'plus longue série',
		current: 'série en cours',
		dayCount: (n, one) => `${n} ${one ? 'jour' : 'jours'}`,
		activity: 'Activité',
		dayLine: (day, n) => (n ? `${day} : ${n} ${s(n, 'activité', 'activités')}` : `${day} : rien`),
		less: 'Moins',
		more: 'Plus',
		calendar: 'Calendrier',
		prevMonth: 'Mois précédent',
		nextMonth: 'Mois suivant',
		pickDay: 'Choisis un jour pour voir ce que tu as vu et lu.',
		nothingThatDay: 'Rien ce jour-là.',
		seeDay: 'Voir ce jour dans ton historique',
		perWeek: 'Par semaine',
		perMonth: 'Par mois',
		time: 'Temps',
		units: 'Épisodes, chapitres, pages',
		done: 'Terminées',
		byType: 'Par type',
		shareTime: 'Part du temps',
		shareCompleted: 'Part des œuvres terminées',
		type: 'Type',
		scores: 'Mes notes',
		noScores: 'Aucune œuvre notée sur cette période.',
		weekdays: 'Jour de la semaine',
		hours: 'Heure de la journée',
		genres: 'Genres favoris',
		works: (n) => `${n} ${s(n, 'œuvre', 'œuvres')}`,
		episodeCount: (n) => `+${n} ${s(n, 'épisode', 'épisodes')}`,
		chapterCount: (n) => `+${n} ${s(n, 'chapitre', 'chapitres')}`,
		pageCount: (n) => `+${n} ${s(n, 'page', 'pages')}`
	},
	challenge: {
		title: (year) => `Défi ${year}`,
		intro: 'Fixe combien d’œuvres tu veux terminer cette année, par type.',
		set: 'Fixer mes objectifs',
		change: 'Modifier mes objectifs',
		hint: 'Laisse un type vide pour ne pas lui donner d’objectif.',
		save: 'Enregistrer',
		invalid: 'Les objectifs sont des nombres entiers jusqu’à 10 000.',
		progress: (type, done, goal) => `${type} : ${done} sur ${goal}`,
		reached: 'Objectif atteint',
		summary: (year, done, goal) =>
			`Défi ${year} : ${done} ${s(done, 'œuvre terminée', 'œuvres terminées')} sur ${goal}`
	},
	search: {
		tryOriginal:
			'Vérifie l’orthographe, ou essaie le titre original : certaines œuvres ne sont connues que par lui.',
		everywhere: 'Chercher dans tous les types',
		reword: 'Modifier la recherche',
		scan: 'Scanner le code-barres d’un livre',
		volumes: (n: number) => `${n} tomes`,
		importFailed: 'L’ajout a échoué, réessaie dans un instant.',
		notAtProvider: 'Cette œuvre est introuvable chez le fournisseur.',
		hint: 'Tape un titre dans la barre de recherche, en haut.',
		resultsFor: 'Résultats pour',
		quoted: (q) => `« ${q} »`,
		members: 'Membres',
		works: 'Œuvres',
		addAs: (title, status) => `Ajouter ${title} : « ${status} »`,
		providers: 'Recherche chez les fournisseurs…',
		failed: 'Certains fournisseurs n’ont pas répondu : des résultats peuvent manquer.',
		retry: 'Réessayer',
		none: (q) => `Aucun résultat pour « ${q} ».`
	},
	settings: {
		timing: 'Quand prévenir',
		timingHelp:
			'Sans heure connue, une sortie est annoncée le matin. Les e-mails arrivent toujours le matin.',
		timings: { morning: 'Le matin, à 8 h (Paris)', release: 'Dès la sortie' },
		// Sections (#186)
		sections: {
			profile: 'Profil',
			account: 'Compte',
			privacy: 'Confidentialité',
			tracking: 'Suivi',
			notifications: 'Notifications',
			appearance: 'Apparence et langue',
			data: 'Données',
			goals: 'Objectifs'
		},
		sectionsLabel: 'Sections des paramètres',
		notSaved: 'Non enregistré, réessayez.',
		saveHint: 'Chaque choix est enregistré dès que vous le faites.',
		emailOn: 'E-mail activé',
		emailOff: 'E-mail désactivé',
		goalsOf: (n: number, year: number) =>
			n ? `${n} ${n === 1 ? 'objectif' : 'objectifs'} pour ${year}` : `Aucun objectif pour ${year}`,
		dataRow: 'Import, intégrations, export, widget',
		email: 'E-mail',
		emailUsed: 'L’adresse avec laquelle vous vous connectez et recevez les e-mails.',
		password: 'Mot de passe',
		currentPassword: 'Mot de passe actuel',
		newPassword: 'Nouveau mot de passe',
		changePassword: 'Changer le mot de passe',
		passwordChanged: 'Mot de passe changé : vos autres sessions sont déconnectées.',
		noPassword:
			'Vous vous connectez avec Google ou GitHub. Définissez un mot de passe pour aussi vous connecter avec votre e-mail.',
		setPassword: 'Définir un mot de passe',
		passwordSet: 'Mot de passe défini.',
		connected: 'Comptes connectés',
		connectedHelp: 'Pour vous connecter sans mot de passe.',
		linked: 'Lié',
		notLinked: 'Non lié',
		link: 'Lier',
		unlink: 'Délier',
		sessions: 'Appareils connectés',
		thisDevice: 'Cet appareil',
		lastSeen: (when: string) => `Actif ${when}`,
		unknownDevice: 'Appareil inconnu',
		signOutOthers: 'Déconnecter partout ailleurs',
		deleteAccount: 'Supprimer mon compte',
		deleteHelp:
			'Votre bibliothèque, vos listes, notes, journal et profil sont supprimés pour de bon. Exportez vos données avant pour en garder une copie.',
		exportFirst: 'Exporter mes données',
		deleteConfirm: (username: string) => `Tapez ${username} pour confirmer`,
		deleteForGood: 'Supprimer mon compte pour de bon',
		deleteMismatch: 'Le nom d’utilisateur ne correspond pas.',
		muted: 'Œuvres masquées',
		mutedHelp: 'Leurs sorties quittent votre calendrier, l’accueil et les notifications.',
		noMuted: 'Aucune œuvre masquée : masquez-en une depuis sa page ou le menu Reprendre.',
		unmute: 'Réafficher',
		devicesTitle: 'Appareils qui reçoivent les notifications',
		pushServices: {
			apple: 'Safari (Apple)',
			google: 'Chrome, Edge ou Android',
			mozilla: 'Firefox',
			microsoft: 'Windows',
			other: 'Navigateur'
		},
		addedOn: (date: string) => `Ajouté le ${date}`,
		importHelp: 'Depuis AniList, MyAnimeList, Trakt, TV Time, Letterboxd ou Goodreads.',
		integrationsHelp: 'Jellyfin marque ce que vous regardez.',
		widget: 'Widget « en cours »',
		widgetHelp:
			'Une image de ce que tu regardes et lis, toujours à jour : à coller dans une bio Discord, un README GitHub ou une signature de forum. Les œuvres privées n’y apparaissent pas.',
		widgetPrivate: 'Ton profil est privé : le widget n’est disponible qu’avec un profil public.',
		widgetUrl: 'Adresse de l’image',
		badImage: 'Choisis une image PNG, JPEG ou WebP.',
		heavyImage: 'Cette image est trop lourde.',
		badVisibility: 'Visibilité invalide.',
		badScale: 'Échelle de notation invalide.',
		pushFailed: 'Impossible d’activer les notifications sur cet appareil.',
		profile: 'Profil',
		photo: 'Changer la photo',
		displayName: 'Nom affiché',
		handle: (username) => `Ton identifiant reste @${username}.`,
		visibility: 'Visibilité du profil',
		visibilities: {
			public: {
				label: 'Public',
				help: 'Les membres voient ton profil, tes notes et ton activité, et peuvent s’abonner.'
			},
			private: { label: 'Privé', help: 'Personne d’autre ne voit ta bibliothèque.' }
		},
		hideOne:
			'Une œuvre précise peut aussi être masquée depuis sa fiche (« Masquer de mon profil »).',
		scale: 'Échelle de notation',
		outOf: (n) => `Sur ${n}`,
		scaleHelp: {
			5: 'Comme des étoiles, demi-points possibles.',
			10: 'Demi-points possibles.',
			100: 'Comme sur AniList.'
		},
		converted: 'Tes notes existantes sont converties, rien n’est perdu.',
		spoilers: 'Spoilers',
		spoilerModes: {
			off: {
				label: 'Tout afficher',
				help: 'Synopsis, images et titres de tous les épisodes.'
			},
			blur: {
				label: 'Flouter les épisodes non vus',
				help: 'Les synopsis et images après ta progression sont floutés, touche pour les voir.'
			},
			titles: {
				label: 'Flouter aussi leurs titres',
				help: 'Seul le numéro de l’épisode reste lisible.'
			}
		},
		spoilersHelp: 'Seulement pour les œuvres de ta bibliothèque.',
		badSpoilers: 'Réglage de spoilers inconnu.',
		bookUnit: 'Livres',
		bookUnits: {
			pages: { label: 'Suivre par page', help: 'Page 120 / 352.' },
			chapters: {
				label: 'Suivre par chapitre',
				help: 'Chapitre 4 / 13 : pratique sur liseuse, où les numéros de page ne veulent pas dire grand-chose.'
			}
		},
		bookUnitHelp:
			'Pour les livres que tu ajoutes désormais. Chaque livre peut changer depuis sa page, et garde sa progression.',
		badBookUnit: 'Unité de lecture inconnue.',
		notifications: 'Notifications de sorties',
		notificationsHelp:
			'Les épisodes et films qui sortent parmi les œuvres que tu suis (à voir, en cours ou en pause).',
		byEmail: 'Par e-mail',
		emailHelp: (email) => `Un e-mail à ${email} les jours où quelque chose sort.`,
		device: 'Sur cet appareil',
		pushOn: 'Activées : tu recevras une notification les jours de sortie.',
		pushIos:
			'Sur iPhone et iPad, ajoute d’abord Vulu à l’écran d’accueil (bouton Partager, « Sur l’écran d’accueil »), puis ouvre Vulu depuis son icône et reviens ici.',
		pushUnsupported: 'Ce navigateur ne gère pas les notifications.',
		pushDenied:
			'Les notifications sont bloquées pour Vulu : autorise-les dans les réglages du navigateur, puis recharge la page.',
		pushOff: 'Une notification sur ton téléphone ou ton ordinateur, même quand Vulu est fermé.',
		disable: 'Désactiver',
		test: 'Envoyer un test',
		enable: 'Activer les notifications',
		testSent: 'Envoyée, elle arrive dans quelques secondes.',
		devices: (n) => `${n} ${s(n, 'appareil reçoit', 'appareils reçoivent')} les notifications.`,
		appearance: 'Apparence',
		themes: { system: 'Système', light: 'Clair', dark: 'Sombre' },
		systemHelp: '« Système » suit le réglage clair ou sombre de ton appareil.',
		layout: 'Largeur des pages',
		layouts: { normal: 'Normale', wide: 'Toute la fenêtre' },
		layoutHelp: 'Sur cet appareil. « Toute la fenêtre » occupe toute la largeur des grands écrans.',
		haptics: 'Vibrations',
		hapticsHelp: 'Un léger retour quand tu touches un bouton, sur cet appareil.',
		try: 'Tester',
		vibrate:
			'Si rien ne vibre, vérifie que les vibrations sont activées dans les réglages du téléphone.',
		ios: 'Sur iPhone, active « Retour haptique système » dans Réglages › Sons et vibrations.',
		iosOld: 'Sur iPhone, les vibrations demandent iOS 18 ou plus récent.',
		noHaptics: 'Ce navigateur ne permet pas les vibrations.',
		export: 'Exporter mes données',
		exportHelp:
			'Ta bibliothèque, avec les identifiants TMDB, AniList, MAL et Open Library pour la réimporter ailleurs. Le JSON contient aussi ton historique.',
		exportTypes: 'Types à exporter',
		languageHelp:
			'Enregistrée sur ton compte : elle s’applique aussi aux e-mails et aux notifications.'
	},
	imports: {
		looking: 'Recherche d’œuvres proches…',
		maybe: (title) => `Œuvres qui peuvent être ${title}`,
		noMatch: 'Rien de proche de ce titre.',
		otherTitle: 'Un autre titre',
		ignore: 'Ignorer',
		more: (n) => `En voir plus (encore ${n})`,
		matchFailed: 'Cette ligne n’a pas pu être rattachée. Réessaie.',
		homeLeft: (n) => `${n} ${s(n, 'titre', 'titres')} à vérifier`,
		homeDismiss: 'Masquer ce message',
		whereFrom: 'D’où viens-tu ?',
		otherSource: 'Un autre service',
		holds: {
			anilist: 'Anime et mangas',
			goodreads: 'Livres',
			letterboxd: 'Films',
			mal: 'Anime et mangas',
			trakt: 'Films et séries',
			tvtime: 'Séries et films'
		},
		steps: {
			anilist: ['Vérifie que ton profil AniList est public.', 'Écris ton pseudo ci-dessous.'],
			goodreads: [
				'Sur Goodreads, ouvre Mes livres, puis Import and export.',
				'Touche Export Library et télécharge le fichier CSV.',
				'Envoie-le ici.'
			],
			letterboxd: [
				'Sur Letterboxd, ouvre Settings, puis Import & Export.',
				'Touche Export your data et télécharge le fichier ZIP.',
				'Envoie-le ici, tel quel : films vus, notes, journal et watchlist.'
			],
			mal: [
				'Sur MyAnimeList, ouvre ton profil, puis Export.',
				'Télécharge ta liste d’anime ou de mangas (une à la fois).',
				'Envoie le fichier .xml.gz ici, tel quel.'
			],
			trakt: [
				'Vérifie que ton profil Trakt est public, ou connecte-toi plus bas.',
				'Écris ton pseudo.'
			],
			tvtime: [
				'Retrouve l’archive de données personnelles envoyée par TV Time (fichier ZIP).',
				'Envoie-la ici, telle quelle : séries, épisodes vus, films et watchlist.'
			]
		},
		homeRunning: (source) => `Import depuis ${source} en cours`,
		homeDone: (source) => `Import ${source} terminé`,
		homeFailed: (source) => `L’import ${source} a échoué`,
		homeDetails: 'Voir le détail',
		errors: {
			goodreadsColumns: 'Ce fichier ne ressemble pas à un export Goodreads (colonnes manquantes).',
			malFormat: 'Ce fichier ne ressemble pas à un export MyAnimeList.',
			malTooLarge: 'Fichier trop volumineux une fois décompressé (50 Mo max).',
			zipUnreadable: 'Archive ZIP illisible.',
			zipTooLarge: 'Fichier trop volumineux une fois décompressé (20 Mo max).',
			letterboxdNoFiles:
				'Aucun fichier Letterboxd reconnu (watched.csv, diary.csv, ratings.csv ou watchlist.csv).',
			tvtimeNoFiles:
				'Aucun fichier TV Time trouvé (tracking-prod-records-v2.csv ou tracking-prod-records.csv).'
		},
		unreadable: 'Ce fichier n’a pas pu être lu.',
		busy: 'Un import est déjà en cours, attends qu’il se termine.',
		unavailable: 'Le service d’import est indisponible, réessaie plus tard.',
		badAnilist: 'Pseudo AniList invalide.',
		badTrakt: 'Pseudo Trakt invalide.',
		traktOff: 'L’import Trakt n’est pas configuré.',
		pickGoodreads: 'Choisis le fichier CSV exporté depuis Goodreads.',
		pickLetterboxd: 'Choisis l’export Letterboxd (fichier ZIP).',
		pickTvTime: 'Choisis l’export TV Time (fichier ZIP).',
		pickMal: 'Choisis le fichier exporté depuis MyAnimeList.',
		tooBig: 'Fichier trop volumineux (5 Mo max).',
		noBook: 'Aucun livre trouvé dans ce fichier.',
		noFilm: 'Aucun film trouvé dans ce fichier.',
		noWork: 'Aucune œuvre trouvée dans ce fichier.',
		tooManyRows: (n) => `Trop de lignes (${n} max).`,
		status: {
			pending: 'En attente',
			running: 'En cours…',
			done: 'Terminé',
			failed: 'Échec'
		},
		jobErrors: {
			anilist_user_not_found: 'Profil AniList introuvable ou privé.',
			trakt_user_not_found: 'Profil Trakt introuvable ou privé.',
			trakt_not_configured: 'L’import Trakt n’est pas configuré sur ce serveur.',
			trakt_auth_failed: 'La connexion à Trakt a échoué ou expiré, réessaie.'
		},
		trakt: {
			denied: 'Connexion à Trakt annulée.',
			busy: 'Un import est déjà en cours, attends qu’il se termine.',
			unavailable: 'Le service d’import est indisponible, réessaie plus tard.'
		},
		intro: 'Les œuvres déjà présentes dans ta bibliothèque Vulu ne sont pas modifiées.',
		started: 'Import lancé.',
		anilistUser: 'Pseudo AniList',
		from: (source) => `Importer depuis ${source}`,
		csvFile: 'Fichier CSV',
		exportFile: 'Fichier d’export',
		traktUser: 'Pseudo Trakt (profil public)',
		traktPrivate: 'Profil privé : connecte-toi à Trakt pour l’importer.',
		traktConnect: 'Se connecter à Trakt',
		notHere: 'Pas encore disponible sur ce serveur.',
		recent: 'Imports récents',
		animeMatched: 'Animes rattachés à AniList',
		animeCount: (done, total) => `Animes : ${done} / ${total}`,
		progress: 'Avancement de l’import',
		summary: (added, kept, unmatched, total) =>
			`${added} ajoutée(s), ${kept} déjà présente(s), ${unmatched} non retrouvée(s) sur ${total}.`,
		failed: 'L’import a échoué. Réessaie plus tard.',
		unmatched: (n) => `Œuvres non retrouvées (${n}) : choisis la bonne`,
		search: 'chercher'
	},
	integrations: {
		userTooLong: 'Nom d’utilisateur trop long.',
		notFound: 'Intégration introuvable.',
		regenerateQ: 'L’ancienne URL cessera de fonctionner. Continuer ?',
		generate: 'Générer',
		removeQ: 'Supprimer l’intégration Jellyfin ?',
		results: {
			updated: 'progression mise à jour',
			unchanged: 'déjà à jour',
			duplicate: 'doublon ignoré',
			unmatched: 'œuvre non reconnue',
			ignored: 'pas vu en entier'
		},
		intro:
			'Coche automatiquement les films et épisodes que tu finis de regarder sur ton serveur Jellyfin.',
		enable: 'Activer Jellyfin',
		step1: [
			'Dans Jellyfin : Tableau de bord, Extensions, Catalogue, installe l’extension ',
			', puis redémarre le serveur.'
		],
		step2: ['Dans les réglages de l’extension, ajoute une destination ', ' avec cette URL :'],
		webhookUrl: 'URL du webhook',
		copy: 'Copier',
		copied: 'Copié',
		secret:
			'Garde cette URL secrète : elle suffit pour modifier ta bibliothèque. Si Jellyfin tourne sur une autre machine ou dans Docker, remplace « localhost » par l’adresse réseau de ce serveur (par exemple 192.168.1.x) : dans un conteneur, « localhost » désigne le conteneur lui-même.',
		step3: ['Coche les notifications ', ' et ', ', et les types ', ' et ', ''],
		step4: 'Colle ce modèle dans « Template » :',
		user: 'Utilisateur Jellyfin (facultatif)',
		allUsers: 'Tous les utilisateurs',
		enabled: 'Activé',
		recent: 'Derniers événements reçus',
		none: 'Aucun pour l’instant. Regarde la fin d’un épisode sur Jellyfin pour vérifier.',
		regenerate: 'Générer une nouvelle URL'
	},
	media: {
		goOn: 'Et après ?',
		sections: 'Sections de la fiche',
		firstList: 'La mettre dans une liste à toi',
		scoreRange: (scale) => `La note doit être comprise entre 0 et ${scale}.`,
		badProgress: 'Progression invalide.',
		badDate: 'Date invalide.',
		episodes: 'Épisodes',
		specials: 'Épisodes spéciaux',
		allEpisodes: 'Tous les épisodes',
		season: (n) => `Saison ${n}`,
		seasonWord: 'Saison',
		episode: (n) => `Épisode ${n}`,
		seen: 'Vu',
		seenShort: 'vu',
		nextShort: 'prochain',
		seenOn: (date) => `Vu le ${date}`,
		aired: (date) => `Diffusé le ${date}`,
		airs: (date) => `Diffusion le ${date}`,
		breadcrumb: 'Fil d’Ariane',
		seeShow: 'Voir la série',
		position: (n, of) => `Épisode ${n} sur ${of}`,
		seasonSeen: 'Épisodes vus de la saison',
		tracking: 'Mon suivi',
		markSeen: 'Marquer vu',
		seenUndo: 'Vu · annuler',
		notAired: 'Pas encore diffusé',
		marksBefore: 'Marque aussi les épisodes d’avant',
		notSeen: 'Pas encore vu',
		episodeRating: 'Ma note pour cet épisode',
		episodeRatingHelp: 'Séparée de la note de la série. Clique à nouveau pour l’effacer.',
		signIn: 'Connecte-toi',
		toMarkEpisode: ' pour marquer cet épisode comme vu et le noter.',
		community: 'Note des membres',
		noRating: 'Pas encore de note.',
		ratingsTitle: 'Notes',
		byStars: 'Notes des membres par étoiles',
		starRow: (stars, n) =>
			`${stars} ${s(stars, 'étoile', 'étoiles')} : ${n} ${s(n, 'note', 'notes')}`,
		neighbours: 'Épisodes voisins',
		inSeason: 'Dans cette saison',
		thisEpisode: 'cet épisode',
		nextEpisode: 'Épisode suivant',
		format: 'Format',
		author: 'Auteur',
		studio: 'Studio',
		airing: 'Diffusion',
		release: 'Sortie',
		runtime: 'Durée',
		originalTitle: 'Titre original',
		sources: {
			manual: null,
			jellyfin: 'via Jellyfin',
			plex: 'via Plex',
			import: 'import',
			api: 'API'
		},
		volumes: (n) => `+${n} ${s(n, 'volume', 'volumes')}`,
		started: 'Commencé',
		rated: (score) => `Noté ${score}`,
		statusChanged: 'Statut modifié',
		startedOn: (date) => `Commencé le ${date}`,
		genres: 'Genres',
		nextRelease: 'Prochaine sortie :',
		upNext: 'À voir ensuite',
		upNextShort: 'À voir',
		seriesVolumes: 'Tomes de la série',
		volume: (n) => `Tome ${n}`,
		spoiler: 'Spoiler : touche pour voir',
		hiddenTitle: (n) => `Épisode ${n}, titre masqué`,
		markAll: 'Marquer toute la série comme vue',
		freeAccount: 'Crée un compte gratuit pour suivre cette œuvre.',
		already: (read) => (read ? 'Déjà lu' : 'Déjà vu'),
		hide: 'Masquer de mon profil',
		notInterested: 'Ne plus m’intéresser',
		mutedNote:
			'Plus intéressé : ses nouveaux épisodes restent hors de ton calendrier, de tes notifications et de Reprendre.',
		removeQ: 'Retirer cette œuvre de ta bibliothèque ?',
		removeFromLibrary: 'Retirer de ma bibliothèque',
		moreActions: 'Plus d’actions',
		writeReview: 'Écrire une critique',
		myReview: 'Ma critique',
		startDate: 'Date de début',
		seasonCount: (season, seen, count) => `S${season} · ${seen}/${count} vus`,
		minusOne: 'Retirer un',
		markLabel: (label) => `Marquer ${label} vu`,
		seasonProgress: (n) => `Progression de la saison ${n}`,
		seasonLine: (season, percent, total) => `Saison ${season} : ${percent} % · ${total} au total`,
		leftAbout: (time) => `reste environ ${time}`,
		left: (n) => `reste ${n}`,
		about: (time) => `environ ${time}`,
		next: 'prochain :',
		outOf: (n) => `sur ${n}`,
		editionUnits: (unit: string) => `${unit[0]?.toUpperCase()}${unit.slice(1)} de mon édition`,
		synopsis: 'Synopsis',
		synopsisNote: {
			tmdb: 'Synopsis : TMDB',
			english: 'Synopsis en anglais : AniList n’en a pas en français.'
		},
		trailer: 'Bande-annonce',
		trailerOf: (title) => `Bande-annonce : ${title}`,
		watchOn: (site) => `Regarder sur ${site}`,
		watch: 'Où regarder',
		watchKind: { stream: 'Abonnement', free: 'Gratuit', rent: 'Location', buy: 'Achat' },
		justWatch: 'Offres en France, données JustWatch',
		related: 'Œuvres liées',
		relatedLoading: 'Chargement des œuvres liées',
		similar: 'Dans le même genre',
		similarLoading: 'Chargement des œuvres similaires',
		relation: {
			source: 'D’après',
			adaptation: 'Adaptation',
			prequel: 'Préquelle',
			sequel: 'Suite',
			collection: 'Dans la saga',
			spin_off: 'Spin-off',
			side_story: 'Histoire parallèle'
		},
		part: (n) => `Volet ${n}`,
		less: 'Réduire',
		more: 'Lire la suite',
		gridHelp: (unit) => `Clique un ${unit} pour y placer ta progression`,
		tickHelp: 'Coche un épisode : tout ce qui précède est vu',
		markSeason: (n) =>
			n === null
				? 'Marquer tous les épisodes diffusés comme vus'
				: n === 0
					? 'Marquer les épisodes spéciaux comme vus'
					: `Marquer la saison ${n} comme vue`,
		tick: (n, title, seen) =>
			`Épisode ${n}${title ? `, ${title}` : ''} : ${seen ? 'vu, marquer comme pas vu' : 'marquer comme vu'}`,
		review: 'Ma critique',
		reviewPlaceholder: 'Ce que tu en as pensé. Visible sur ton profil et ici, chez les membres.',
		spoilers: 'Contient des spoilers',
		spoilersHidden: 'masquée chez les autres',
		notes: 'Notes privées',
		notesHelp: 'visibles par toi seul',
		journal: 'Mon journal',
		journalEpisodes: (from, to) => `Épisodes ${from} – ${to}`,
		journalSeason: (n) => `Saison ${n} vue`,
		journalChapter: (n) => `Chapitre ${n}`,
		journalChapters: (from, to) => `Chapitres ${from} – ${to}`,
		journalPage: (n) => `Page ${n}`,
		journalPages: (from, to) => `Pages ${from} – ${to}`,
		journalNote:
			'Supprimer une ligne ne change que le journal et tes stats : progression, statut et note restent tels quels.',
		journalMenu: 'Options de cette ligne du journal',
		journalDelete: 'Supprimer',
		journalViewing: 'Les visionnages se retirent de la liste au-dessus',
		journalDeleted: 'Supprimé de ton journal',
		journalUndo: 'Annuler',
		journalClear: 'Vider mon journal',
		journalClearAsk:
			'Supprimer toutes les lignes de ce journal ? Tes stats changent et ce n’est pas réversible. Progression, statut, note et visionnages restent.',
		journalClearYes: 'Le vider',
		journalCancel: 'Annuler',
		journalTo: (kind, n, name) =>
			kind === 'chapter'
				? `au chapitre ${n}`
				: kind === 'pages'
					? `à la page ${n}`
					: `à ${name ?? `l’épisode ${n}`}`,
		journalRewind: (to) => `Supprimer et revenir ${to}`,
		journalRewindStart: 'Supprimer et revenir au début',
		journalRewindPlanned: 'Supprimer et revenir à Prévu',
		journalRewound: (to) => `Supprimé, retour ${to}`,
		journalRewoundStart: 'Supprimé, retour au début',
		journalRewoundPlanned: 'Supprimé, retour à Prévu',
		journalFailed: 'Le journal n’a pas pu être modifié, réessaie',
		providerRatings: 'Notes sur d’autres sites',
		providerName: {
			tmdb: 'TMDB',
			anilist: 'AniList',
			openlibrary: 'Open Library',
			imdb: 'IMDb',
			trakt: 'Trakt',
			mal: 'MyAnimeList',
			google_books: 'Google Books'
		},
		providerRatingTitle: (site) => `L’avis des membres de ${site}, sur ${site}`,
		providerVotes: (source, n, count) =>
			source === 'anilist'
				? `${count} ${n > 1 ? 'membres' : 'membre'}`
				: `${count} ${n > 1 ? 'votes' : 'vote'}`,
		credits: (type: string) =>
			type === 'book' || type === 'manga'
				? 'Auteurs'
				: type === 'anime'
					? 'Équipe et personnages'
					: 'Casting et équipe',
		voicedBy: (name: string) => `Voix : ${name}`,
		crewRole: {
			director: 'Réalisation',
			creator: 'Création',
			author: 'Auteur',
			story: 'Scénario',
			art: 'Dessin',
			writer: 'Écriture',
			music: 'Musique'
		},
		newListName: 'Nom de la nouvelle liste',
		info: 'Fiche',
		readingTime: 'Mon temps de lecture',
		timeSpent: 'Mon temps passé',
		seeOn: (source) => `Voir sur ${source}`,
		members: 'Chez les membres',
		ratings: 'Notes',
		reviews: 'Critiques',
		show: 'Afficher',
		like: 'J’aime',
		unlike: 'Je n’aime plus'
	}
};

export default fr;
