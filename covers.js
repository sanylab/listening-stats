// Cover: zuerst aus dem Cover Art Archive (Angabe von ListenBrainz), sonst über die iTunes-Suche
// (kostenlos, ohne Schlüssel). Ohne Treffer bleibt der Platzhalter. Dieselbe Suche liefert das Genre.

import { readCache, writeCache } from "./data.js?v=15";
import { norm, splitArtists } from "./stats.js?v=15";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// iTunes erlaubt nur etwa 20 Anfragen pro Minute: ein paar sofort, danach alle 3 Sekunden eine.
const BURST = 15;
const INTERVAL = 3200;
let tokens = BURST;
let refilled = Date.now();

async function search(term, entity) {
	for (;;) {
		const now = Date.now();
		tokens = Math.min(BURST, tokens + (now - refilled) / INTERVAL);
		refilled = now;
		if (tokens >= 1) break;
		await sleep((1 - tokens) * INTERVAL);
	}
	tokens--;
	const response = await fetch(`https://itunes.apple.com/search?${new URLSearchParams({ term, entity, limit: "8", country: "de", lang: "en_us" })}`);
	if (!response.ok) throw new Error(`iTunes ${response.status}`);
	return (await response.json()).results ?? [];
}

const bare = (release) => release.replace(/\s*-\s*(single|ep)$/i, "");

// Nur Treffer vom richtigen Artist, sonst lieber kein Bild als das falsche
export const pick = (results, artists, name) => {
	const hits = results.filter((r) => splitArtists(r.artistName).some((a) => artists.includes(a)));
	const named = hits.find((r) => norm(bare(r.collectionName ?? "")) === norm(bare(name)));
	const hit = named ?? hits[0];
	if (!hit) return null;
	const genre = hit.primaryGenreName === "Hip-Hop" ? "Hip-Hop/Rap" : (hit.primaryGenreName ?? "");
	return { url: hit.artworkUrl100?.replace("100x100bb", "300x300bb") ?? "", genre };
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

// Beim Seitenwechsel: noch nicht begonnene Suchen der alten Seite verwerfen
export function dropWaiting() {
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

/** item: {artist, release, title} -> {url, genre} oder null (Suche nicht möglich) */
function find(item, queue) {
	const key = keyOf(item);
	if (!key) return Promise.resolve(null);
	let result = pending.get(key);
	if (!result) {
		result = readCache("covers", key).then(
			(cached) => cached ?? new Promise((resolve) => {
				queue.push({ key, item, resolve });
				work();
			}),
		);
		pending.set(key, result);
	}
	return result;
}

export const searchCover = async (item) => (await find(item, waiting))?.url ?? "";
// Nur was schon gemerkt ist, ohne neue Suche
export const knownCover = async (item) => (await readCache("covers", keyOf(item)))?.url ?? "";
export const searchGenre = async (item) => (await find(item, later))?.genre ?? "";

export const archiveUrl = (cover, size = 250) => `https://coverartarchive.org/release/${cover}-${size}.jpg`;
// Dieselben Bilder scharf für große Flächen (rund 200 KB). Fehlt die größte Fassung, folgt die nächste.
export const largeArchive = (cover) => [archiveUrl(cover, 1200), archiveUrl(cover, 500)];
export const large = (url) => [url.replace("300x300bb", "1200x1200bb")];
