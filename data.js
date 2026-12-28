// Listens von ListenBrainz laden (ohne Token) und in IndexedDB zwischenspeichern.
// Eine Zeile: [Zeitstempel, Artist, Titel, recording_msid, gehörte ms, Album, Cover], neueste zuerst.
// Cover ist "release-mbid/bild-id" im Cover Art Archive oder leer.

const API = "https://api.listenbrainz.org";

const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

// Anfragen laufen gleichzeitig und teilen sich das Limit von ListenBrainz (30 pro 10 Sekunden).
const PARALLEL = 6;
let left = Infinity; // so viele Anfragen sind im laufenden Zeitfenster noch frei
let resetAt = 0;
let running = 0;

function readLimit(headers) {
	const remaining = headers.get("X-RateLimit-Remaining");
	if (remaining === null) return;
	const at = Date.now() + Number(headers.get("X-RateLimit-Reset-In") ?? 5) * 1000;
	// Antworten kommen durcheinander an: im selben Fenster gilt die kleinste Zahl.
	left = at > resetAt + 2000 ? Number(remaining) : Math.min(left, Number(remaining));
	resetAt = Math.max(resetAt, at);
}

async function get(path, onWait, timeout = 60_000, tries = 6) {
	for (let attempt = 1; ; attempt++) {
		while (left <= running && Date.now() < resetAt + 1000) {
			onWait?.();
			await sleep((resetAt + 1000 - Date.now()) / 1000);
		}
		let response;
		running++;
		try {
			response = await fetch(`${API}/1/${path}`, { signal: AbortSignal.timeout(timeout) }).finally(() => running--);
			readLimit(response.headers);
			if (response.status === 204) return null; // keine fertige Statistik vorhanden
			if (response.ok) return (await response.json()).payload;
		} catch {
			response = undefined; // Netzwerkfehler, oder die Antwort kam abgeschnitten oder gar nicht zu Ende an
		}
		if (response?.status === 404) throw new Error("There is no ListenBrainz user with this name.");
		if (response && response.status < 500 && response.status !== 429) {
			throw new Error(`ListenBrainz answered with error ${response.status}.`);
		}
		if (attempt >= tries) throw new Error("ListenBrainz is not reachable right now.");
		onWait?.();
		const reset = Number(response?.headers.get("X-RateLimit-Reset-In")) || 5;
		await sleep(response?.status === 429 ? reset + 1 : 2 ** attempt);
	}
}

// Derselbe Play: nur Zeit, Artist, Titel und ID. Cover-Angaben können bei ListenBrainz später dazukommen.
const rowKey = (row) => row.slice(0, 4).join("\n");

// Fremder Text: kein Text wird leer, Überlanges gekürzt (bremst sonst die Suche aus), halbe Zeichen ersetzt
// (an einem halben Emoji scheitert encodeURIComponent und damit die ganze Seite)
export const clean = (value) => (typeof value === "string" ? value.slice(0, 500).replace(/\p{Surrogate}/gu, "\uFFFD") : "");

export function toRow({ listened_at, recording_msid, track_metadata: meta = {} }) {
	const info = meta.additional_info ?? {};
	const map = meta.mbid_mapping ?? {};
	// gehörte Dauer, falls vorhanden, sonst die Länge des Songs
	const ms = Number(
		info.duration_played_ms ?? (info.duration_played != null ? info.duration_played * 1000 : null) ??
			info.duration_ms ?? (info.duration != null ? info.duration * 1000 : 0),
	);
	return [
		listened_at,
		clean(meta.artist_name),
		clean(meta.track_name),
		clean(recording_msid),
		Number.isFinite(ms) && ms > 0 ? ms : 0,
		clean(meta.release_name),
		map.caa_id && map.caa_release_mbid ? clean(`${map.caa_release_mbid}/${map.caa_id}`) : "",
	];
}

