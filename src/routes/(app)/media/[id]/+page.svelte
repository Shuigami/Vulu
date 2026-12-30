<script lang="ts">
	import { fade } from 'svelte/transition';
	import { blankOnError } from '#lib/img.ts';
	import Meta from '#lib/components/Meta.svelte';
	import { tick, untrack } from 'svelte';
	import MediaShelf from '#lib/components/MediaShelf.svelte';
	import ShelfSkeleton from '#lib/components/ShelfSkeleton.svelte';
	import { deserialize, enhance } from '$app/forms';
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import { onDestroy } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import Avatar from '#lib/components/Avatar.svelte';
	import BrowseNav from '#lib/components/BrowseNav.svelte';
	import CreditsRow from '#lib/components/Credits.svelte';
	import Marquee from '#lib/components/Marquee.svelte';
	import MediaSkeleton from '#lib/components/MediaSkeleton.svelte';
	import Poster from '#lib/components/Poster.svelte';
	import ProviderLogo from '#lib/components/ProviderLogo.svelte';
	import { workmenu } from '#lib/work-menu.svelte.ts';
	import RatingHistogram from '#lib/components/RatingHistogram.svelte';
	import EpisodeStill from '#lib/components/EpisodeStill.svelte';
	import Spoiler from '#lib/components/Spoiler.svelte';
	import Progress from '#lib/components/Progress.svelte';
	import ShareButton from '#lib/components/ShareButton.svelte';
	import StoryButton from '#lib/components/StoryButton.svelte';
	import SectionNav from '#lib/components/SectionNav.svelte';
	import StarRating from '#lib/components/StarRating.svelte';
	import WatchedWhen from '#lib/components/WatchedWhen.svelte';
	import { motion } from '#lib/motion.ts';
	import TypeTag from '#lib/components/TypeTag.svelte';
	import { intlLocale } from '#lib/i18n/index.ts';
	import { BELL_OFF, ENTRY_STATUSES, entryTotal, toScale, unitType } from '#lib/labels.ts';
	import { chaptersOf, type Toc } from '#lib/book-progress.ts';
	import { epubChapters } from '#lib/epub.ts';
	import BookProgress from '#lib/components/BookProgress.svelte';
	import CopySheet from '#lib/components/CopySheet.svelte';
	import EditionSheet from '#lib/components/EditionSheet.svelte';
	import { neighbours, peekOf, step } from '#lib/browse.svelte.ts';
	import { haptic } from '#lib/haptics.ts';
	import { swipe } from '#lib/swipe.ts';
	import { rangesOf, seasonLabel, seasonPosition } from '#lib/seasons.ts';
	import { done, postAction, toastError } from '#lib/toast.svelte.ts';
	import { completionText, editCompletion } from '#lib/completion.svelte.ts';
	import type { PageProps } from './$types';
	import { genreNames } from '#lib/genres.ts';
	import { i18n } from '#lib/i18n/page.svelte.ts';
	import { askSeenWhen, asksSeenWhen } from '#lib/seen-when.svelte.ts';
	import { askRating, forgetRating, rating } from '#lib/rating.svelte.ts';
	import { sheetdrag } from '#lib/sheet.ts';
	import type { EpisodeToRate } from '#lib/server/episodes.ts';
	import type {
		Credits,
		ProviderRating,
		Trailer,
		WatchOption,
		WatchProviders
	} from '#lib/server/providers/types.ts';
	import TrailerButton from '#lib/components/TrailerButton.svelte';
	import WhereToWatch from '#lib/components/WhereToWatch.svelte';
	import type { RelatedWork } from '#lib/server/related.ts';
	import type { DiscoverItem } from '#lib/server/discover.ts';
	import { statusName } from '#lib/i18n/index.ts';
	import { openResult } from '#lib/open-work.ts';
	import { whatsNext } from '#lib/whats-next.ts';
	import { edgefade } from '#lib/edgefade.ts';
	import { longpress } from '#lib/longpress.ts';
	import { bottombar } from '#lib/bottombar.ts';

	const m = $derived(i18n.m);

	let { data, form }: PageProps = $props();

	const work = $derived(data.media);
	// Ambient colour from the poster (#132), set by the worker; none: the page as before
	const ambient = $derived(
		typeof work.extra.color === 'string' && /^#[0-9a-f]{6}$/i.test(work.extra.color)
			? work.extra.color
			: null
	);
	// The works before and after this one in the row it was opened from (swiping, #97)
	const around = $derived(neighbours(work.id));
	const entry = $derived(data.entry);
	const scale = $derived(data.ratingScale);
	// A book tracked by chapter counts like a manga (#167)
	const byChapter = $derived(work.type === 'book' && entry?.bookUnit === 'chapters');
	const unit = $derived(m.unit[unitType(work.type, entry?.bookUnit)]);
	/** The work's own unit (its catalogue count), whatever the reader tracks (#167). */
	const workUnit = $derived(m.unit[work.type]);
	const secondary = $derived(m.secondaryUnit[work.type]);
	// Volumes are typed in; a show's seasons already follow from its episodes
	const typedSecondary = $derived(work.type === 'manga' ? secondary : null);
	const year = $derived(work.startDate?.slice(0, 4));
	const extra = $derived(
		work.extra as {
			genres?: string[];
			studios?: string[];
			authors?: string[];
			format?: string;
			credits?: Credits;
			ratings?: ProviderRating[];
			trailer?: Trailer | null;
			streaming?: WatchOption[];
			toc?: Toc | null;
		}
	);
	// Related and similar works (#173), fetched once the page shows (its own response never waits
	// for the worker). Per work: a rating or a +1 reloads the data, not these; a swipe takes new ones.
	type Related = RelatedWork;
	const shelf = <T,>(id: number, name: 'related' | 'similar'): Promise<T[] | null> =>
		fetch(`${resolve('/(app)/media/[id]/shelves', { id: String(id) })}?shelf=${name}`)
			.then((r) => (r.ok ? r.json() : null))
			.catch(() => null);
	let shelves = $state<{
		id: number;
		related: Promise<Related[] | null>;
		similar: Promise<DiscoverItem[] | null>;
		// Where to watch (#183), the same way: movies, shows and anime only
		watch: Promise<WatchProviders | null> | null;
	} | null>(null);
	$effect(() => {
		const id = data.media.id;
		const watchable = data.media.type !== 'manga' && data.media.type !== 'book';
		if (untrack(() => shelves?.id) !== id)
			shelves = {
				id,
				related: shelf(id, 'related'),
				similar: shelf(id, 'similar'),
				watch: watchable
					? fetch(resolve('/(app)/media/[id]/watch', { id: String(id) }))
							.then((r) => (r.ok ? r.json() : null))
							.catch(() => null)
					: null
			};
	});
	// Once finished, the tracking card names what to go on with: the sequels and later parts, else
	// what the provider recommends
	const NEXT_SHOWN = 2;
	const goOn = $derived(
		entry?.status === 'completed' && shelves
			? shelves.related.then(async (list): Promise<DiscoverItem[]> => {
					const next = whatsNext(
						list ?? [],
						untrack(() => work.startDate)
					);
					return (next.length ? next : ((await shelves?.similar) ?? [])).slice(0, NEXT_SHOWN);
				})
			: null
	);
	const relatedNote = (r: Related) =>
		[
			r.position ? m.media.part(r.position) : m.media.relation[r.relation],
			r.type !== work.type && m.type[r.type],
			r.status && statusName(m, r.status, r.type),
			r.score !== null && `★ ${toScale(r.score, scale)}/${scale}`
		]
			.filter(Boolean)
			.join(' · ');

	// What other sites' users think (#165, #172), in the viewer's scale
	const providerRatings = $derived(data.providerRatings);
	// Past this, a smaller title keeps it to two lines beside the poster
	const longTitle = $derived(work.title.length > 28);
	const titleClass = $derived(
		`font-display font-extrabold tracking-tight ${
			longTitle
				? 'text-[22px] sm:text-[40px] lg:text-[46px]'
				: 'text-[26px] sm:text-[48px] lg:text-[56px]'
		}`
	);
	// Wide screens: does the title fit on one line beside the ratings card (w-64 and its ml-8)?
	// Before it is measured, guess from its length
	let titleBoxWidth = $state(0);
	let titleWidth = $state(0);
	const titleFits = $derived(
		titleBoxWidth && titleWidth ? titleWidth <= titleBoxWidth - 256 - 32 : !longTitle
	);
	// Members' scores by star, 5 down to 1: each star is two of the ten 10-point buckets
	const starRows = $derived(
		[5, 4, 3, 2, 1].map((stars) => ({
			stars,
			n: data.ratings.buckets[stars * 2 - 2] + data.ratings.buckets[stars * 2 - 1]
		}))
	);
	const starMax = $derived(Math.max(1, ...starRows.map((r) => r.n)));
	const compact = $derived(
		new Intl.NumberFormat(intlLocale[i18n.locale], {
			notation: 'compact',
			maximumFractionDigits: 1
		})
	);
	const providerScore = (score: number) =>
		scale === 100 ? Math.round(score) : toScale(score, scale);
	const makers = $derived((work.type === 'book' ? extra.authors : extra.studios) ?? []);
	const sourceUrl = $derived.by(() => {
		const id = data.externalIds[0];
		if (!id) return null;
		if (id.provider === 'tmdb') return `https://www.themoviedb.org/${work.type}/${id.externalId}`;
		if (id.provider === 'anilist') return `https://anilist.co/${work.type}/${id.externalId}`;
		if (id.provider === 'openlibrary') return `https://openlibrary.org/works/${id.externalId}`;
		return null;
	});
	const sourceName = $derived(
		{ tmdb: 'TMDB', anilist: 'AniList', openlibrary: 'Open Library' }[
			data.externalIds[0]?.provider as string
		]
	);
	const capitalize = (s: string) => s[0].toUpperCase() + s.slice(1);
	// Release dates are plain YYYY-MM-DD, read in UTC so server and browser agree
	const monthYear = $derived(
		new Intl.DateTimeFormat(intlLocale[i18n.locale], {
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		})
	);
	const dayMonthYear = $derived(
		new Intl.DateTimeFormat(intlLocale[i18n.locale], { dateStyle: 'long', timeZone: 'UTC' })
	);
	const releaseDates = $derived.by(() => {
		if (!work.startDate) return null;
		// A movie's day matters (#178): "18 December 2026"
		const start = (work.type === 'movie' ? dayMonthYear : monthYear).format(
			new Date(work.startDate)
		);
		return work.endDate && work.endDate !== work.startDate
			? `${start} → ${monthYear.format(new Date(work.endDate))}`
			: start;
	});
	const facts = $derived(
		[
			[m.media.format, extra.format?.replaceAll('_', ' ') ?? m.type[work.type]],
			[work.type === 'book' ? m.media.author : m.media.studio, makers.join(', ')],
			[
				work.type === 'tv' || work.type === 'anime' ? m.media.airing : m.media.release,
				releaseDates
			],
			[
				workUnit && capitalize(workUnit),
				work.totalUnits &&
					`${work.totalUnits}${work.runtimeMinutes ? ` × ${work.runtimeMinutes} min` : ''}`
			],
			[
				work.type === 'movie' && m.media.runtime,
				work.runtimeMinutes && `${work.runtimeMinutes} min`
			],
			[secondary && capitalize(secondary), work.totalUnitsSecondary],
			[m.media.originalTitle, work.originalTitle !== work.title && work.originalTitle]
		].filter(([k, v]) => k && v) as [string, string | number][]
	);

	const duration = (min: number) =>
		min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
	const singular = (u: string) => u.replace(/s$/, '');
	const sourceLabel = $derived(m.media.sources);
	// Numbered episodes by absolute number, with their season: the journal names them (#157)
	const byAbsolute = $derived(
		new Map(
			data.seasons.flatMap((s) =>
				s.episodes.flatMap((e) => (e.absolute === null ? [] : [[e.absolute, { ...e, s }] as const]))
			)
		)
	);
	/** The episode a single episode event reached, for its title and still. */
	const journalEpisode = (e: (typeof data.journal)[number]) =>
		e.kind === 'episode' && e.amount === 1 && e.progressAfter !== null
			? byAbsolute.get(e.progressAfter)
			: undefined;
	/** "S2E5 · Title", "S1E3 – E6", "Season 2 seen", "Chapters 41 – 43", "Pages 121 – 160" (#157). */
	function progressLabel(kind: string, n: number, to: number) {
		const from = to - n + 1;
		if (kind === 'chapter')
			return n === 1 ? m.media.journalChapter(to) : m.media.journalChapters(from, to);
		if (kind === 'pages') return n === 1 ? m.media.journalPage(to) : m.media.journalPages(from, to);
		const a = byAbsolute.get(from);
		const b = byAbsolute.get(to);
		const name = (x: NonNullable<typeof b>) =>
			x.s.number === null ? m.episode.absolute(x.number) : m.episode.season(x.s.number, x.number);
		// Seen, so never hidden as a spoiler
		if (n === 1) return b ? `${name(b)} · ${epTitle({ ...b, seen: true })}` : m.media.episode(to);
		if (!a || !b) return m.media.journalEpisodes(from, to);
		if (a.s === b.s && a.s.number !== null) {
			const numbered = a.s.episodes.filter((x) => x.absolute !== null);
			if (numbered[0]?.absolute === from && numbered.at(-1)?.absolute === to)
				return m.media.journalSeason(a.s.number);
			return `${name(a)} – ${m.episode.short(b.number)}`;
		}
		return `${name(a)} – ${name(b)}`;
	}
	function journalLabel(e: (typeof data.journal)[number]) {
		const n = e.amount ?? 0;
		if (['episode', 'chapter', 'pages'].includes(e.kind) && e.progressAfter !== null && n > 0)
			return progressLabel(e.kind, n, e.progressAfter);
		if (['episode', 'chapter', 'pages'].includes(e.kind) && unit)
			return `+${n} ${n > 1 ? unit : singular(unit)}`;
		if (e.kind === 'volume') return m.media.volumes(n);
		if (e.kind === 'started') return m.media.started;
		if (e.kind === 'completed') return statusName(m, 'completed', work.type);
		if (e.kind === 'rated') return m.media.rated(`${toScale(n, scale)}/${scale}`);
		return m.media.statusChanged;
	}
	// Deleting journal rows (#164): a row leaves at once and its undo stays in its place for a
	// few seconds; the deletion is only sent then (or when leaving the page), so undoing is free
	const UNDO_MS = 6000;
	let journalMenu = $state<number | null>(null);
	// Per row: its event ids, or the rewind (the latest progress row taken back with its progress)
	let pendingForget = $state<Record<number, { ids: string; rewind: boolean }>>({});
	// Timers only, never drawn
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const forgetTimers = new Map<number, ReturnType<typeof setTimeout>>();
	function sendForget(rowId: number, keepalive = false) {
		clearTimeout(forgetTimers.get(rowId));
		forgetTimers.delete(rowId);
		const pending = pendingForget[rowId];
		if (!pending) return;
		const body = new FormData();
		if (pending.rewind) body.set('rowId', String(rowId));
		else body.set('ids', pending.ids);
		const action = pending.rewind ? 'rewindEvent' : 'forgetEvent';
		const sent = fetch(`/media/${work.id}?/${action}`, {
			method: 'POST',
			body,
			keepalive,
			headers: { 'x-sveltekit-action': 'true' }
		});
		if (keepalive) {
			delete pendingForget[rowId];
			return;
		}
		sent
			.then(async (res) => {
				const result = res.ok ? await res.json() : null;
				if (result?.type !== 'success') toastError(m.media.journalFailed);
				await invalidateAll();
			})
			.catch(() => toastError(m.media.journalFailed))
			.finally(() => {
				delete pendingForget[rowId];
			});
	}
	function forget(e: { id: number; ids: number[] }, rewind = false) {
		journalMenu = null;
		pendingForget[e.id] = { ids: e.ids.join(','), rewind };
		done();
		forgetTimers.set(
			e.id,
			setTimeout(() => sendForget(e.id), UNDO_MS)
		);
	}
	function undoForget(rowId: number) {
		clearTimeout(forgetTimers.get(rowId));
		forgetTimers.delete(rowId);
		delete pendingForget[rowId];
	}
	/** Leaving the page (another work, a reload, the tab closed) sends what is still waiting. */
	const flushForget = () => {
		for (const rowId of [...forgetTimers.keys()]) sendForget(rowId, true);
	};
	beforeNavigate(flushForget);
	onDestroy(flushForget);
	/** Where taking the latest progress row back leads (#164): "S1E4", "chapter 40", "page 120". */
	const rewindTo = $derived.by(() => {
		const r = data.rewind;
		if (!r) return null;
		if (r.restart) {
			const planned = statusName(m, 'planned', work.type);
			return {
				ask: m.media.journalRewindPlanned(planned),
				done: m.media.journalRewoundPlanned(planned)
			};
		}
		if (r.to === 0) return { ask: m.media.journalRewindStart, done: m.media.journalRewoundStart };
		const ep = byAbsolute.get(r.to);
		const name =
			ep &&
			(ep.s.number === null
				? m.episode.absolute(ep.number)
				: m.episode.season(ep.s.number, ep.number));
		const kind = data.journal.find((e) => e.id === r.rowId)?.kind ?? 'episode';
		const to = m.media.journalTo(kind, r.to, name || undefined);
		return { ask: m.media.journalRewind(to), done: m.media.journalRewound(to) };
	});
	let clearAsk = $state(false);
	// Swiping to the next work reuses this page: menus and questions do not follow
	$effect(() => {
		void work.id;
		journalMenu = null;
		clearAsk = false;
	});

	const journalDot: Record<string, string> = {
		completed: 'bg-success',
		started: 'bg-success',
		rated: 'bg-anime'
	};

	// The chapters of a book: from the reader's EPUB, else an edition's table of contents
	const chapters = $derived(
		work.type === 'book' ? chaptersOf(entry?.toc, extra.toc, i18n.locale) : null
	);
	let progress = $derived(entry?.progress ?? 0);
	// Books set their place on their own (BookProgress): the form does not send it
	let bookProgress = $state<BookProgress>();
	let copyOpen = $state(false);
	/** The reader's EPUB: read here, only its chapters' titles and places are sent. */
	async function pickEpub(e: Event & { currentTarget: HTMLInputElement }) {
		const input = e.currentTarget;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		const toc = await epubChapters(file);
		if (!toc) return toastError(m.books.epubUnreadable);
		await bookAction('?/chapters', { toc: JSON.stringify(toc) });
	}
	// Its other records and languages are being gathered by the worker: shown once they are here
	const gathering = $derived(data.gathering);
	const workId = $derived(work.id);
	$effect(() => {
		void workId;
		if (!gathering) return;
		const timers = [8, 20, 40, 70].map((s) =>
			setTimeout(() => {
				// Not under someone's typing
				if (!document.activeElement?.matches('input, textarea, select')) void invalidateAll();
			}, s * 1000)
		);
		return () => timers.forEach(clearTimeout);
	});
	// Opened by scanning a copy: once in the library, its edition is that one
	const scanned = $derived(page.url.searchParams.get('isbn'));
	let scanDone = '';
	$effect(() => {
		const key = `${workId}:${scanned}`;
		if (!scanned || !entry || entry.edition || gathering || scanDone === key) return;
		scanDone = key;
		// Quietly: an edition no catalogue lists leaves the work's
		postAction('?/edition', { isbn: scanned })
			.then(() => invalidateAll())
			.catch(() => {});
	});

	// The reader's edition can have another page count (#85); by chapter, only the reader's count
	const total = $derived(
		entry ? entryTotal(entry, work.totalUnits, chapters?.length) : work.totalUnits
	);
	const bookPages = $derived(
		(!byChapter && total) || entry?.edition?.pages || work.totalUnits || null
	);
	const readable = $derived(work.type === 'book' && entry ? entry : null);
	/** The reader's copy in a few words: "Milady, 400 p.". */
	const copyFacts = $derived(
		[
			entry?.edition && (entry.edition.publisher || entry.edition.title),
			byChapter ? total && m.books.chapters(total) : bookPages ? m.books.pages(bookPages) : null
		]
			.filter(Boolean)
			.join(', ') || m.books.anyCopy
	);
	// Books and manga (#85): their count depends on the edition; clicking it edits it in place
	const editableTotal = $derived(work.type === 'book' || work.type === 'manga');
	let editingTotal = $state(false);
	function setTotal(n: number) {
		const field = entryForm?.elements.namedItem('totalUnitsOverride');
		if (!(field instanceof HTMLInputElement) || !Number.isInteger(n) || n <= 0) return;
		if (n === total) return;
		field.value = n === work.totalUnits && !byChapter ? '' : String(n);
		save();
	}
	/** The count edited in the card itself (manga). */
	function commitTotal(input: HTMLInputElement, keep: boolean) {
		editingTotal = false;
		if (keep) setTotal(Number(input.value));
	}

	// Books (#167, #168): the edition sheet
	let bookBusy = $state(false);
	let editionsOpen = $state(false);
	async function bookAction(action: string, fields: Record<string, string | number | Blob>) {
		bookBusy = true;
		const res = await postAction(action, fields).catch(() => null);
		const result = res?.ok ? await res.json() : null;
		await invalidateAll();
		bookBusy = false;
		if (result?.type === 'success') done();
		else toastError(m.books.failed);
	}
	/** The reader's photo of their copy: cropped to a 2:3 cover in the browser, so the upload stays small. */
	async function pickCover(e: Event & { currentTarget: HTMLInputElement }) {
		const input = e.currentTarget;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		const bitmap = await createImageBitmap(file).catch(() => null);
		if (!bitmap) return toastError(m.settings.badImage);
		const [w, h] = [400, 600];
		const scale = Math.min(bitmap.width / w, bitmap.height / h);
		const canvas = document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d')!;
		// JPEG has no transparency: a transparent PNG gets a white background, not black
		ctx.fillStyle = '#fff';
		ctx.fillRect(0, 0, w, h);
		const [sw, sh] = [w * scale, h * scale];
		ctx.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, 0, 0, w, h);
		// JPEG, not WebP: share cards (resvg) cannot draw WebP
		const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
		if (blob)
			await bookAction('?/cover', { cover: new File([blob], 'cover.jpg', { type: blob.type }) });
	}
	$effect(() => {
		// The id alone: a change to the entry keeps them open
		void workId;
		editionsOpen = false;
		copyOpen = false;
	});
	let entryForm: HTMLFormElement | undefined = $state();
	// Series with several seasons: progress shown within the current season
	const position = $derived(seasonPosition(rangesOf(data.seasons), progress));
	let confirmRemove = $state(false);
	// The "⋯" menu of the tracking card: sharing, hiding, notes, dates, removing
	let actions = $state<HTMLDialogElement>();
	const typeText: Record<string, string> = {
		movie: 'text-movie',
		tv: 'text-tv',
		anime: 'text-anime',
		manga: 'text-manga',
		book: 'text-book'
	};
	// The quiet line under the title
	const headerFacts = $derived(
		[
			work.originalTitle !== work.title ? work.originalTitle : null,
			year,
			work.totalUnits && workUnit ? `${work.totalUnits} ${workUnit}` : null,
			work.runtimeMinutes ? `${work.runtimeMinutes} min` : null,
			makers.slice(0, 2).join(', ')
		].filter(Boolean)
	);
	const typeBg: Record<string, string> = {
		movie: 'bg-movie',
		tv: 'bg-tv',
		anime: 'bg-anime',
		manga: 'bg-manga',
		book: 'bg-book'
	};
	/** A toggle of the menu: its checkbox lives in the form (outside the open dialog, inert). */
	async function toggle(set: () => void) {
		set();
		await tick();
		save();
	}
	/** The review is written in the rating sheet, filled with the entry's rating and review. */
	function openReview() {
		rating.target = {
			mediaId: work.id,
			title: work.title,
			type: work.type,
			posterUrl: work.posterUrl,
			edit: {
				halves: rated,
				review: entry?.review ?? '',
				spoiler: entry?.reviewSpoiler ?? false
			}
		};
	}
	let expanded = $state(false);
	// Closed again once the entry changes (removed, re-added, or another work opened)
	$effect(() => {
		void entry?.id;
		confirmRemove = false;
	});
	// Every change is saved right away: no "save" button to forget
	const save = () => entryForm?.requestSubmit();
	async function setProgress(n: number) {
		progress = Math.max(0, total ? Math.min(total, n) : n);
		await tick();
		save();
	}
	// Typed in the field or set from the stars, in the user's scale (null when not rated)
	let score = $derived<number | null>(entry?.score == null ? null : toScale(entry.score, scale));
	// Stars count in halves: 1 to 10 half-stars
	const rated = $derived(score == null ? 0 : Math.round((score / scale) * 10));
	async function rate(h: number) {
		// Clicking the current rating again clears it
		score = h === rated ? null : toScale(h * 10, scale);
		forgetRating(work.id);
		await tick();
		save();
	}
	const showGrid = $derived(
		!!entry &&
			!!total &&
			total <= 200 &&
			['tv', 'anime', 'manga'].includes(work.type) &&
			!data.seasons.length
	);
	// Season shown: picked by the user, else the one holding the next episode to watch
	let seasonPick = $state<number | null>(null);
	$effect(() => {
		void work.id;
		// Back from an episode page: its season
		seasonPick = Number(page.url.searchParams.get('saison')) || null;
	});
	const season = $derived(
		data.seasons.find((s) => s.id === seasonPick) ??
			data.seasons.find((s) => s.episodes.some((e) => e.absolute === progress + 1)) ??
			data.seasons[0]
	);
	// Next episode to watch: the first aired one not seen yet (specials do not count)
	const nextUp = $derived.by(() => {
		for (const s of data.seasons)
			for (const e of s.episodes)
				// From the counter, not the seen flags: follows "Vu" before the page reloads
				if (e.absolute !== null && e.aired && e.absolute > progress)
					return {
						...e,
						label:
							s.number === null
								? m.episode.absolute(e.number)
								: m.episode.season(s.number, e.number)
					};
		return null;
	});
	// "Everything seen": the last aired numbered episode, which covers all those before it
	// Finished, nothing out left to watch: the card speaks of the rating and of what is next, not
	// of progress. Taken back from the status menu, or episode by episode below.
	const finished = $derived(
		entry?.status === 'completed' && !!unit && !readable && !nextUp && (!total || progress >= total)
	);
	const lastAired = $derived(
		data.seasons.flatMap((s) => s.episodes).findLast((e) => e.absolute !== null && e.aired)
	);
	const episodeHref = (id: number) =>
		resolve('/(app)/media/[id]/episodes/[episodeId]', {
			id: String(work.id),
			episodeId: String(id)
		});
	type Season = (typeof data.seasons)[number];
	const seasonName = (s: Season) =>
		s.number === null
			? m.media.allEpisodes
			: s.number === 0
				? m.media.specials
				: `${m.media.season(s.number)}${s.title && s.title !== m.media.season(s.number) ? ` · ${s.title}` : ''}`;
	let marking = $state(false);
	/** `upTo`: progress shown at once (the episode marked), put back if the save fails. */
	async function mark(
		action: 'episode' | 'season',
		fields: Record<string, string | number>,
		upTo?: number | null
	) {
		// The episodes marked with this one: the earlier ones not seen yet (specials stand alone)
		const last =
			action === 'season'
				? data.seasons
						.find((s) => s.id === fields.seasonId)
						?.episodes.findLast((e) => e.absolute !== null && e.aired)
				: data.seasons.flatMap((s) => s.episodes).find((e) => e.id === fields.episodeId);
		const when =
			fields.seen === 'false' ? {} : await askSeenWhen(work.type, (last?.absolute ?? 0) - progress);
		if (!when) return;
		marking = true;
		const before = progress;
		if (upTo != null) progress = Math.max(progress, upTo);
		const res = await postAction(`?/${action}`, { ...fields, ...when }).catch(() => null);
		const result = res?.ok ? deserialize(await res.text()) : null;
		const was = data.entry?.status;
		await invalidateAll();
		marking = false;
		if (result?.type === 'success') {
			haptic('success');
			toastCompleted(was);
			// The episode just seen, when it has no score (#123): its stars are on its own page.
			// A finished work is rated instead.
			const episode = result.data?.episode as EpisodeToRate | null | undefined;
			if (episode && data.entry?.status !== 'completed')
				askRating(
					{
						mediaId: work.id,
						title: work.title,
						type: work.type,
						posterUrl: work.posterUrl,
						episode
					},
					null
				);
		} else {
			progress = before;
			toastError(m.quickAdd.failed);
		}
	}
	// Phones: a +1 bar stays at the bottom once the tracking block has scrolled out of view
	let trackingVisible = $state(true);
	$effect(() => {
		if (!entryForm) return;
		// Only once scrolled past it: below the fold at load, the bar would just repeat it
		const observer = new IntersectionObserver(
			([e]) => (trackingVisible = e.isIntersecting || e.boundingClientRect.top > 0)
		);
		observer.observe(entryForm);
		return () => observer.disconnect();
	});
	// Favourite and hidden: one input each, shown at once by the phone and desktop buttons
	let fav = $state(false);
	let hidden = $state(false);
	let muted = $state(false);
	$effect(() => {
		fav = entry?.isFavorite ?? false;
		hidden = entry?.isPrivate ?? false;
		muted = entry?.notInterested ?? false;
	});
	// Spoiler protection (#125): unseen episodes of a work in the library
	const spoil = $derived(data.spoilers !== 'off' && !!entry);
	const epTitle = (e: { number: number; title: string | null; seen?: boolean }) =>
		(spoil && data.spoilers === 'titles' && !e.seen ? null : e.title) ?? m.media.episode(e.number);
	// Releases to hide (#140): only series announce episodes
	const airs = $derived(work.type === 'tv' || work.type === 'anime');
	let startedInput: HTMLInputElement | undefined = $state();
	// Shares the viewer's own card (status and score) unless the entry is private
	const sharePath = $derived(
		`/media/${work.id}${entry && !entry.isPrivate && data.user ? `?par=${encodeURIComponent(data.user.username)}` : ''}`
	);
	// Unit hovered (or focused) in the grid: the units it would mark as seen are tinted
	let previewTo = $state(0);
	const dayFormat = $derived(
		new Intl.DateTimeFormat(intlLocale[i18n.locale], {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		})
	);
	// When it was watched or read, with the precision chosen (#102)
	const read = $derived(work.type === 'manga' || work.type === 'book');
	const dateTarget = $derived({ mediaId: work.id, type: work.type, release: work.startDate });
	const completionLabel = $derived(
		entry?.status === 'completed' ? completionText(entry, read, i18n.locale) : null
	);
	// Finished runs: the current one if completed, plus every rewatch counted before it
	const runs = $derived(entry ? entry.repeatCount + (entry.status === 'completed' ? 1 : 0) : 0);
	const rewatching = $derived(
		!!entry && entry.status !== 'completed' && entry.status !== 'planned' && runs > 0
	);
	// Just added as already seen: "When did you watch it?" stands in place of the date for a moment,
	// on what was assumed (seenLongAgo). It leaves on its own, or once a date is given in the sheet.
	let whenAsked = $state<number | null>(null);
	const whenChoice = $derived.by(() => {
		if (whenAsked !== work.id || entry?.status !== 'completed') return null;
		if (entry.completedPrecision === 'unknown') return 'unknown';
		const today = new Date().toISOString().slice(0, 10);
		return entry.completedPrecision === 'day' && entry.completedOn === today ? 'today' : null;
	});
	let viewBusy = $state(false);
	async function viewAction(
		action: string,
		fields: Record<string, string | number>,
		failed = m.views.failed
	) {
		viewBusy = true;
		const res = await postAction(action, fields).catch(() => null);
		const result = res?.ok ? await res.json() : null;
		await invalidateAll();
		viewBusy = false;
		if (result?.type === 'success') done();
		else toastError(failed);
	}
	const setWhen = (choice: 'unknown' | 'today') =>
		viewAction('?/completedDate', { choice }, m.completion.failed);
	const removeView = (eventId: number) => viewAction('?/removeView', { eventId });
	const rewatchNow = () => viewAction('?/rewatch', {});
	/** Logging a work as finished: its rating is asked on the next page (#123). */
	const toastCompleted = (was: string | undefined) => {
		if (was !== 'completed' && data.entry?.status === 'completed') {
			// The stars are right here: asked on the next page, if still not rated by then
			askRating(
				{ mediaId: work.id, title: work.title, type: work.type, posterUrl: work.posterUrl },
				data.entry.score,
				{
					later: true
				}
			);
		}
	};
	// The details line: earlier runs, the edition's count (the start date is in the menu)
	const runsLabel = $derived(
		!entry
			? null
			: rewatching
				? m.views.before(runs, read)
				: entry.status === 'completed' && runs > 1
					? m.views.times(runs)
					: null
	);
	const editionLabel = $derived(
		!readable && entry?.totalUnitsOverride != null && work.totalUnits && unit
			? m.views.edition(`${entry.totalUnitsOverride} ${unit}`, work.totalUnits)
			: null
	);

	// The sections of the bar that stays on screen; "Similar" once its shelf has something
	let hasSimilar = $state(false);
	$effect(() => {
		hasSimilar = false;
		const similar = shelves?.similar;
		similar?.then((list) => {
			if (shelves?.similar === similar) hasSimilar = !!list?.length;
		});
	});
	const sections = $derived(
		[
			!!entry && { id: 'entry', label: m.media.tracking },
			!!season && { id: 'episodes-title', label: m.media.episodes },
			!!(showGrid && total && unit) && { id: 'units-title', label: capitalize(unit!) },
			!!(entry && data.journal.length) && { id: 'journal-title', label: m.media.journal },
			hasSimilar && { id: 'similar-title', label: m.media.similar },
			!!(data.ratings.count || data.followed.length || data.reviews.length) && {
				id: 'members-title',
				label: m.media.members
			}
		].filter((x) => typeof x === 'object')
	);
