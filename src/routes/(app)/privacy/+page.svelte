<script lang="ts">
	import { resolve } from '$app/paths';
	import { i18n } from '#lib/i18n/page.svelte.ts';

	const contact = 'vulu@shuii.net';
	// Long-form text: one version per language rather than a dictionary entry per paragraph
</script>

<svelte:head
	><title>{i18n.locale === 'fr' ? 'Confidentialité' : 'Privacy'} · Vulu</title></svelte:head
>

{#if i18n.locale === 'fr'}
	<article
		class="flex max-w-2xl flex-col gap-4 leading-relaxed [&_h2]:mt-4 [&_ul]:list-disc [&_ul]:pl-5"
	>
		<h1 class="font-display text-[40px] font-extrabold tracking-tight">Confidentialité</h1>
		<p class="text-muted">Dernière mise à jour : 12 novembre 2026</p>

		<p>
			Vulu est un projet personnel, non commercial, pour suivre ses films, séries, animés, mangas et
			livres. Cette page explique quelles données il garde et pourquoi.
		</p>

		<h2 class="h2">Données conservées</h2>
		<ul>
			<li>
				Ton compte : adresse e-mail, pseudo, nom affiché, photo de profil et mot de passe (stocké
				chiffré, jamais en clair).
			</li>
			<li>
				Avec la connexion Google : ton nom, ton adresse e-mail et l’adresse de ta photo de profil
				Google. Vulu n’a accès à rien d’autre sur ton compte Google.
			</li>
			<li>
				Ce que tu enregistres : bibliothèque, progression, notes, avis, listes, abonnements et
				l’historique de ces actions.
			</li>
			<li>
				Les intégrations et imports que tu configures (par exemple le webhook Jellyfin ou un pseudo
				AniList).
			</li>
		</ul>

		<h2 class="h2">Utilisation</h2>
		<p>
			Ces données servent uniquement à faire fonctionner Vulu : ta bibliothèque, tes statistiques,
			ton profil et les recommandations. Il n’y a ni publicité, ni outil de mesure d’audience, ni
			revente de données. Les seuls e-mails envoyés sont ceux de réinitialisation du mot de passe
			et, si tu les actives, les notifications de sorties.
		</p>

		<h2 class="h2">Ce qui est visible</h2>
		<p>
			Ton profil est public par défaut : pseudo, photo, œuvres suivies, notes et activité. Tu peux
			le rendre privé dans les <a href={resolve('settings/privacy')}>paramètres</a>, ou masquer une
			œuvre précise depuis sa fiche. Une liste n’est visible que si tu la rends publique.
		</p>

		<h2 class="h2">Cookies</h2>
		<p>
			Vulu utilise un cookie de session pour te garder connecté, un cookie pour le thème clair ou
			sombre et un pour la langue. Aucun cookie publicitaire ou de suivi.
		</p>

		<h2 class="h2">Services tiers</h2>
		<ul>
			<li>Hébergement : netcup (serveur en Allemagne).</li>
			<li>Sauvegardes chiffrées : Cloudflare R2.</li>
			<li>Envoi d’e-mails : Brevo.</li>
			<li>Connexion : Google, seulement si tu l’utilises.</li>
			<li>
				Affiches et informations des œuvres : TMDB, AniList, Open Library et BnF. Les images sont
				chargées directement depuis leurs serveurs, qui voient donc ton adresse IP.
			</li>
		</ul>

		<h2 id="sources" class="h2">Sources des données</h2>
		<p>
			Les informations et images des œuvres viennent de
			<a href="https://www.themoviedb.org" rel="external">TMDB</a> (films et séries),
			<a href="https://anilist.co" rel="external">AniList</a> (animés et mangas) et
			<a href="https://openlibrary.org" rel="external">Open Library</a> et
			<a href="https://catalogue.bnf.fr" rel="external">Bibliothèque nationale de France</a> (livres).
			Ce produit utilise l’API TMDB mais n’est ni approuvé ni certifié par TMDB.
		</p>

		<h2 class="h2">Conservation et droits</h2>
		<p>
			Les données sont gardées tant que ton compte existe. Tu peux exporter toutes tes données
			depuis les paramètres. Pour accéder à tes données, les corriger ou supprimer ton compte, écris
			à
			<a href="mailto:{contact}">{contact}</a> ; la suppression efface toutes tes données, et elles disparaissent
			des sauvegardes en six mois au plus.
		</p>
	</article>
{:else}
	<article
		class="flex max-w-2xl flex-col gap-4 leading-relaxed [&_h2]:mt-4 [&_ul]:list-disc [&_ul]:pl-5"
	>
		<h1 class="font-display text-[40px] font-extrabold tracking-tight">Privacy</h1>
		<p class="text-muted">Last updated: 12 November 2026</p>

		<p>
			Vulu is a personal, non-commercial project to track your movies, TV shows, anime, manga and
			books. This page explains which data it keeps and why.
		</p>

		<h2 class="h2">Data kept</h2>
		<ul>
			<li>
				Your account: e-mail address, username, display name, profile photo and password (stored
				hashed, never in clear).
			</li>
			<li>
				With Google sign-in: your name, e-mail address and the address of your Google profile photo.
				Vulu has access to nothing else in your Google account.
			</li>
			<li>
				What you record: library, progress, ratings, reviews, lists, follows and the history of
				these actions.
			</li>
			<li>
				The integrations and imports you set up (for example the Jellyfin webhook or an AniList
				username).
			</li>
		</ul>

		<h2 class="h2">Use</h2>
		<p>
			This data is only used to run Vulu: your library, statistics, profile and recommendations.
			There is no advertising, no audience measurement and no resale of data. E-mails are only sent
			to reset your password and, if you turn them on, for release notifications.
		</p>

		<h2 class="h2">What is visible</h2>
		<p>
			Your profile is public by default: username, photo, followed works, ratings and activity. You
			can make it private in the <a href={resolve('settings/privacy')}>settings</a>, or hide a
			single work from its page. A list is only visible if you make it public.
		</p>

		<h2 class="h2">Cookies</h2>
		<p>
			Vulu uses a session cookie to keep you signed in, a cookie for the light or dark theme and one
			for the language. No advertising or tracking cookies.
		</p>

		<h2 class="h2">Third-party services</h2>
		<ul>
			<li>Hosting: netcup (server in Germany).</li>
			<li>Encrypted backups: Cloudflare R2.</li>
			<li>Sending e-mails: Brevo.</li>
			<li>Sign-in: Google, only if you use it.</li>
			<li>
				Posters and information about works: TMDB, AniList, Open Library and BnF. Images are loaded
				directly from their servers, which therefore see your IP address.
			</li>
		</ul>

		<h2 id="sources" class="h2">Data sources</h2>
		<p>
			Information and images about works come from
			<a href="https://www.themoviedb.org" rel="external">TMDB</a> (movies and TV shows),
			<a href="https://anilist.co" rel="external">AniList</a> (anime and manga) and
			<a href="https://openlibrary.org" rel="external">Open Library</a> and the
			<a href="https://catalogue.bnf.fr" rel="external">Bibliothèque nationale de France</a> (books).
			This product uses the TMDB API but is not endorsed or certified by TMDB.
		</p>

		<h2 class="h2">Retention and rights</h2>
		<p>
			Data is kept as long as your account exists. You can export all your data from the settings.
			To access your data, correct it or delete your account, write to
			<a href="mailto:{contact}">{contact}</a>; deletion erases all your data, and it disappears
			from backups within six months at most.
		</p>
	</article>
{/if}