// Holt alle Listens ab `until`, neueste zuerst. Was nach einer Seite noch fehlt, wird nach Zeit
// in Stücke geteilt, die gleichzeitig laden. Wird ein Platz frei, teilt sich das nächste Stück.
// onSave({rows, todo}) bekommt nach der ersten Seite, dann alle 2 Sekunden und bei einem Fehler den Zwischenstand.
// Als `part` übergeben geht es damit weiter: todo sind die Stücke [from, to], die noch fehlen.
export async function fetchListens(name, until, onProgress, part, onSave) {
	const rows = part?.rows ?? [];
	const seen = new Set(rows.map(rowKey));
	const todo = new Set();
	let free = PARALLEL;
	let failed = false;
	let savedAt = 0;
	const save = () => onSave?.({ rows, todo: [...todo] });

	// lädt from <= Zeit < to
	async function range(from, to) {
		const piece = [from, to];
		todo.add(piece);
		if (failed) return;
		free--;
		let page;
		try {
			page = await get(
				`user/${encodeURIComponent(name)}/listens?count=1000${to < Infinity ? `&max_ts=${to}` : ""}`,
				() => onProgress?.(rows.length, true),
			);
		} catch (err) {
			failed = true;
			throw err;
		} finally {
			free++;
		}
		todo.delete(piece);
		// ohne brauchbaren Zeitpunkt lässt sich ein Play nirgends einordnen
		const listens = page.listens.filter((l) => l.listened_at > 0 && l.listened_at < 1e11);
		if (!listens.length) return;
		let oldest = Infinity;
		let newest = 0;
		for (const listen of listens) {
			const time = listen.listened_at;
			oldest = Math.min(oldest, time);
			newest = Math.max(newest, time);
			if (time < from && from !== until) continue; // gehört zum nächsten Stück
			const row = toRow(listen);
			const key = rowKey(row);
			if (seen.has(key)) continue;
			seen.add(key);
			rows.push(row);
		}
		onProgress?.(rows.length, false);
		if (oldest < from) return;
		// max_ts ist exklusiv: +1, damit weitere Einträge derselben Sekunde nicht verloren gehen.
		// shortcut: mehr als 1000 Listens in einer Sekunde würden übersprungen, das kommt nicht vor.
		const next = Math.min(oldest + 1, to - 1);
		// Der älteste Zeitpunkt laut Server dient nur zum Aufteilen, geladen wird immer bis `from`.
		const rest = next - Math.max(from, page.oldest_listen_ts ?? 0);
		const parts = Math.max(1, Math.min(free, Math.ceil(rest / (newest - oldest + 1))));
		const edge = (i) => (i === parts ? from : Math.round(next - (rest * i) / parts));
		const pieces = Array.from({ length: parts }, (_, i) => range(edge(i + 1), edge(i)));
		if (!failed && Date.now() - savedAt > 2000) {
			savedAt = Date.now();
			save();
		}
		await Promise.all(pieces);
	}

	const start = part ? [...part.todo] : [[until, Infinity]];
	// seit dem Abbruch neu Gehörtes
	if (!start.some(([, to]) => to === Infinity)) start.push([rows.reduce((max, r) => Math.max(max, r[0]), 0), Infinity]);
	try {
		await Promise.all(start.map(([from, to]) => range(from, to)));
	} catch (err) {
		if (rows.length) await save();
		throw err;
	}
	return rows.sort((a, b) => b[0] - a[0]);
}

// --- IndexedDB ---------------------------------------------------------------

let database;
const request = (req) =>
	new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
async function store(name, mode) {
	if (!database) {
		// "-2": mehr Angaben pro Zeile. Neuer Name statt neuer Version, damit ein noch offener
		// alter Tab nichts blockiert.
		indexedDB.deleteDatabase("hoerstatistik");
		const open = indexedDB.open("hoerstatistik-2", 1);
		open.onupgradeneeded = () => {
			open.result.createObjectStore("users");
			open.result.createObjectStore("covers");
		};
		database = await request(open);
	}
	return database.transaction(name, mode).objectStore(name);
}
// Ohne Speicher (z. B. privates Fenster) lädt die Seite einfach jedes Mal alles.
export const readCache = async (name, key) => {
	try {
		return await request((await store(name, "readonly")).get(key));
	} catch {
		return undefined;
	}
};
export const writeCache = async (name, key, value) => {
	try {
		await request((await store(name, "readwrite")).put(value, key));
	} catch (err) {
		console.warn("Cache not writable:", err);
	}
};

// Zwischenstand eines abgebrochenen ersten Ladens: [key, "part"] = {todo, serverCount, chunks},
// [key, "part", i] = die Zeilen. So wird jede Zeile nur einmal geschrieben, auch bei sehr langer Historie.
async function readPart(key) {
	const head = await readCache("users", [key, "part"]);
	const rows = [];
	for (let i = 0; i < (head?.chunks ?? 0); i++) {
		const chunk = await readCache("users", [key, "part", i]);
		if (!chunk) return undefined; // Speicher war voll: lieber neu laden als eine Lücke
		for (const row of chunk) rows.push(row);
	}
	return rows.length ? { ...head, rows } : undefined;
}
async function dropPart(key) {
	try {
		await request((await store("users", "readwrite")).delete(IDBKeyRange.bound([key, "part"], [key, "part", []])));
	} catch (err) {
		console.warn("Cache not cleared:", err);
	}
}
export const clearCache = async () => {
	try {
		await globalThis.caches?.delete("covers");
		for (const name of ["users", "covers"]) await request((await store(name, "readwrite")).clear());
	} catch (err) {
		console.warn("Cache not cleared:", err);
	}
};

