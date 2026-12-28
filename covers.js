// Cover: zuerst aus dem Cover Art Archive (Angabe von ListenBrainz), sonst über die iTunes-Suche (beide kostenlos, ohne Schlüssel).
// Ohne Treffer bleibt der Platzhalter. Das Genre kommt immer von iTunes. Neben jedem Apple-Cover steht ein Link zum Store,
// so verlangt es Apple.

import { readCache, writeCache } from "./data.js?v=44";
import { norm, normTitle, splitArtists } from "./stats.js?v=44";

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

async function search(term, entity) {
	await appleTurn();
	const response = await fetch(`https://itunes.apple.com/search?${new URLSearchParams({ term, entity, limit: "8", country: "de", lang: "en_us" })}`);
	if (!response.ok) throw new Error(`iTunes ${response.status}`);
	return (await response.json()).results ?? [];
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
let busy = false;

async function work() {
	if (busy) return;
	busy = true;
	while (waiting.length || later.length) {
		const { key, item, resolve } = (waiting.length ? waiting : later).shift();
		try {
			const found = await lookup(item);
			await writeCache("covers", key, found);
			resolve(found);
		} catch (err) {
			// nicht speichern, beim nächsten Besuch erneut versuchen
			console.warn("Cover search:", err.message);
			pending.delete(key);
			resolve(null);
			await sleep(30_000);
		}
	}
	busy = false;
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
const usable = (cached) => (cached && (!cached.url || cached.store) ? cached : undefined);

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
/** Alle Fundstellen der Reihe nach: small für Listen, large scharf für große Flächen (fehlt die größte Fassung, folgt die nächste),
 * store = Link zu Apple Music bei Bildern von Apple. known = nur was schon gemerkt ist, ohne neue Suche */
export async function* sources(item, known) {
	const before = drops;
	if (item.cover) yield { small: archiveUrl(item.cover, 250), large: [archiveUrl(item.cover, 1200), archiveUrl(item.cover, 500)] };
	if (before !== drops) return; // die Seite ist inzwischen eine andere
	const apple = known ? usable(await readCache("covers", keyOf(item))) : await find(item, waiting);
	const store = storeUrl(apple?.store);
	if (apple?.url && store) yield { small: apple.url, large: [apple.url.replace("300x300bb", "1200x1200bb")], store };
}