</script>

{#snippet statusTags()}
	<TypeTag type={work.type} />
	{#if work.status}<span
			class="rounded-md bg-surface-2 px-2 py-0.5 text-xs font-semibold text-muted"
			>{m.releaseStatus[
				data.nextSeason && ['releasing', 'hiatus'].includes(work.status)
					? 'betweenSeasons'
					: work.status
			]}</span
		>{/if}
{/snippet}

{#snippet ratingsCard()}
	{#if data.ratings.count || providerRatings.length}
		<!-- Wide screens, under the title beside the actions: Vulu's rating and how it splits by
			 stars, the providers' on one line below (phones and tablets: the line under the title) -->
		<aside
			aria-label={m.media.ratingsTitle}
			class="flex w-64 flex-col gap-3 card p-4 max-lg:hidden lg:float-right lg:clear-right lg:mb-3 lg:ml-8"
		>
			{#if data.ratings.count && data.ratings.average !== null}
				<div class="flex items-center gap-3.5">
					<a href="#members-title" class="flex w-16 shrink-0 flex-col text-ink no-underline">
						<span class="font-display text-[34px] leading-none font-extrabold"
							>{toScale(data.ratings.average, scale)}<span class="sr-only">/{scale}</span></span
						>
						<span class="mt-0.5 text-[11px] text-muted">{m.common.ratings(data.ratings.count)}</span
						>
					</a>
					<ul class="flex flex-1 flex-col gap-1" aria-label={m.media.byStars}>
						{#each starRows as r (r.stars)}
							<li
								class="flex h-2.5 items-center gap-1.5"
								aria-label={m.media.starRow(r.stars, r.n)}
							>
								<span aria-hidden="true" class="w-2 text-right text-[10px] text-muted tabular-nums"
									>{r.stars}</span
								>
								<span aria-hidden="true" class="h-1.25 flex-1 rounded-full bg-surface-2"
									><span
										class="block h-full rounded-full bg-accent"
										style:width="{(r.n / starMax) * 100}%"
									></span></span
								>
							</li>
						{/each}
					</ul>
				</div>
			{:else}
				<p class="text-sm text-muted">{m.media.noRating}</p>
			{/if}
			{#if providerRatings.length}
				<ul
					class="flex justify-between gap-2 border-t border-line pt-2.5 text-sm"
					aria-label={m.media.providerRatings}
				>
					{#each providerRatings as r (r.source)}
						{@const votes =
							r.votes !== null
								? m.media.providerVotes(r.source, r.votes, compact.format(r.votes))
								: null}
						<li>
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external link -->
							<a
								href={r.url}
								rel="external"
								class="flex items-center gap-1.5 text-muted no-underline hover:text-ink"
								title={[m.media.providerRatingTitle(m.media.providerName[r.source]), votes]
									.filter(Boolean)
									.join(' · ')}
							>
								<ProviderLogo source={r.source} class="h-5 w-auto shrink-0" />
								<span class="sr-only">{m.media.providerName[r.source]}</span>
								<span class="font-bold text-ink"
									>{providerScore(r.score)}<span class="sr-only">/{scale}</span></span
								>
								{#if votes}<span class="sr-only">{votes}</span>{/if}
							</a>
						</li>
					{/each}
				</ul>
			{/if}
		</aside>
	{/if}
{/snippet}

<Meta
	title={year ? `${work.title} (${year})` : work.title}
	description={work.overview}
	card={`/media/${work.id}/card.png${data.by ? `?par=${encodeURIComponent(data.by)}` : ''}`}
/>

<BrowseNav mediaId={work.id} />

<!-- Opened from a row of works (library, home shelves, a list, search): swiping moves along it.
	 While swiping, the neighbours' placeholders sit right beside the page, like a carousel -->
<div
	class="group/swipe relative flex flex-col gap-6 sm:gap-10"
	use:swipe={{
		can: (dir) => !!around[dir === 1 ? 'next' : 'prev'],
		go: (dir, slid) => step(work.id, dir, slid)
	}}
>
	{#each [around.prev, around.next] as item, i (i)}
		{#if item}
			<div
				class="pointer-events-none absolute hidden w-full group-data-swiping/swipe:block"
				style:top="var(--peek-top, 0px)"
				style:left={i ? 'calc(100% + var(--peek-gap, 2rem))' : undefined}
				style:right={i ? undefined : 'calc(100% + var(--peek-gap, 2rem))'}
				inert
			>
				<MediaSkeleton work={peekOf(item)} bar={false} />
			</div>
		{/if}
	{/each}
	<div class="relative isolate flex flex-col">
		{#if ambient}
			<!-- A faint glow of the poster's colour behind the header, fading into the page -->
			<div
				aria-hidden="true"
				data-ambient
				class="pointer-events-none absolute inset-x-0 -top-10 -z-10 h-[34rem] max-sm:-mx-4 sm:-inset-x-16"
				style:background="radial-gradient(ellipse 36% 46% at 34% 48%, color-mix(in oklab, {ambient} 26%,
				transparent), transparent)"
			></div>
		{/if}
		{#if work.backdropUrl}
			<!-- Edge to edge and up under the header (cancels the gutters and top padding of <main>,
				 plus the header's height, `--header-h` from the app layout); the picture fades
				 out at both ends (`backdrop-fade`: a mask, so it melts into the poster's glow too) -->
			<div
				class="relative overflow-hidden max-sm:-mx-4 max-sm:-mt-[calc(var(--header-h,69px)+2.5rem)] sm:mx-[calc(50%-50vw)] sm:-mt-[calc(var(--header-h,73px)+3rem)]"
			>
				<img
					src={work.backdropUrl}
					alt=""
					referrerpolicy="no-referrer"
					use:blankOnError
					class="h-[calc(13rem+var(--header-h,69px))] w-full bg-surface-2 backdrop-fade object-cover sm:h-[calc(24rem+var(--header-h,73px))] lg:h-[calc(28rem+var(--header-h,73px))]"
				/>
				<!-- Below the header, its right edge on the page's (the header's sign-in / avatar): the
					 trailer (#184), which plays from the picture like a player -->
				<div
					class="pointer-events-none absolute inset-x-0 top-[var(--header-h,69px)] sm:top-[var(--header-h,73px)]"
				>
					<div class="mx-auto flex max-w-(--page-w) justify-end px-4 pt-4 sm:px-6 sm:pt-6">
						{#if extra.trailer}
							<TrailerButton trailer={extra.trailer} title={work.title} onImage />
						{/if}
					</div>
				</div>
			</div>
		{/if}
		{#if work.backdropUrl}<div class="h-2 sm:hidden"></div>{/if}
		<!-- Phones: a smaller poster on the left, title and facts beside it -->
		<section
			class="relative flex items-start gap-x-4 gap-y-6 sm:flex-wrap sm:gap-x-10 {work.backdropUrl
				? 'sm:-mt-44'
				: ''}"
		>
			<!-- Phones: the poster's top on the title's. Wider: it sits on the section's bottom line, with
				 the last line beside it (genres or buttons), however many lines the title takes -->
			<div class="w-28 shrink-0 sm:w-60 sm:self-end {work.backdropUrl ? 'sm:ml-8' : ''}">
				<Poster
					main
					src={entry?.coverUrl ?? entry?.edition?.cover ?? work.posterUrl}
					title={work.title}
					type={work.type}
					class="w-full rounded-xl sm:rounded-2xl {work.backdropUrl
						? 'border-4 border-bg shadow-xl'
						: ''}"
				/>
			</div>
			<div
				class="flex min-w-0 flex-1 flex-col gap-2.5 sm:flex-[1_1_420px] sm:gap-3.5 {work.backdropUrl
					? 'md:pt-48'
					: ''}"
			>
				<!-- Phones: above the poster instead -->
				<div class="flex flex-wrap items-center gap-2 max-sm:hidden">{@render statusTags()}</div>
				<!-- Wide screens: the ratings card floats on the right, level with the title when the title
					 fits beside it on one line, else under the title's first line (a spacer one title line
					 high pushes it down), which keeps the whole width; the rest wraps beside it -->
				<div bind:clientWidth={titleBoxWidth} class="relative flow-root">
					<span
						bind:offsetWidth={titleWidth}
						aria-hidden="true"
						class="pointer-events-none invisible absolute top-0 left-0 whitespace-nowrap max-lg:hidden {titleClass}"
						>{work.title}</span
					>
					{#if !titleFits}
						<div
							aria-hidden="true"
							class="float-right h-[calc(1.05em+1rem)] max-lg:hidden {titleClass}"
						></div>
					{/if}
					{@render ratingsCard()}
					<h1 class="leading-[1.05] text-pretty {titleClass}">
						{work.title}
					</h1>
					<!-- A plain block, not a flex column: each line (facts, genres, buttons) only narrows
						 where it is beside the ratings card, and takes the whole width below it -->
					<div class="mt-2.5 space-y-2.5 sm:mt-3.5 sm:space-y-3.5">
						<!-- Phones: the type and the release status lead the line (no tags line above) -->
						<Marquee class="text-muted">
							<span class="font-semibold sm:hidden {typeText[work.type]}">{m.type[work.type]}</span
							><span class="sm:hidden"
								>{work.status
									? ` · ${
											m.releaseStatus[
												data.nextSeason && ['releasing', 'hiatus'].includes(work.status)
													? 'betweenSeasons'
													: work.status
											]
										}`
									: ''}{headerFacts.length ? ' · ' : ''}</span
							>{headerFacts.join(' · ')}
						</Marquee>
						{#if (data.ratings.count && data.ratings.average !== null) || providerRatings.length}
							<!-- One quiet line: Vulu's rating first, the providers' after it, votes in the tooltip -->
							<!-- Phones: one line that scrolls, like the genres -->
							<div
								class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm max-sm:-mr-4 max-sm:[scrollbar-width:none] max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:pr-4 max-sm:whitespace-nowrap lg:hidden"
								use:edgefade
							>
								{#if data.ratings.count && data.ratings.average !== null}
									<a
										href="#members-title"
										class="flex shrink-0 items-center gap-1 text-muted no-underline hover:text-ink"
										title={m.cards.ratings(data.ratings.count)}
									>
										<span aria-hidden="true" class="text-accent-ink">★</span>
										<span class="font-bold text-ink"
											>{toScale(data.ratings.average, scale)}<span class="sr-only">/{scale}</span
											></span
										>
										<span aria-hidden="true">({data.ratings.count})</span>
										<span class="sr-only">{m.cards.ratings(data.ratings.count)}</span>
									</a>
								{/if}
								{#if providerRatings.length}
									<ul
										class="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 max-sm:flex-nowrap"
										aria-label={m.media.providerRatings}
									>
										{#each providerRatings as r (r.source)}
											{@const votes =
												r.votes !== null
													? m.media.providerVotes(r.source, r.votes, compact.format(r.votes))
													: null}
											<li>
												<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external link -->
												<a
													href={r.url}
													rel="external"
													class="flex items-center gap-1.5 text-muted no-underline hover:text-ink"
													title={[
														m.media.providerRatingTitle(m.media.providerName[r.source]),
														votes
													]
														.filter(Boolean)
														.join(' · ')}
												>
													<ProviderLogo source={r.source} class="h-5 w-auto shrink-0" />
													<span class="sr-only">{m.media.providerName[r.source]}</span>
													<span class="font-bold text-ink"
														>{providerScore(r.score)}<span class="sr-only">/{scale}</span></span
													>
													{#if votes}<span class="sr-only">{votes}</span>{/if}
												</a>
											</li>
										{/each}
									</ul>
								{/if}
							</div>
						{/if}
						{#if extra.genres?.length}
							<!-- Phones: one line that scrolls, out to the screen's right edge -->
							<ul
								class="flex flex-wrap gap-1.5 max-sm:-mr-4 max-sm:[scrollbar-width:none] max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:pr-4"
								aria-label={m.media.genres}
								use:edgefade
							>
								{#each genreNames(extra.genres, i18n.locale) as g (g)}
									<li
										class="shrink-0 rounded-full border border-line bg-surface px-3 py-1 text-[13px] whitespace-nowrap"
									>
										{g}
									</li>
								{/each}
							</ul>
						{/if}
						{#if extra.trailer && !work.backdropUrl}
							<div><TrailerButton trailer={extra.trailer} title={work.title} /></div>
						{/if}
						{#if data.upcoming}
							<p class="flex items-center gap-2 text-sm">
								<svg
									aria-hidden="true"
									class="shrink-0 text-accent-ink"
									width="18"
									height="18"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									><rect x="3" y="5" width="18" height="16" rx="2"></rect><path
										d="M3 10h18M8 3v4M16 3v4"
									></path></svg
								>
								<span
									>{m.media.nextRelease} <strong>{data.upcoming.episode}</strong>, {data.upcoming
										.day}{data.upcoming.time ? m.notify.at(data.upcoming.time) : ''}</span
								>
							</p>
						{:else if data.nextSeason}
							<!-- Announced, no episode dated yet (#152) -->
							<p class="flex items-center gap-2 text-sm">
								<svg
									aria-hidden="true"
									class="shrink-0 text-accent-ink"
									width="18"
									height="18"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									><rect x="3" y="5" width="18" height="16" rx="2"></rect><path
										d="M3 10h18M8 3v4M16 3v4"
									></path></svg
								>
								<span>{m.home.nextSeason(data.nextSeason.number, data.nextSeason.date)}</span>
							</p>
						{/if}
						{#if data.volumes.length}
							<!-- The other volumes of the series in the catalogue (#137), this one highlighted -->
							<nav aria-label={m.media.seriesVolumes} class="flex flex-col gap-1.5">
								<span class="text-xs font-semibold text-muted">{m.media.seriesVolumes}</span>
								<ol class="scroll-row gap-1.5" use:edgefade>
									{#each data.volumes as v (v.mediaId)}
										{@const current = v.mediaId === work.id}
										<li>
											<a
												href={resolve('/(app)/media/[id]', { id: String(v.mediaId) })}
												aria-current={current ? 'page' : undefined}
												aria-label={m.media.volume(v.number)}
												class="{current
													? 'chip-on'
													: 'chip'} min-w-10 justify-center px-3 tabular-nums"
												use:workmenu={{
													work: {
														mediaId: v.mediaId,
														type: work.type,
														title: m.media.volume(v.number),
														posterUrl: v.posterUrl
													},
													disabled: current
												}}>{v.number}</a
											>
										</li>
									{/each}
								</ol>
							</nav>
						{/if}
					</div>
				</div>
			</div>
		</section>
	</div>

	{#if !entry}
		<!-- Not in the library: adding takes the tracking card's place, on every screen, with the next
		     episode in the same compact row as in the tracking card -->
		<div class="flex flex-col gap-3 card p-3.5 sm:p-4">
			<form
				method="post"
				action="?/add"
				use:enhance={async ({ formData, cancel }) => {
					const asked = asksSeenWhen(work.type, work.totalUnits);
					if (data.user && formData.get('status') === 'completed') {
						if (asked) formData.delete('guessWhen');
						const when = await askSeenWhen(work.type, work.totalUnits);
						if (!when) cancel();
						else if (when.before) formData.set('before', when.before);
					}
					return async ({ result, update }) => {
						await update();
						const added = data.entry;
						if (result.type === 'success' && added?.status === 'completed')
							askRating(
								{
									mediaId: work.id,
									title: work.title,
									type: work.type,
									posterUrl: work.posterUrl
								},
								added.score,
								{
									later: true
								}
							);
						if (result.type === 'success' && added) done();
						if (!asked && result.type === 'success' && added?.status === 'completed')
							whenAsked = work.id;
					};
				}}
				class="flex flex-wrap items-center gap-x-4 gap-y-2"
			>
				<!-- Out for more than a year: "already seen" is undated (the series dialog asks instead) -->
				<input type="hidden" name="guessWhen" value="on" />
				<h2 class="sr-only">{m.quickAdd.addToLibrary}</h2>
				{#if !data.user}
					<!-- Signed out: the buttons lead to the login page, say so (after them on wide screens) -->
					<p class="text-sm text-muted max-sm:w-full sm:order-last">
						{m.media.freeAccount}
					</p>
				{/if}
				<div class="flex gap-2 max-sm:w-full">
					<!-- One line each: text sized to fit three buttons on a phone -->
					<button
						name="status"
						value="planned"
						class="btn-accent px-5 whitespace-nowrap max-sm:min-h-10 max-sm:min-w-0 max-sm:flex-auto max-sm:px-2.5 max-sm:text-[13px] max-[22.5rem]:px-1.5 max-[22.5rem]:text-xs"
						>{statusName(m, 'planned', work.type)}</button
					>
					{#if work.type !== 'movie'}
						<button
							name="status"
							value="in_progress"
							class="btn-ghost whitespace-nowrap max-sm:min-h-10 max-sm:min-w-0 max-sm:flex-auto max-sm:px-2.5 max-sm:text-[13px] max-[22.5rem]:px-1.5 max-[22.5rem]:text-xs"
							>{m.status.in_progress}</button
						>
					{/if}
					<button
						name="status"
						value="completed"
						class="btn-ghost whitespace-nowrap max-sm:min-h-10 max-sm:min-w-0 max-sm:flex-auto max-sm:px-2.5 max-sm:text-[13px] max-[22.5rem]:px-1.5 max-[22.5rem]:text-xs"
						>{statusName(m, 'completed', work.type)}</button
					>
				</div>
			</form>
			{#if data.user && nextUp}
				<div class="flex flex-col gap-1.5 border-t border-line pt-3">
					<h2 class="text-[11px] font-bold tracking-widest text-accent-ink uppercase">
						{m.media.upNext}
					</h2>
					<div class="flex items-center gap-3">
						<a
							href={episodeHref(nextUp.id)}
							tabindex="-1"
							aria-hidden="true"
							class="w-16 shrink-0 sm:w-20"
							><Spoiler hidden={spoil} class="rounded-lg"
								><EpisodeStill src={nextUp.stillUrl} class="rounded-lg" /></Spoiler
							></a
						>
						<div class="flex min-w-0 flex-1 flex-col">
							<a
								href={episodeHref(nextUp.id)}
								class="truncate text-sm font-semibold text-ink no-underline hover:underline"
								>{nextUp.label} · {epTitle(nextUp)}</a
							>
							<span class="truncate text-xs text-muted"
								>{[nextUp.airDate, nextUp.runtime && `${nextUp.runtime} min`]
									.filter(Boolean)
									.join(' · ')}</span
							>
						</div>
						<button
							type="button"
							class="btn-accent min-h-9 shrink-0 px-3 text-[13px]"
							disabled={marking}
							aria-busy={marking}
							aria-label={m.media.markLabel(nextUp.label)}
							onclick={() =>
								mark('episode', { episodeId: nextUp.id, seen: 'true' }, nextUp.absolute)}
							><svg
								aria-hidden="true"
								width="15"
								height="15"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="3"
								stroke-linecap="round"
								stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg
							>{m.media.seen}</button
						>
					</div>
					{#if lastAired && lastAired.id !== nextUp.id}
						<!-- Series-wide: a quiet link under the next episode -->
						<button
							type="button"
							class="self-start text-xs font-semibold text-muted underline-offset-2 hover:text-ink hover:underline"
							disabled={marking}
							onclick={() => mark('episode', { episodeId: lastAired.id, seen: 'true' })}
							>{m.media.markAll}</button
						>
					{/if}
				</div>
			{/if}
		</div>
	{/if}

	{#if entry}
		<form
			bind:this={entryForm}
			id="entry"
			method="post"
			action="?/update"
			use:enhance={async ({ action, formData, formElement, cancel }) => {
				const was = data.entry?.status;
				if (action.search === '?/update') {
					const finishing = formData.get('status') === 'completed' && was !== 'completed';
					const when = await askSeenWhen(
						work.type,
						(finishing && total ? total : Number(formData.get('progress'))) - entry.progress
					);
					if (when?.before) formData.set('before', when.before);
					if (!when) {
						// Nothing saved: the card shows the entry as it is
						cancel();
						progress = entry.progress;
						const field = formElement.elements.namedItem('status');
						if (field instanceof HTMLSelectElement) field.value = entry.status;
					}
				}
				return async ({ result, update }) => {
					await update({ reset: false });
					if (action.search === '?/update' && result.type === 'success') toastCompleted(was);
					if (action.search === '?/remove' && result.type === 'success') {
						forgetRating(work.id, 'all');
						done();
					}
					if (action.search === '?/rewatch' && result.type === 'success') done();
				};
			}}
			onchange={() => {
				// A page still on its way goes first
				bookProgress?.flush();
				save();
			}}
			class="overflow-hidden card"
		>
			<h2 class="sr-only">{m.media.tracking}</h2>
			<input type="hidden" name="entryId" value={entry.id} />
			{#if !unit && !readable}<input type="hidden" name="progress" value={entry.progress} />{/if}
			{#if finished}<input type="hidden" name="progress" value={progress} />{/if}
			{#if (!typedSecondary && !readable) || finished}<input
					type="hidden"
					name="progressSecondary"
					value={entry.progressSecondary}
				/>{/if}

			<!-- Compact (Claude Design canvas): the status as one menu, the next step, the rating; what
			     is used rarely sits in the "⋯" menu -->
			<div class="flex flex-col {readable ? 'gap-1.5 px-4 pt-1.5' : 'gap-3 p-3.5 sm:p-4'}">
				<div class="flex items-center gap-1">
					<!-- 32 px to the eye, 44 to the finger -->
					<label class="relative">
						<span
							aria-hidden="true"
							class="absolute inset-x-0 inset-y-1.5 rounded-xl border border-line"
						></span>
						<span class="sr-only">{m.quickAdd.status}</span>
						<span
							aria-hidden="true"
							class="pointer-events-none absolute top-1/2 left-3 size-2 -translate-y-1/2 rounded-full {typeBg[
								work.type
							]}"
						></span>
						<select
							name="status"
							value={entry.status}
							class="relative min-h-11 cursor-pointer appearance-none rounded-xl bg-transparent pr-8 pl-7 text-sm font-semibold text-ink"
						>
							{#each ENTRY_STATUSES as s (s)}
								<option value={s} selected={entry.status === s}
									>{statusName(m, s, work.type)}</option
								>
							{/each}
						</select>
						<svg
							aria-hidden="true"
							width="14"
							height="14"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2.5"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted"
							><path d="m6 9 6 6 6-6"></path></svg
						>
					</label>
					{#if finished && progress && unit}
						<span class="min-w-0 truncate pl-1.5 text-[13px] text-muted tabular-nums"
							>{progress} {progress === 1 ? singular(unit) : unit}</span
						>
					{/if}
					<label
						for="entry-favorite"
						title={m.library.favorite}
						class="ml-auto grid size-11 cursor-pointer place-items-center rounded-full hover:bg-surface-2 {fav
							? 'text-anime'
							: 'text-muted'}"
						><span class="sr-only">{m.library.favorite}</span><svg
							aria-hidden="true"
							width="19"
							height="19"
							viewBox="0 0 24 24"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							class={fav ? 'fill-current' : 'fill-none'}
							><path
								d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"
							></path></svg
						></label
					>
					<button
						type="button"
						aria-label={m.media.moreActions}
						aria-haspopup="dialog"
						class="-mr-2 grid size-11 cursor-pointer place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"
						onclick={() => actions?.showModal()}
						><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"
							><circle cx="5" cy="12" r="1.8"></circle><circle cx="12" cy="12" r="1.8"
							></circle><circle cx="19" cy="12" r="1.8"></circle></svg
						></button
					>
				</div>
				<!-- One input each for the toggles, whichever of their buttons (phone, desktop) is used -->
				<input
					id="entry-favorite"
					name="isFavorite"
					type="checkbox"
					checked={fav}
					onchange={(e) => (fav = e.currentTarget.checked)}
					class="sr-only"
				/>
				<input
					id="entry-private"
					name="isPrivate"
					type="checkbox"
					checked={hidden}
					onchange={(e) => (hidden = e.currentTarget.checked)}
					class="sr-only"
				/>
				{#if airs}
					<input type="hidden" name="notInterestedField" value="1" />
					<input
						id="entry-muted"
						name="notInterested"
						type="checkbox"
						checked={muted}
						onchange={(e) => (muted = e.currentTarget.checked)}
						class="sr-only"
					/>
				{/if}
				<input
					bind:this={startedInput}
					name="startedOn"
					type="date"
					value={entry.startedOn ?? ''}
					tabindex="-1"
					aria-hidden="true"
					class="sr-only"
				/>
				{#if editableTotal}<input
						type="hidden"
						name="totalUnitsOverride"
						value={entry.totalUnitsOverride ?? ''}
					/>{/if}

				{#if readable}
					{#key work.id}
						<BookProgress
							bind:this={bookProgress}
							mediaId={work.id}
							entry={readable}
							unit={byChapter ? 'chapters' : 'pages'}
							{total}
							pages={bookPages}
							{chapters}
							copy={copyFacts}
							oncopy={() => (copyOpen = true)}
							ontotal={setTotal}
							oncompleted={(score) =>
								askRating(
									{
										mediaId: work.id,
										title: work.title,
										type: work.type,
										posterUrl: work.posterUrl
									},
									score,
									{ later: true }
								)}
							onundone={() => forgetRating(work.id)}
						/>
					{/key}
				{:else if unit && !finished}
					<div class="flex flex-col gap-2">
						{#if nextUp}
							<div class="flex items-center gap-3">
								<a
									href={episodeHref(nextUp.id)}
									tabindex="-1"
									aria-hidden="true"
									class="w-16 shrink-0 sm:w-20"
									><Spoiler hidden={spoil} class="rounded-lg"
										><EpisodeStill src={nextUp.stillUrl} class="rounded-lg" /></Spoiler
									></a
								>
								<div class="flex min-w-0 flex-1 flex-col">
									<a
										href={episodeHref(nextUp.id)}
										aria-label="{m.media.upNext} · {nextUp.label} · {epTitle(nextUp)}"
										class="truncate text-sm font-semibold text-ink no-underline hover:underline"
										>{nextUp.label} · {epTitle(nextUp)}</a
									>
									<span class="truncate text-xs text-muted"
										>{position
											? [
													m.media.seasonCount(position.season, position.seen, position.count),
													total && progress < total && work.runtimeMinutes
														? m.media.leftAbout(duration((total - progress) * work.runtimeMinutes))
														: null
												]
													.filter(Boolean)
													.join(' · ')
											: [nextUp.airDate, nextUp.runtime && `${nextUp.runtime} min`]
													.filter(Boolean)
													.join(' · ')}</span
									>
								</div>
								<button
									type="button"
									class="btn-accent min-h-9 shrink-0 px-3 text-[13px]"
									disabled={marking}
									aria-busy={marking}
									aria-label={m.media.markLabel(nextUp.label)}
									onclick={() =>
										mark('episode', { episodeId: nextUp.id, seen: 'true' }, nextUp.absolute)}
									><svg
										aria-hidden="true"
										width="15"
										height="15"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="3"
										stroke-linecap="round"
										stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg
									>{m.media.seen}</button
								>
							</div>
						{:else if data.nextSeason && entry.status !== 'completed' && lastAired && progress >= (lastAired.absolute ?? 0)}
							<!-- Caught up between seasons: up to date, not paused (#152) -->
							<p class="flex flex-col gap-0.5">
								<span class="text-[11px] font-bold tracking-widest text-accent-ink uppercase"
									>{m.home.upToDate}</span
								>
								<span class="text-sm text-muted"
									>{m.home.nextSeason(data.nextSeason.number, data.nextSeason.date)}</span
								>
							</p>
						{/if}
						{#if position && nextUp}
							<input type="hidden" name="progress" value={progress} />
						{:else}
							<div class="flex items-center gap-3">
								{#if !position}<label for="progress" class="sr-only"
										>{m.quickAdd.progress} · {unit}</label
									>{/if}
								<p
									class="flex min-w-0 items-baseline gap-1.5 font-display text-[22px] leading-none font-extrabold tabular-nums"
								>
									{#if position}
										<!-- Series: the season being watched; episodes are marked in the list below -->
										<input type="hidden" name="progress" value={progress} />
										<span>S{position.season}</span>
										<span class="font-sans text-[15px] font-semibold text-muted">·</span>
										<span
											><span class="font-sans text-[15px] font-semibold text-muted"
												>{m.home.ep}</span
											>
											{position.seen}</span
										>
										<span class="truncate font-sans text-[15px] font-semibold text-muted"
											>/ {position.count}</span
										>
									{:else}
										<input
											id="progress"
											name="progress"
											type="number"
											min="0"
											max={total ?? undefined}
											bind:value={progress}
											style:width="{String(progress).length + 0.6}ch"
											class="rounded-lg bg-transparent text-right outline-offset-4"
										/>
										<span class="truncate font-sans text-[15px] font-semibold text-muted"
											>{#if total || editingTotal}/ {#if editableTotal && editingTotal}<input
														type="number"
														min="1"
														value={total ?? data.chapterHint?.chapters ?? ''}
														aria-label={m.media.editionUnits(unit ?? '')}
														style:width="{String(total).length + 1.5}ch"
														class="rounded bg-transparent tabular-nums"
														{@attach (el) => el.select()}
														onchange={(e) => e.stopPropagation()}
														onkeydown={(e) => {
															if (e.key === 'Enter') {
																e.preventDefault();
																e.currentTarget.blur();
															} else if (e.key === 'Escape') commitTotal(e.currentTarget, false);
														}}
														onblur={(e) => editingTotal && commitTotal(e.currentTarget, true)}
													/>{:else if editableTotal}<button
														type="button"
														class="cursor-text"
														aria-label={total
															? m.media.editionUnits(unit ?? '')
															: m.books.setChapters}
														onclick={() => (editingTotal = true)}>{total ?? '?'}</button
													>{:else}{total}{/if}{/if}
											{unit}</span
										>
									{/if}
								</p>
								{#if !nextUp}
									<button
										type="button"
										class="ml-auto btn-accent min-h-9 shrink-0 px-3 text-[13px]"
										onclick={() => setProgress(progress + 1)}
										>+1<span class="max-[360px]:sr-only">{singular(unit)}</span></button
									>
								{/if}
							</div>
						{/if}
						{#if position}
							<Progress
								value={position.seen}
								max={position.count}
								label={m.media.seasonProgress(position.season)}
							/>
							{#if !nextUp}<span class="text-xs text-muted tabular-nums"
									>{m.media.seasonLine(
										position.season,
										Math.round((position.seen / position.count) * 100),
										`${progress}${total ? `/${total}` : ''} ${unit}`
									)}{#if total && progress < total && work.runtimeMinutes}
										{` · ${m.media.leftAbout(duration((total - progress) * work.runtimeMinutes))}`}{/if}</span
								>{/if}
						{:else if total}
							<!-- Drag to set the progress (#138): the figure follows, saved on release -->
							<input
								type="range"
								min="0"
								max={total}
								step="1"
								value={progress}
								aria-label={m.quickAdd.progress}
								aria-valuetext={`${progress} / ${total} ${unit}`}
								data-no-swipe
								style:--pct="{(progress / total) * 100}%"
								class="progress-slider"
								oninput={(e) => {
									e.stopPropagation();
									progress = Number(e.currentTarget.value);
								}}
								onchange={(e) => {
									// The form saves on change: only once the finger or the mouse lets go
									e.stopPropagation();
									setProgress(Number(e.currentTarget.value));
								}}
							/>
							<span class="text-xs text-muted"
								>{Math.round((progress / total) * 100)} %{#if progress < total}
									· {m.media.left(total - progress)}{#if work.runtimeMinutes}, {m.media.about(
											duration((total - progress) * work.runtimeMinutes)
										)}{/if}<span class="max-sm:hidden">
										· {m.media.next}
										<strong class="text-ink">{singular(unit)} {progress + 1}</strong></span
									>{/if}</span
							>
						{/if}
						{#if typedSecondary}
							<label class="flex items-center gap-2 text-[13px] text-muted">
								{capitalize(typedSecondary)}
								<input
									name="progressSecondary"
									type="number"
									min="0"
									value={entry.progressSecondary}
									class="field min-h-9 w-20 px-2"
								/>
								{#if work.totalUnitsSecondary}{m.media.outOf(work.totalUnitsSecondary)}{/if}
							</label>
						{/if}
					</div>
				{/if}

				<!-- The one place to rate (stars save at once); the review is written in the rating sheet -->
				<!-- A book being read is rated at the end (asked then), or from the "⋯" menu -->
				{#if readable && !['completed', 'dropped'].includes(readable.status)}
					<input type="hidden" name="score" value={score ?? ''} />
				{:else}
					<div class="flex items-center gap-2">
						<span class="sr-only">{m.quickAdd.myRating}</span>
						<StarRating {rated} onrate={rate} size={22} />
						<input type="hidden" name="score" value={score ?? ''} />
						{#if score != null}<span class="text-[13px] font-bold tabular-nums"
								>{score}<span class="font-normal text-muted">/{scale}</span></span
							>{/if}
						<button
							type="button"
							class="ml-auto min-h-9 cursor-pointer text-[13px] {entry.review
								? 'font-semibold text-ink'
								: 'text-muted hover:text-ink'}"
							onclick={openReview}
							>{#if entry.review}{m.media.myReview}&nbsp;›{:else}✎ {m.media
									.writeReview}{/if}</button
						>
					</div>
				{/if}

				<!-- The details on one quiet line, each part a click away from its editor -->
				{#if whenChoice || completionLabel || runsLabel || editionLabel}
					<!-- One cell for both lines: one fades out, then the other in, and the card keeps its height -->
					<div class="-mt-2 grid grid-cols-1">
						{#if whenChoice}
							<WatchedWhen
								type={work.type}
								choice={whenChoice}
								busy={viewBusy}
								restart={entry}
								onpick={setWhen}
								onother={() => editCompletion(dateTarget)}
								onleave={() => (whenAsked = null)}
								class="col-start-1 row-start-1"
							/>
						{:else if completionLabel || runsLabel || editionLabel}
							<div
								in:fade={{ delay: motion(150), duration: motion(250) }}
								class="col-start-1 row-start-1 flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted sm:text-sm"
							>
								{#if completionLabel}
									<button
										type="button"
										class="min-h-9 cursor-pointer font-semibold text-ink hover:underline"
										onclick={() => editCompletion(dateTarget)}>{completionLabel}</button
									>
								{/if}
								{#if runsLabel}
									<span aria-hidden="true">·</span>
									<a
										href="#views-title"
										class="inline-flex min-h-9 items-center font-semibold text-ink no-underline hover:underline"
										>{runsLabel}&nbsp;›</a
									>
								{/if}
								{#if editionLabel}
									<span aria-hidden="true">·</span>
									<button
										type="button"
										class="min-h-9 cursor-pointer hover:text-ink"
										onclick={() => (editingTotal = true)}>{editionLabel}</button
									>
								{/if}
								{#if entry.status === 'completed'}
									<!-- "I rewatched it" at the end of the line it adds to -->
									<button
										type="button"
										class="ml-auto btn-ghost min-h-9 rounded-lg px-3 text-[13px]"
										onclick={() => editCompletion({ ...dateTarget, add: true })}
										><svg
											aria-hidden="true"
											width="14"
											height="14"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											stroke-width="2"
											stroke-linecap="round"
											stroke-linejoin="round"
											><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"></path><path d="M21 3v5h-5"
											></path><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"></path><path d="M3 21v-5h5"
											></path></svg
										>{m.views.add(read)}</button
									>
								{/if}
							</div>
						{/if}
					</div>
				{/if}

				{#if goOn}
					{#await goOn}
						<!-- Room for the line: the card keeps its height once it comes -->
						<div class="border-t border-line pt-3" aria-hidden="true">
							<div class="h-5 w-3/5 shimmer rounded-md"></div>
						</div>
					{:then next}
						{#if next.length || data.nextSeason}
							<div
								class="flex flex-wrap items-baseline gap-x-2 border-t border-line pt-3 text-sm leading-5"
								data-go-on
							>
								<span class="text-muted">{m.media.goOn}</span>
								{#if data.nextSeason}<span class="font-semibold"
										>{m.home.nextSeason(data.nextSeason.number, data.nextSeason.date)}</span
									>{/if}
								{#each next as w, i (`${w.provider}:${w.externalId}`)}
									{#if i || data.nextSeason}<span aria-hidden="true" class="text-muted">·</span
										>{/if}
									<!-- eslint-disable svelte/no-navigation-without-resolve -- resolved, plus a query -->
									<a
										href={w.mediaId !== null
											? resolve('/(app)/media/[id]', { id: String(w.mediaId) })
											: `${resolve('search')}?q=${encodeURIComponent(w.title)}`}
										class="max-w-full truncate font-semibold text-ink no-underline hover:underline"
										onclick={(e) => {
											if (w.mediaId !== null) return;
											e.preventDefault();
											void openResult(w);
										}}>{w.title}</a
									>
									<!-- eslint-enable svelte/no-navigation-without-resolve -->
								{/each}
							</div>
						{/if}
					{/await}
				{/if}

				{#if muted}
					<p class="flex items-start gap-2 text-[13px] text-muted">
						<svg
							aria-hidden="true"
							width="16"
							height="16"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							class="mt-0.5 shrink-0"><path d={BELL_OFF} /></svg
						>{m.media.mutedNote}
					</p>
				{/if}
				<!-- Confirmed in the page: native confirm() is blocked in some browsers and webviews -->
				{#if confirmRemove}
					<div
						class="flex flex-wrap items-center gap-2 rounded-xl border border-line p-3 max-md:flex-col max-md:items-stretch"
					>
						<p class="text-sm md:mr-auto">{m.media.removeQ}</p>
						<button formaction="?/remove" class="btn bg-danger text-sm text-bg"
							>{m.lists.remove}</button
						>
						<button type="button" class="btn-ghost text-sm" onclick={() => (confirmRemove = false)}
							>{m.common.cancel}</button
						>
					</div>
				{/if}
			</div>
			{#if form?.error}<p role="alert" class="px-4 pb-3 text-[13px] text-danger sm:px-5">
					{form.error}
				</p>{/if}
			<!-- Saving is instant and visible in the card itself: announced to screen readers only -->
			{#if form?.saved}<p role="status" class="sr-only">{m.common.saved}.</p>{/if}
		</form>
		<!-- What the card no longer shows: a sheet on phones, a centred dialog on wider screens -->
		<dialog
			bind:this={actions}
			use:sheetdrag
			aria-labelledby="actions-title"
			onclick={(e) => e.target === actions && actions.close()}
			class="border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/60 max-md:fixed max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:m-0 max-md:w-full max-md:max-w-none max-md:rounded-t-[26px] max-md:border-t md:m-auto md:w-[26rem] md:rounded-2xl md:border"
		>
			<div
				class="flex flex-col p-4 pb-[var(--sheet-pb,calc(1.5rem+env(safe-area-inset-bottom)))] sm:p-5"
			>
				<span aria-hidden="true" class="mb-2 h-1.5 w-10 self-center rounded-full bg-line md:hidden"
				></span>
				<div class="flex items-center justify-between gap-3 pb-2">
					<h2 id="actions-title" class="truncate font-display text-lg font-bold">{work.title}</h2>
					<button
						type="button"
						class="-mr-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:text-ink"
						aria-label={m.common.close}
						onclick={() => actions?.close()}
						><svg
							aria-hidden="true"
							width="20"
							height="20"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2.2"
							stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"></path></svg
						></button
					>
				</div>
				<ul class="flex flex-col">
					<li>
						<ShareButton
							title={work.title}
							path={sharePath}
							class="flex min-h-12 w-full cursor-pointer items-center gap-3 border-t border-line text-left text-[15px] text-ink no-underline"
							>{m.common.share}</ShareButton
						>
					</li>
					{#if !entry.isPrivate && data.user}
						<li>
							<StoryButton
								href="{resolve('/(app)/media/[id]/card.png', {
									id: String(work.id)
								})}?par={encodeURIComponent(data.user.username)}&format=story"
								file="vulu-{work.id}.png"
								title={work.title}
								class="flex min-h-12 w-full cursor-pointer items-center gap-3 border-t border-line text-left text-[15px] text-ink no-underline"
							/>
						</li>
					{/if}
					<li>
						<button
							type="button"
							class="flex min-h-12 w-full cursor-pointer items-center gap-3 border-t border-line text-left text-[15px] text-ink no-underline"
							aria-pressed={hidden}
							onclick={() => toggle(() => (hidden = !hidden))}
							>{m.media.hide}{#if hidden}<span class="ml-auto text-accent-ink" aria-hidden="true"
									>✓</span
								>{/if}</button
						>
					</li>
					{#if airs}
						<li>
							<button
								type="button"
								class="flex min-h-12 w-full cursor-pointer items-center gap-3 border-t border-line text-left text-[15px] text-ink no-underline"
								title={m.library.notInterestedHint}
								onclick={() => toggle(() => (muted = !muted))}
								>{muted ? m.entryMenu.interested : m.media.notInterested}</button
							>
						</li>
					{/if}
					{#if readable}
						<li>
							<button
								type="button"
								class="flex min-h-12 w-full cursor-pointer items-center gap-3 border-t border-line text-left text-[15px] text-ink no-underline"
								onclick={() => {
									actions?.close();
									openReview();
								}}
								>{entry.review ? m.media.myReview : m.media.writeReview}<span
									class="ml-auto text-sm text-muted tabular-nums"
									>{score != null ? `★ ${score}/${scale}` : '☆'}</span
								></button
							>
						</li>
					{/if}
					{#if unit && progress > 0 && !readable}
						<li>
							<button
								type="button"
								class="flex min-h-12 w-full cursor-pointer items-center gap-3 border-t border-line text-left text-[15px] text-ink no-underline"
								onclick={() => setProgress(progress - 1)}
								>{m.media.minusOne}<span class="ml-auto text-sm text-muted tabular-nums"
									>{progress} → {progress - 1}</span
								></button
							>
						</li>
					{/if}
					{#if work.type !== 'movie' && entry.status !== 'planned'}
						<li>
							<button
								type="button"
								class="flex min-h-12 w-full cursor-pointer items-center gap-3 border-t border-line text-left text-[15px] text-ink no-underline"
								onclick={() => {
									actions?.close();
									startedInput?.showPicker?.();
								}}
								>{m.media.startDate}<span class="ml-auto text-sm text-muted"
									>{entry.startedOn ? dayFormat.format(new Date(entry.startedOn)) : '—'}</span
								></button
							>
						</li>
					{/if}
					<li class="border-t border-line">
						<details open={!!entry.notes}>
							<summary class="flex min-h-12 cursor-pointer items-center gap-1.5 text-[15px]"
								>{m.media.notes}
								<span class="text-sm text-muted">· {m.media.notesHelp}</span></summary
							>
							<textarea
								form="entry"
								name="notes"
								rows="3"
								aria-label={m.media.notes}
								onchange={save}
								class="mb-3 field w-full py-2.5">{entry.notes ?? ''}</textarea
							>
						</details>
					</li>
					<li>
						<button
							type="button"
							class="flex min-h-12 w-full cursor-pointer items-center gap-3 border-t border-line text-left text-[15px] text-danger no-underline"
							onclick={() => {
								actions?.close();
								confirmRemove = true;
							}}>{m.media.removeFromLibrary}</button
						>
					</li>
				</ul>
			</div>
		</dialog>
	{/if}

	{#if sections.length > 2}<SectionNav items={sections} label={m.media.sections} />{/if}

	<div class="flex flex-wrap items-start gap-x-12 gap-y-10">
		<div class="flex min-w-0 flex-[999_1_560px] flex-col gap-10">
			{#if work.overview}
				<section aria-labelledby="synopsis-title" class="flex flex-col gap-3">
					<h2 id="synopsis-title" class="h2">{m.media.synopsis}</h2>
					<p
						id="synopsis"
						lang={data.synopsisNote === 'english' ? 'en' : undefined}
						class="max-w-[64ch] whitespace-pre-line {expanded ? '' : 'line-clamp-5'}"
					>
						{work.overview}
					</p>
					{#if work.overview.length > 400}
						<button
							type="button"
							aria-expanded={expanded}
							aria-controls="synopsis"
							class="min-h-8 cursor-pointer self-start text-sm font-semibold text-accent-ink"
							onclick={() => (expanded = !expanded)}
							>{expanded ? m.media.less : m.media.more}</button
						>
					{/if}
					{#if data.synopsisNote}
						<p class="-mt-1 text-[13px] text-muted">{m.media.synopsisNote[data.synopsisNote]}</p>
					{/if}
				</section>
			{/if}

			{#if shelves}{#await shelves.related}
					<section aria-labelledby="related-title" class="flex flex-col gap-3.5">
						<h2 id="related-title" class="h2">{m.media.related}</h2>
						<ShelfSkeleton label={m.media.relatedLoading} noteLines={2} />
					</section>
				{:then list}
					{#if list?.length}
						<section aria-labelledby="related-title" class="flex flex-col gap-3.5">
							<h2 id="related-title" class="h2">{m.media.related}</h2>
							<MediaShelf
								items={list.map((r) => ({
									...r,
									key: `${r.provider}:${r.externalId}`,
									note: relatedNote(r)
								}))}
								label={m.media.related}
							/>
						</section>
					{/if}
				{/await}{/if}

			{#if extra.credits && (extra.credits.crew.length || extra.credits.cast.length)}
				<CreditsRow credits={extra.credits} type={work.type} />
			{/if}

			{#if chapters && (!readable || readable.status === 'completed')}
				<!-- While it is read, they are in the tracking card -->
				<section aria-labelledby="chapters-title" class="flex flex-col gap-3.5">
					<h2 id="chapters-title" class="h2">{m.books.chaptersTitle}</h2>
					<ol class="grid gap-x-6 sm:grid-cols-2">
						{#each chapters as c, i (i)}
							<li class="flex min-h-11 min-w-0 items-center gap-3 border-b border-line text-sm">
								<span class="w-7 shrink-0 text-right text-[13px] text-muted tabular-nums"
									>{i + 1}</span
								>
								<span class="min-w-0 flex-1 truncate">{c.title || m.books.chapter(i + 1)}</span>
							</li>
						{/each}
					</ol>
				</section>
			{/if}

			{#if showGrid && total && unit}
				<section aria-labelledby="units-title" class="flex flex-col gap-3.5">
					<div class="flex flex-wrap items-baseline justify-between gap-3">
						<h2 id="units-title" class="scroll-mt-20 h2">{capitalize(unit)}</h2>
						<span class="text-[13px] text-muted">{m.media.gridHelp(singular(unit))}</span>
					</div>
					<ol
						class="grid grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-1.5"
						onmouseleave={() => (previewTo = 0)}
						onfocusout={() => (previewTo = 0)}
					>
						{#each Array.from({ length: total }, (_, i) => i + 1) as n (n)}
							{@const preview = n > progress && n <= previewTo}
							<li>
								<button
									type="button"
									aria-label="{capitalize(singular(unit))} {n}{n <= progress
										? `, ${m.media.seenShort}`
										: n === progress + 1
											? `, ${m.media.nextShort}`
											: ''}"
									class="h-11 w-full cursor-pointer rounded-[10px] text-sm font-semibold tabular-nums motion-safe:transition-colors {n <=
									progress
										? 'bg-accent text-on-accent'
										: preview
											? 'bg-accent/35 text-ink'
											: 'bg-surface-2 text-muted'}"
									onmouseenter={() => (previewTo = n)}
									onfocus={() => (previewTo = n)}
									onclick={() => {
										previewTo = 0;
										setProgress(n);
									}}>{n}</button
								>
							</li>
						{/each}
					</ol>
				</section>
			{/if}

			{#if season}
				{@const left = season.episodes.filter((e) => e.aired && !e.seen)}
				<section aria-labelledby="episodes-title" class="flex flex-col gap-3.5">
					<div class="flex flex-wrap items-baseline justify-between gap-3">
						<h2 id="episodes-title" class="scroll-mt-20 h2">{m.media.episodes}</h2>
						{#if data.user}
							<span class="text-[13px] text-muted">{m.media.tickHelp}</span>
						{/if}
					</div>
					<div class="flex flex-wrap items-center gap-x-5 gap-y-3">
						{#if data.seasons.length > 1}
							<label class="relative flex min-w-0 items-center">
								<span class="sr-only">{m.media.seasonWord}</span>
								<select
									value={season.id}
									onchange={(e) => (seasonPick = Number(e.currentTarget.value))}
									class="field max-w-full cursor-pointer appearance-none pr-10 font-semibold"
								>
									{#each data.seasons as s (s.id)}
										<option value={s.id}>{seasonName(s)}</option>
									{/each}
								</select>
								<svg
									aria-hidden="true"
									class="pointer-events-none absolute right-3.5 text-muted"
									width="18"
									height="18"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg
								>
							</label>
						{:else if season.number !== null}
							<h3 class="font-semibold">{seasonName(season)}</h3>
						{/if}
						{#if data.user}
							<div class="flex min-w-48 flex-1 items-center gap-3">
								<div class="flex-1">
									<Progress
										value={season.seen}
										max={season.episodes.length}
										label={m.media.seasonSeen}
									/>
								</div>
								<span class="text-[13px] whitespace-nowrap text-muted tabular-nums"
									>{season.seen} / {season.episodes.length} {m.home.seen}</span
								>
							</div>
						{/if}
					</div>
					{#if data.user && left.length}
						<button
							type="button"
							class="btn-ghost self-start text-sm"
							disabled={marking}
							onclick={() => mark('season', { seasonId: season.id })}
							>{m.media.markSeason(season.number)}</button
						>
					{/if}
					<ol
						class="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line"
					>
						{#each season.episodes as e (e.id)}
							{@const isNext = nextUp?.id === e.id}
							<!-- The whole row opens the episode (its title link covers it); the tick stays on top -->
							<li
								class="group relative flex items-center gap-3 px-3 py-2.5 hover:bg-surface-2 has-[a:focus-visible]:bg-surface-2 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-accent motion-safe:transition-colors sm:px-4 {e.aired
									? ''
									: 'opacity-60'} {isNext ? 'bg-accent/10' : ''}"
							>
								{#if data.user}
									<button
										type="button"
										aria-pressed={e.seen}
										aria-label={m.media.tick(e.number, epTitle(e), e.seen)}
										disabled={marking || !e.aired}
										class="relative z-10 mr-1 grid size-6 shrink-0 cursor-pointer place-items-center rounded-full border-2 before:absolute before:-inset-2.5 before:content-[''] disabled:cursor-default motion-safe:transition-colors {e.seen
											? 'border-accent bg-accent text-on-accent'
											: 'border-line text-transparent hover:border-accent'}"
										onclick={() => mark('episode', { episodeId: e.id, seen: String(!e.seen) })}
										><svg
											aria-hidden="true"
											width="12"
											height="12"
											viewBox="0 0 24 24"
											fill="none"
											stroke="currentColor"
											stroke-width="3"
											stroke-linecap="round"
											stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"></path></svg
										></button
									>
								{/if}
								<span class="hidden w-28 shrink-0 sm:block"
									><Spoiler hidden={spoil && !e.seen} class="rounded-lg"
										><EpisodeStill src={e.stillUrl} /></Spoiler
									></span
								>
								<span class="w-7 shrink-0 text-sm font-semibold text-muted tabular-nums"
									>{e.number}</span
								>
								<span class="flex min-w-0 flex-1 flex-col">
									<span class="flex min-w-0 items-center gap-2">
										<a
											href={episodeHref(e.id)}
											class="truncate font-semibold text-ink no-underline outline-none after:absolute after:inset-0"
											>{epTitle(e)}</a
										>
										{#if isNext}
											<span
												class="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold text-on-accent"
												>{m.media.upNextShort}</span
											>
										{/if}
									</span>
									<span class="text-xs {e.seen && e.seenOn ? 'text-success' : 'text-muted'}"
										>{#if !e.aired}{m.media.airs(
												e.airDate ?? ''
											)}{:else if e.seen && e.seenOn}{m.media.seenOn(e.seenOn)}{:else}{[
												e.airDate,
												e.runtime && `${e.runtime} min`
											]
												.filter(Boolean)
												.join(' · ')}{/if}</span
									>
								</span>
								{#if e.average !== null}
									<span
										class="shrink-0 text-[13px] text-muted tabular-nums"
										title={m.media.community}>★ {toScale(e.average, scale)}</span
									>
								{/if}
								<span
									aria-hidden="true"
									class="hidden size-9 shrink-0 place-items-center text-muted group-hover:text-ink motion-safe:transition-colors sm:grid"
									><svg
										aria-hidden="true"
										width="18"
										height="18"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										stroke-width="2"
										stroke-linecap="round"
										stroke-linejoin="round"><path d="m9 6 6 6-6 6"></path></svg
									></span
								>
							</li>
						{/each}
					</ol>
				</section>
			{/if}
		</div>

		<aside class="flex min-w-0 flex-[1_1_320px] flex-col gap-8">
			{#if entry && runs}
				<!-- Every finished viewing, newest first; the same timeline as the journal below -->
				<section aria-labelledby="views-title" class="flex flex-col gap-3.5">
					<div class="flex items-baseline justify-between gap-3">
						<h2 id="views-title" class="h2">{m.views.title(read)}</h2>
						<span class="text-[13px] text-muted">{m.views.count(runs, read)}</span>
					</div>
					<ol>
						{#if rewatching}
							<li class="flex gap-3.5">
								<div class="flex w-3 shrink-0 flex-col items-center" aria-hidden="true">
									<span class="mt-1.5 size-2.5 rounded-full border-2 border-accent"></span>
									<span class="mt-1 w-0.5 flex-1 bg-line"></span>
								</div>
								<div class="pb-4">
									<p class="font-semibold">{m.views.inProgress(read)}</p>
									{#if entry.startedOn}<p class="text-[13px] text-muted">
											{m.views.since(dayFormat.format(new Date(entry.startedOn)))}
										</p>{/if}
								</div>
							</li>
						{/if}
						{#each data.views as v (v.id)}
							<li class="flex gap-3.5">
								<div class="flex w-3 shrink-0 flex-col items-center" aria-hidden="true">
									<span class="mt-1.5 size-2.5 rounded-full bg-success"></span>
									<span class="mt-1 w-0.5 flex-1 bg-line"></span>
								</div>
								<div class="flex min-w-0 flex-1 flex-col pb-4">
									<p class="font-semibold">
										{v.current && completionLabel ? completionLabel : v.when}
									</p>
									<p class="flex gap-3 text-[13px] text-muted">
										<button
											type="button"
											class="cursor-pointer hover:text-ink"
											onclick={() =>
												editCompletion(v.current ? dateTarget : { ...dateTarget, eventId: v.id })}
											>{m.views.change}</button
										>
										{#if !v.current}
											<button
												type="button"
												class="cursor-pointer hover:text-danger"
												disabled={viewBusy}
												onclick={() => removeView(v.id)}>{m.views.remove}</button
											>
										{/if}
									</p>
								</div>
							</li>
						{/each}
						{#if runs > data.views.length}
							<li class="flex gap-3.5 text-[13px] text-muted">
								<div class="flex w-3 shrink-0 justify-center" aria-hidden="true">
									<span class="mt-1.5 size-2.5 rounded-full bg-line"></span>
								</div>
								<p class="pb-4">{m.views.undated(runs - data.views.length)}</p>
							</li>
						{/if}
					</ol>
					<div class="flex flex-wrap gap-2">
						{#if entry.status === 'completed' && work.type !== 'movie'}
							<button
								type="button"
								class="btn-ghost min-h-9 text-[13px]"
								disabled={viewBusy}
								onclick={rewatchNow}>{m.rewatch[work.type].verb}</button
							>
						{/if}
						{#if entry.status !== 'completed'}
							<!-- Completed works have "I rewatched it" in the card -->
							<button
								type="button"
								class="btn-ghost min-h-9 text-[13px]"
								onclick={() => editCompletion({ ...dateTarget, add: true })}
								>{m.views.addBefore(read)}</button
							>
						{/if}
					</div>
				</section>
			{/if}

			{#if entry && data.journal.length}
				<section aria-labelledby="journal-title" class="flex flex-col gap-3.5">
					<div class="flex flex-col gap-1">
						<h2 id="journal-title" class="scroll-mt-20 h2">{m.media.journal}</h2>
						<p class="text-[13px] text-muted">{m.media.journalNote}</p>
					</div>
					<ol>
						{#each data.journal as e (e.id)}
							{@const ep = journalEpisode(e)}
							{#if pendingForget[e.id]}
								<li class="flex gap-3.5" aria-live="polite">
									<div class="flex w-3 shrink-0 flex-col items-center" aria-hidden="true">
										<span class="mt-1.5 size-2.5 rounded-full border-2 border-line"></span>
										<span class="mt-1 w-0.5 flex-1 bg-line"></span>
									</div>
									<p class="flex flex-wrap items-baseline gap-x-3 pb-4 text-[13px] text-muted">
										<span class="line-through">{journalLabel(e)}</span>
										<span
											>{pendingForget[e.id].rewind && rewindTo
												? rewindTo.done
												: m.media.journalDeleted}</span
										>
										<button
											type="button"
											class="cursor-pointer font-semibold text-accent hover:underline"
											onclick={() => undoForget(e.id)}>{m.media.journalUndo}</button
										>
									</p>
								</li>
							{:else}
								<li
									class="relative flex gap-3.5"
									use:longpress={{
										onpress: () => (journalMenu = e.id),
										ignore: 'a, button'
									}}
								>
									<div class="flex w-3 shrink-0 flex-col items-center" aria-hidden="true">
										<span class="mt-1.5 size-2.5 rounded-full {journalDot[e.kind] ?? 'bg-accent'}"
										></span>
										<span class="mt-1 w-0.5 flex-1 bg-line"></span>
									</div>
									{#if ep}
										<a
											href={episodeHref(ep.id)}
											tabindex="-1"
											aria-hidden="true"
											class="mb-4 w-20 shrink-0 self-start"
											><EpisodeStill src={ep.stillUrl} class="rounded-md" /></a
										>
									{/if}
									<div class="min-w-0 flex-1 pb-4">
										<p class="font-semibold">
											{#if ep}<a
													href={episodeHref(ep.id)}
													class="text-ink no-underline hover:underline">{journalLabel(e)}</a
												>{:else}{journalLabel(e)}{/if}
										</p>
										<p class="text-[13px] text-muted">
											{[e.when, sourceLabel[e.source]].filter(Boolean).join(' · ')}
										</p>
										{#if journalMenu === e.id}
											<p class="mt-1.5 flex flex-wrap items-center gap-2 text-[13px]">
												{#if e.kind === 'completed'}
													<span class="text-muted">{m.media.journalViewing}</span>
												{:else}
													<button
														type="button"
														class="btn-ghost min-h-8 text-[13px] text-danger"
														onclick={() => forget(e)}>{m.media.journalDelete}</button
													>
													{#if data.rewind?.rowId === e.id && rewindTo}
														<button
															type="button"
															class="btn-ghost min-h-8 text-[13px] text-danger"
															onclick={() => forget(e, true)}>{rewindTo.ask}</button
														>
													{/if}
												{/if}
												<button
													type="button"
													class="btn-ghost min-h-8 text-[13px]"
													onclick={() => (journalMenu = null)}>{m.media.journalCancel}</button
												>
											</p>
										{/if}
									</div>
									<button
										type="button"
										class="-mt-1 size-8 shrink-0 cursor-pointer self-start rounded-full text-muted hover:bg-line/50 hover:text-ink"
										aria-label={m.media.journalMenu}
										aria-expanded={journalMenu === e.id}
										onclick={() => (journalMenu = journalMenu === e.id ? null : e.id)}>⋯</button
									>
								</li>
							{/if}
						{/each}
					</ol>
					{#if clearAsk}
						<form
							method="post"
							action="?/clearJournal"
							class="flex flex-col gap-2 card p-3 text-[13px]"
							use:enhance={() => {
								for (const rowId of [...forgetTimers.keys()]) undoForget(rowId);
								return async ({ result, update }) => {
									clearAsk = false;
									await update();
									if (result.type === 'success') done();
									else toastError(m.media.journalFailed);
								};
							}}
						>
							<p>{m.media.journalClearAsk}</p>
							<div class="flex gap-2">
								<button class="btn-ghost min-h-8 text-[13px] text-danger"
									>{m.media.journalClearYes}</button
								>
								<button
									type="button"
									class="btn-ghost min-h-8 text-[13px]"
									onclick={() => (clearAsk = false)}>{m.media.journalCancel}</button
								>
							</div>
						</form>
					{:else}
						<button
							type="button"
							class="cursor-pointer self-start text-[13px] text-muted hover:text-danger"
							onclick={() => (clearAsk = true)}>{m.media.journalClear}</button
						>
					{/if}
				</section>
			{/if}

			{#snippet listCard()}
				<div class="flex flex-col gap-1 card p-2">
					{#each data.lists as l (l.id)}
						<form
							method="post"
							action="?/toggleList"
							use:enhance={() =>
								async ({ result, update }) => {
									await update();
									if (result.type === 'success') done();
								}}
						>
							<input type="hidden" name="listId" value={l.id} />
							<input type="hidden" name="has" value={String(l.has)} />
							<button
								role="checkbox"
								aria-checked={l.has}
								class="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left text-sm hover:bg-surface-2"
							>
								<span
									class="grid size-4.5 shrink-0 place-items-center rounded border text-[11px] font-bold {l.has
										? 'border-accent bg-accent text-on-accent'
										: 'border-line'}"
									aria-hidden="true">{l.has ? '✓' : ''}</span
								>{l.name}
							</button>
						</form>
					{/each}
					<form
						method="post"
						action="?/newList"
						use:enhance
						class="flex gap-2 p-1 {data.lists.length ? 'border-t border-line pt-2' : ''}"
					>
						<input
							name="name"
							required
							maxlength="80"
							placeholder={m.lists.new}
							aria-label={m.media.newListName}
							class="field min-h-10 min-w-0 flex-1 text-sm"
						/>
						<button class="btn-ghost text-sm">{m.lists.create}</button>
					</form>
					{#if form?.listError}<p role="alert" class="px-2 pb-1 text-sm text-danger">
							{form.listError}
						</p>{/if}
				</div>
			{/snippet}
			{#if data.user && data.lists.length}
				<section aria-labelledby="lists-title" class="flex flex-col gap-3.5">
					<h2 id="lists-title" class="h2">{m.lists.mine}</h2>
					{@render listCard()}
				</section>
			{:else if data.user}
				<!-- No list yet: one quiet line until it is wanted -->
				<details class="flex flex-col" open={!!form?.listError}>
					<summary class="min-h-11 cursor-pointer content-center text-sm font-semibold text-muted"
						>{m.media.firstList}</summary
					>
					{@render listCard()}
				</details>
			{/if}

			<section aria-labelledby="info-title" class="flex flex-col gap-3.5">
				<h2 id="info-title" class="h2">{m.media.info}</h2>
				<dl class="card px-4.5 py-1">
					{#each facts as [k, v] (k)}
						<div class="flex justify-between gap-4 border-b border-line py-2.75 text-sm">
							<dt class="shrink-0 text-muted">{k}</dt>
							<dd class="min-w-0 text-right font-semibold break-words">{v}</dd>
						</div>
					{/each}
					{#if data.minutesSpent}
						<div class="flex justify-between gap-4 border-b border-line py-2.75 text-sm">
							<dt class="text-muted">
								{work.type === 'manga' || work.type === 'book'
									? m.media.readingTime
									: m.media.timeSpent}
							</dt>
							<dd class="text-right font-semibold">{duration(data.minutesSpent)}</dd>
						</div>
					{/if}
					{#if sourceUrl}
						<div class="py-3">
							<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- external link -->
							<a href={sourceUrl} rel="external" class="text-sm font-semibold"
								>{m.media.seeOn(sourceName ?? '')} ↗</a
							>
						</div>
					{/if}
				</dl>
			</section>
		</aside>
	</div>

	{#if shelves}{#await shelves.similar}
			<section aria-labelledby="similar-title" class="flex flex-col gap-3.5">
				<h2 id="similar-title" class="scroll-mt-20 h2">{m.media.similar}</h2>
				<ShelfSkeleton label={m.media.similarLoading} />
			</section>
		{:then list}
			{#if list?.length}
				<section aria-labelledby="similar-title" class="flex flex-col gap-3.5">
					<h2 id="similar-title" class="scroll-mt-20 h2">{m.media.similar}</h2>
					<MediaShelf
						items={list.map((r) => ({
							...r,
							key: `${r.provider}:${r.externalId}`,
							note: r.year?.toString() ?? ''
						}))}
						label={m.media.similar}
					/>
				</section>
			{/if}
		{/await}{/if}

	{#if shelves?.watch}
		<WhereToWatch tmdb={shelves.watch} streaming={extra.streaming} />
	{:else if extra.streaming?.length}
		<WhereToWatch tmdb={Promise.resolve(null)} streaming={extra.streaming} />
	{/if}

	{#if data.ratings.count || data.followed.length || data.reviews.length}
		<section aria-labelledby="members-title" class="flex flex-col gap-8 border-t border-line pt-10">
			<h2 id="members-title" class="scroll-mt-20 h2 text-[28px]">{m.media.members}</h2>
			<div class="flex flex-wrap gap-8">
				<div class="flex flex-[1_1_280px] flex-col gap-3">
					<h3 class="eyebrow">{m.media.ratings}</h3>
					{#if data.ratings.count}
						<RatingHistogram {...data.ratings} {scale} />
					{:else}
						<p class="text-sm text-muted">{m.media.noRating}</p>
					{/if}
				</div>
				{#if data.followed.length}
					<div class="flex flex-[2_1_340px] flex-col gap-3">
						<h3 class="eyebrow">{m.home.following}</h3>
						<ul class="flex flex-wrap gap-2">
							{#each data.followed as f (f.id)}
								{@const name = f.displayName || f.username}
								<li>
									<a
										href={resolve('/(app)/u/[username]', { username: f.username })}
										class="flex items-center gap-2 card rounded-full py-1 pr-3.5 pl-1 text-sm text-ink no-underline hover:border-muted"
										title="{name} · {statusName(m, f.status, work.type)}"
									>
										<Avatar src={f.avatarUrl} {name} class="size-7 text-xs" />
										<span class="font-semibold">{name}</span>
										<span class="text-muted"
											>{f.score !== null
												? `★ ${toScale(f.score, scale)}`
												: statusName(m, f.status, work.type)}</span
										>
									</a>
								</li>
							{/each}
						</ul>
					</div>
				{/if}
			</div>

			{#if data.reviews.length}
				<div class="flex flex-col gap-3">
					<h3 class="eyebrow">{m.media.reviews}</h3>
					<ul class="flex flex-col divide-y divide-line">
						{#each data.reviews as r (r.id)}
							{@const name = r.displayName || r.username}
							<li class="flex gap-3.5 py-4">
								<Avatar src={r.avatarUrl} {name} />
								<div class="min-w-0 flex-1">
									<p class="text-sm">
										<a
											href={resolve('/(app)/u/[username]', { username: r.username })}
											class="font-semibold text-ink no-underline hover:underline">{name}</a
										>
										{#if r.score !== null}<span class="text-accent-ink"
												>★ {toScale(r.score, scale)}/{scale}</span
											>{/if}
										<span class="text-muted">· {r.when}</span>
									</p>
									{#if r.reviewSpoiler}
										<details class="mt-1.5">
											<summary class="cursor-pointer text-sm text-muted"
												>{m.media.spoilers} ·
												<span class="text-ink underline">{m.media.show}</span></summary
											>
											<p class="mt-1.5 max-w-[70ch] whitespace-pre-line">{r.review}</p>
										</details>
									{:else}
										<p class="mt-1.5 max-w-[70ch] whitespace-pre-line">{r.review}</p>
									{/if}
									<form method="post" action="?/like" use:enhance class="mt-2">
										<input type="hidden" name="entryId" value={r.entryId} />
										<input type="hidden" name="like" value={String(!r.liked)} />
										<button
											aria-pressed={r.liked}
											aria-label={r.liked ? m.media.unlike : m.media.like}
											class="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-2 text-sm {r.liked
												? 'text-anime'
												: 'text-muted hover:text-ink'}"
											><svg
												aria-hidden="true"
												width="16"
												height="16"
												viewBox="0 0 24 24"
												stroke="currentColor"
												stroke-width="2"
												class={r.liked ? 'fill-current' : 'fill-none'}
												><path
													d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"
												></path></svg
											>{#if r.likes}<span class="tabular-nums">{r.likes}</span>{/if}</button
										>
									</form>
								</div>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
		</section>
	{/if}
</div>

{#if entry && unit && !finished && !trackingVisible && (!total || progress < total) && !(readable && readable.status === 'completed')}
	<div
		use:bottombar
		class="fixed inset-x-0 bottom-(--nav-h) z-30 flex items-center gap-3 border-t border-line bg-surface/95 px-4 pt-2.5 pb-[calc(0.625rem+var(--nav-pad))] backdrop-blur transition-[bottom] md:hidden"
	>
		{#if nextUp}
			<!-- Shows with episodes: the next one, by name -->
			<div class="flex min-w-0 flex-1 flex-col">
				<span class="text-[11px] font-bold tracking-widest text-accent-ink uppercase"
					>{m.media.upNext}</span
				>
				<span class="truncate text-sm font-semibold"
					>{nextUp.label} · {nextUp.title ?? m.media.episode(nextUp.number)}</span
				>
			</div>
			<button
				type="button"
				class="btn-accent shrink-0"
				disabled={marking}
				aria-busy={marking}
				onclick={() => mark('episode', { episodeId: nextUp.id, seen: 'true' }, nextUp.absolute)}
				>{m.media.markSeen}</button
			>
		{:else}
			<div class="flex min-w-0 flex-1 flex-col">
				<span class="truncate text-sm font-semibold">{work.title}</span>
				<span class="text-[13px] text-muted tabular-nums"
					>{position
						? seasonLabel(position, m.home.ep)
						: `${progress}${total ? ` / ${total}` : ''} ${unit}`}</span
				>
			</div>
			{#if readable}
				<!-- Back to the card, its page ready to be typed -->
				<button type="button" class="btn-accent shrink-0" onclick={() => bookProgress?.edit()}
					>{byChapter ? m.books.editChapter : m.books.edit}</button
				>
			{:else}
				<button type="button" class="btn-accent shrink-0" onclick={() => setProgress(progress + 1)}
					>+1 {singular(unit)}</button
				>
			{/if}
		{/if}
	</div>
{/if}

{#if copyOpen && readable}
	<CopySheet
		edition={readable.edition
			? [readable.edition.publisher, readable.edition.year].filter(Boolean).join(', ') ||
				readable.edition.title
			: null}
		cover={readable.coverUrl ? 'mine' : readable.edition?.cover ? 'edition' : 'work'}
		chapters={chapters?.length ?? null}
		epub={!!readable.toc}
		unit={byChapter ? 'chapters' : 'pages'}
		progress={readable.progress}
		other={readable.progressSecondary}
		{total}
		pages={readable.edition?.pages ?? work.totalUnits}
		hint={data.chapterHint}
		busy={bookBusy}
		onedition={() => (editionsOpen = true)}
		oncover={pickCover}
		onremovecover={() => bookAction('?/removeCover', {})}
		onepub={pickEpub}
		onremoveepub={() => bookAction('?/chapters', { toc: '' })}
		ontotal={setTotal}
		onunit={(unit, chapters) => bookAction('?/bookUnit', { unit, chapters })}
		onclose={() => (copyOpen = false)}
	/>
{/if}

{#if editionsOpen && entry}
	<EditionSheet
		mediaId={work.id}
		current={entry.edition ?? null}
		pages={byChapter ? null : { progress: entry.progress, total, catalogue: work.totalUnits }}
		onchoose={(key) => bookAction('?/edition', { key: key ?? '' })}
		onclose={() => (editionsOpen = false)}
	/>
{/if}