// -----------------------------------------------------------------------------

// Was gerade läuft (Zeile wie oben, ohne Zeitstempel) oder undefined
export async function playingNow(name) {
	const listen = (await get(`user/${encodeURIComponent(name)}/playing-now`))?.listens?.[0];
	return listen && toRow(listen);
}

// Fertige Statistik von ListenBrainz für die Vorschau; fehlt etwas davon, steht dort null.
const overviews = new Map();
export function overview(name) {
	if (!overviews.has(name)) overviews.set(name, fetchOverview(name));
	return overviews.get(name);
}
async function fetchOverview(name) {
	const stats = (path) => get(`stats/user/${encodeURIComponent(name)}/${path}`).catch(() => null);
	const [artists, songs, years] = await Promise.all([
		stats("artists?range=all_time&count=100"),
		stats("recordings?range=all_time&count=100"),
		stats("listening-activity?range=all_time"),
	]);
	return { artists, songs, years };
}

/**
 * Liefert {rows, offline}. onProgress(geladen, gesamt, wartet)
 * full = alles neu laden.
 */
export async function load(name, onProgress, full = false) {
	const key = name.toLowerCase();
	const cached = full ? undefined : await readCache("users", key);
	if (!cached) overview(name); // schon mal anfragen, damit die Vorschau schnell da ist
	try {
		// Diese kleine Abfrage hängt bei ListenBrainz manchmal fast eine Minute. Darum nicht so lange warten,
		// und wer schon Daten gespeichert hat, sieht dann gleich die
		const { count: serverCount } = await get(`user/${encodeURIComponent(name)}/listen-count`, () => onProgress?.(cached?.rows.length ?? 0, cached?.serverCount ?? 0, true), 15_000, cached ? 1 : 6);
		const save = async (rows) => {
			await writeCache("users", key, { rows, serverCount });
			if (!cached) await dropPart(key);
			return { rows };
		};

		if (cached) {
			const newest = cached.rows[0]?.[0] ?? 0;
			const fetched = await fetchListens(name, newest, (n, waiting) => onProgress?.(cached.rows.length, serverCount, waiting));
			const oldest = fetched.at(-1)?.[0] ?? Infinity;
			// Neu Geladenes ersetzt den alten Stand derselben Plays (z. B. nachgetragene Cover).
			const seen = new Set(fetched.map(rowKey));
			const rows = [...fetched, ...cached.rows.filter((r) => r[0] < oldest || !seen.has(rowKey(r)))].sort((a, b) => b[0] - a[0]);
			const added = rows.length - cached.rows.length;
			// Nachträglich hochgeladene alte Jahre oder Gelöschtes: die Gesamtzahl passt nicht mehr.
			// Verglichen wird auch mit der letzten Serverzahl, damit kleine Abweichungen nicht jedes Mal neu laden.
			const uploaded = serverCount > rows.length && serverCount > cached.serverCount + added;
			if (!uploaded && serverCount >= cached.serverCount) return save(rows);
		}

		const all = async (part) => {
			onProgress?.(part?.rows.length ?? 0, serverCount, false);
			if (!part) await dropPart(key);
			let chunks = part?.chunks ?? 0;
			let saved = part?.rows.length ?? 0;
			const savePart = async ({ rows, todo }) => {
				const fresh = rows.slice(saved);
				saved = rows.length;
				const i = chunks++;
				await writeCache("users", [key, "part", i], fresh);
				await writeCache("users", [key, "part"], { todo, serverCount: part?.serverCount ?? serverCount, chunks: i + 1 });
			};
			return fetchListens(name, 0, (n, waiting) => onProgress?.(n, serverCount, waiting), part, cached || full ? undefined : savePart);
		};
		const part = cached || full ? undefined : await readPart(key);
		if (part && serverCount >= part.serverCount) {
			const newest = part.rows[0][0]; // die erste Zeile stammt immer von der allerersten Seite
			const rows = await all(part);
			const added = rows.filter((r) => r[0] > newest).length;
			// Wie oben: wurden inzwischen alte Jahre hochgeladen, fehlen sie in den fertigen Stücken.
			if (serverCount <= rows.length || serverCount <= part.serverCount + added) return save(rows);
		}
		return save(await all());
	} catch (err) {
		if (cached) return { rows: cached.rows, offline: err.message };
		throw err;
	}
}
