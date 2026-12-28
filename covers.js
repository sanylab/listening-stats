// Cover: zuerst aus dem Cover Art Archive (Angabe von ListenBrainz), sonst über die iTunes-Suche (beide kostenlos, ohne Schlüssel).
// Ohne Treffer bleibt der Platzhalter. Das Genre kommt immer von iTunes. Neben jedem Apple-Cover steht ein Link zum Store,
// so verlangt es Apple.

import { readCache, writeCache } from "./data.js?v=47";
import { norm, normTitle, splitArtists } from "./stats.js?v=47";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Wartet, bis die nächste Anfrage erlaubt ist: ein paar sofort, danach alle `interval` ms eine
function limiter(burst, interval) {
	let tokens = burst;
	let refilled = Date.now();
	return async () => {
		for (;;) {
			const now = Date.now();
			tokens = Math.min(burst, tokens + (now - refilled) / interval);
			refilled = now;
			if (tokens >= 1) break;
			await sleep((1 - tokens) * interval);
		}
		tokens--;
	};
}
const appleTurn = limiter(15, 3200); // iTunes erlaubt nur etwa 20 Anfragen pro Minute

async function search(term, entity, more = { limit: "8" }) {
	await appleTurn();
	const response = await fetch(`https://itunes.apple.com/search?${new URLSearchParams({ term, entity, country: "de", lang: "en_us", ...more })}`);
	if (!response.ok) throw new Error(`iTunes ${response.status}`);
	return (await response.json()).results ?? [];
}

// Eine Anfrage bringt bis zu 200 Songs eines Artists samt Alben und erspart so viele einzelne
const byArtist = new Map(); // Artist -> Promise
function songsOf(artist) {
	if (!byArtist.has(artist)) byArtist.set(artist, search(artist, "song", { attribute: "artistTerm", limit: "200" }).then(
		(results) => results.map(({ artistName, collectionName, trackName, artworkUrl100, primaryGenreName, collectionViewUrl, trackViewUrl }) =>
			({ artistName, collectionName, trackName, artworkUrl100, primaryGenreName, collectionViewUrl, trackViewUrl })),
		(err) => {
			byArtist.delete(artist);
			throw err;
		}));
	return byArtist.get(artist);
}

const bare = (release) => release.replace(/\s*-\s*(single|ep)$/i, "");

