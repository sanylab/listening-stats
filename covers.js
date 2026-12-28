// Cover: zuerst über die Deezer-Suche, dann aus dem Cover Art Archive (Angabe von ListenBrainz), zuletzt über die iTunes-Suche
// (alle kostenlos, ohne Schlüssel). Ohne Treffer bleibt der Platzhalter. Das Genre kommt immer von iTunes.

import { readCache, writeCache } from "./data.js?v=41";
import { norm, normTitle, splitArtists } from "./stats.js?v=41";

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
const deezerTurn = limiter(25, 200); // Deezer erlaubt 50 in 5 Sekunden

async function search(term, entity) {
	await appleTurn();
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

// --- Deezer ------------------------------------------------------------------

let frame; // Promise: das Fenster von deezer.html
let asked = 0;
const answers = new Map(); // Nummer der Frage -> resolve

async function askDeezer(path, q) {
	frame ??= new Promise((resolve) => {
		const el = document.createElement("iframe");
		el.setAttribute("sandbox", "allow-scripts");
		el.credentialless = true; // Deezer bekommt keine Cookies aus dem Browser mit (wirkt in Chrome und Edge)
		el.hidden = true;
		el.src = "deezer.html";
		el.onload = () => resolve(el.contentWindow);
		addEventListener("message", ({ source, data }) => source === el.contentWindow && answers.get(data?.id)?.(data.answer));
		document.body.append(el);
	});
	const target = await frame;
	for (let attempt = 1; ; attempt++) {
		await deezerTurn();
		const id = ++asked;
		const answer = await new Promise((resolve) => {
			answers.set(id, resolve);
			setTimeout(resolve, 10_000);
			target.postMessage({ id, path, q }, "*"); // der Rahmen hat keine eigene Herkunft, die man nennen könnte
		});
		answers.delete(id);
		if (Array.isArray(answer?.data)) return answer.data;
		if (answer?.error?.code !== 4 || attempt >= 3) throw new Error(`Deezer ${answer?.error?.message ?? "not reachable"}`);
		await sleep(5000); // zu viele Anfragen, zum Beispiel aus einem zweiten Tab
	}
}

// Richtiger Artist und dazu das richtige Album oder wenigstens der richtige Song
export const pickDeezer = (results, artists, release, title) => {
	const hits = results.filter((r) => splitArtists(r.artist?.name).some((a) => artists.includes(a)));
	const album = (r) => r.album ?? r; // bei der Album-Suche ist der Treffer selbst das Album
	const hit = hits.find((r) => release && norm(bare(album(r).title ?? "")) === norm(bare(release)))
		?? hits.find((r) => title && normTitle(r.title) === normTitle(title));
	const url = hit && album(hit).cover_medium;
	return url && !url.includes("/cover//") ? url : ""; // ohne Kennung ist es nur Deezers graues Ersatzbild
};

const RETRY = 7 * 24 * 60 * 60 * 1000; // so lange gilt "nicht gefunden"
const found = new Map(); // Schlüssel -> Promise
function deezerCover(item) {
	const key = deezerKey(item);
	if (!key) return "";
	if (!found.has(key)) found.set(key, (async () => {
		const cached = await readCache("covers", key);
		if (cached?.url || cached?.at > Date.now() - RETRY) return cached.url;
		const { release, title } = item;
		const artists = splitArtists(item.by ?? item.artist);
		const look = async (q) => pickDeezer(await askDeezer(title ? "search" : "search/album", q), artists, release, title);
		const name = title || bare(release);
		try {
			// manche Songs laufen bei Deezer nur unter dem zweiten Artist: dann ohne Artist suchen
			const url = await look(`${artists[0]} ${name}`) || await look(name);
			await writeCache("covers", key, { url, at: Date.now() });
			return url;
		} catch (err) {
			// nicht speichern, beim nächsten Mal erneut versuchen
			console.warn("Cover search:", err.message);
			found.delete(key);
			return "";
		}
	})());
	return found.get(key);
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

// kind: 2 = iTunes, 3 = Deezer
const keyOf = (item, kind = 2) => {
	const [artist] = splitArtists(item.artist);
	const name = norm(item.release || item.title);
	return artist && name ? `${kind}|${artist}|${name}` : "";
};

const deezerKey = (item) => keyOf({ ...item, artist: item.by ?? item.artist }, 3);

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

export const searchGenre = async (item) => (await find(item, later))?.genre ?? "";

const archiveUrl = (cover, size) => `https://coverartarchive.org/release/${cover}-${size}.jpg`;
/** Alle Fundstellen der Reihe nach: small für Listen, large scharf für große Flächen (fehlt die größte Fassung, folgt die nächste).
 * known = nur was schon gemerkt ist, ohne neue Suche */
export async function* sources(item, known) {
	const before = drops;
	const deezer = known ? (await readCache("covers", deezerKey(item)))?.url : await deezerCover(item);
	if (deezer) yield { small: deezer, large: [deezer.replace("250x250", "1000x1000")] };
	if (item.cover) yield { small: archiveUrl(item.cover, 250), large: [archiveUrl(item.cover, 1200), archiveUrl(item.cover, 500)] };
	if (before !== drops) return; // die Seite ist inzwischen eine andere
	const apple = (known ? await readCache("covers", keyOf(item)) : await find(item, waiting))?.url;
	if (apple) yield { small: apple, large: [apple.replace("300x300bb", "1200x1200bb")] };
}