// fremde Adresse: nur Apples Store darf ein Link werden
const storeUrl = (url) => (/^https:\/\/(music|itunes)\.apple\.com\//.test(url) ? url : "");

// Nur Treffer vom richtigen Artist, sonst lieber kein Bild als das falsche
export const pick = (results, artists, name) => {
	const hits = results.filter((r) => splitArtists(r.artistName).some((a) => artists.includes(a)));
	const named = hits.find((r) => norm(bare(r.collectionName ?? "")) === norm(bare(name)));
	const hit = named ?? hits[0];
	if (!hit) return null;
	const genre = hit.primaryGenreName === "Hip-Hop" ? "Hip-Hop/Rap" : (hit.primaryGenreName ?? "");
	return { url: hit.artworkUrl100?.replace("100x100bb", "300x300bb") ?? "", genre, store: storeUrl(hit.collectionViewUrl ?? hit.trackViewUrl) };
};

async function lookup({ artist, release, title }) {
	const artists = splitArtists(artist);
	const songs = await songsOf(artists[0]);
	// Die Liste enthält alles vom Artist, darum zählt hier nur der genaue Name
	const listed = songs.filter((r) => (release ? norm(bare(r.collectionName ?? "")) === norm(bare(release)) : normTitle(r.trackName ?? "") === normTitle(title)));
	const known = pick(listed, artists, release || title);
	if (known) return known;
	if (release) {
		const found = pick(await search(`${artists[0]} ${bare(release)}`, "album"), artists, release);
		if (found) return found;
	}
	const found = title ? pick(await search(`${artists[0]} ${title}`, "song"), artists, release || title) : null;
	return found ?? { url: "", genre: "" };
}

// --- iTunes ------------------------------------------------------------------

const pending = new Map(); // Schlüssel -> Promise
const waiting = []; // sichtbare Cover, der Reihe nach
const later = []; // Genres: erst wenn kein Cover mehr wartet
let workers = 0;

async function work() {
	if (workers >= 4) return;
	workers++;
	while (waiting.length || later.length) {
		const { key, item, resolve } = (waiting.length ? waiting : later).shift();
		try {
			const found = await lookup(item);
			await writeCache("covers", key, { ...found, at: Date.now() });
			resolve(found);
		} catch (err) {
			// nicht speichern, beim nächsten Besuch erneut versuchen
			console.warn("Cover search:", err.message);
			pending.delete(key);
			resolve(null);
			await sleep(30_000);
		}
	}
	workers--;
}

// Beim Seitenwechsel und Abschalten: noch nicht begonnene Suchen der alten Seite verwerfen
let drops = 0;
export function dropWaiting() {
	drops++;
	for (const { key, resolve } of [...waiting.splice(0), ...later.splice(0)]) {
		pending.delete(key);
		resolve(null);
	}
}

const keyOf = (item) => {
	const [artist] = splitArtists(item.artist);
	const name = norm(item.release || item.title);
	return artist && name ? `2|${artist}|${name}` : "";
};

// Früher ohne Store-Link gemerkte Cover gelten nicht: ohne Link darf das Bild nicht gezeigt werden
// "Nichts gefunden" gilt einen Tag, bei „Reload everything“ gar nicht mehr
let retried = 0;
const usable = (cached) => (cached && (cached.url ? cached.store : cached.at > Math.max(retried, Date.now() - 86_400_000)) ? cached : undefined);
export function retryMissing() {
	retried = Date.now();
	pending.clear();
	byArtist.clear();
}

/** item: {artist, release, title} -> {url, genre} oder null (Suche nicht möglich) */
function find(item, queue) {
	const key = keyOf(item);
	if (!key) return Promise.resolve(null);
	let result = pending.get(key);
	if (!result) {
		result = readCache("covers", key).then(
			(cached) => usable(cached) ?? new Promise((resolve) => {
				queue.push({ key, item, resolve });
				work();
			}),
		);
		pending.set(key, result);
	}
	return result;
}

// Nur ein beantwortetes "nichts gefunden" zählt, kein Ausfall und keine noch offene Suche
export const isMissing = async (item) => (await readCache("covers", keyOf(item)))?.url === "";

export const searchGenre = async (item) => (await find(item, later))?.genre ?? "";

const archiveUrl = (cover, size) => `https://coverartarchive.org/release/${cover}-${size}.jpg`;
// Dasselbe Bild ohne den Umweg über die Weiterleitung, die oft viele Sekunden braucht
export const directUrl = (cover, size) => {
	const [release, id] = cover.split("/");
	return `https://archive.org/download/mbid-${release}/mbid-${release}-${id}_thumb${size}.jpg`;
};
// Kleine Bilder bleiben im Browser gespeichert, das Archiv selbst erlaubt das Merken nur kurz oder gar nicht
const images = new Map(); // Cover -> Promise mit der Adresse
async function smallImage(cover) {
	const url = directUrl(cover, 250);
	try {
		const kept = await globalThis.caches?.open("covers").catch(() => null);
		let response = await kept?.match(url);
		if (!response) {
			response = await fetch(url);
			if (!response.ok) throw new Error(`Internet Archive ${response.status}`);
			await kept?.put(url, response.clone()).catch(() => {}); // Speicher voll: dann eben ohne
		}
		return URL.createObjectURL(await response.blob());
	} catch {
		images.delete(cover);
		return archiveUrl(cover, 250);
	}
}
const small = (cover) => images.get(cover) ?? images.set(cover, smallImage(cover)).get(cover);

/** Seite des Albums bei MusicBrainz, auf der man ein Cover hinzufügen kann, sonst die Suche danach */
export async function coverPage({ artist, release, title }) {
	const name = release || title;
	const quoted = (text) => `"${text.replace(/["\\]/g, " ")}"`;
	try {
		const query = new URLSearchParams({ query: `release:${quoted(bare(name))} AND artist:${quoted(splitArtists(artist)[0])}`, fmt: "json", limit: "10" });
		const signal = AbortSignal.timeout(15_000);
		let response;
		for (let attempt = 0; attempt < 4 && !response?.ok; attempt++) { // MusicBrainz ist oft kurz überlastet (503)
			if (attempt) await sleep(1200);
			response = await fetch(`https://musicbrainz.org/ws/2/release?${query}`, { signal });
		}
		const hit = response.ok && pickRelease((await response.json()).releases ?? [], splitArtists(artist), name);
		if (hit) return `https://musicbrainz.org/release/${hit}/cover-art`;
	} catch {}
	return `https://musicbrainz.org/search?${new URLSearchParams({ type: "release", method: "indexed", query: `${name} ${artist}` })}`;
}
export const pickRelease = (releases, artists, name) => {
	const hit = releases.find((r) => norm(bare(r.title ?? "")) === norm(bare(name)) && r["artist-credit"]?.some((c) => splitArtists(c.name ?? "").some((a) => artists.includes(a))));
	return /^[\da-f-]{36}$/.test(hit?.id) ? hit.id : "";
};
/** Alle Fundstellen der Reihe nach: small für Listen (Adresse oder Promise), large scharf für große Flächen (fehlt die größte Fassung, folgt die nächste),
 * store = Link zu Apple Music bei Bildern von Apple. known = nur was schon gemerkt ist, ohne neue Suche */
export async function* sources(item, known) {
	const before = drops;
	if (item.cover) yield { small: small(item.cover), large: [directUrl(item.cover, 1200), directUrl(item.cover, 500), archiveUrl(item.cover, 500)] };
	if (before !== drops) return; // die Seite ist inzwischen eine andere
	const apple = known ? usable(await readCache("covers", keyOf(item))) : await find(item, waiting);
	const store = storeUrl(apple?.store);
	if (apple?.url && store) yield { small: apple.url, large: [apple.url.replace("300x300bb", "1200x1200bb")], store };
}
