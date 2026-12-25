// Listens von ListenBrainz laden (ohne Token) und in IndexedDB zwischenspeichern.
// Eine Zeile: [Zeitstempel, Artist, Titel, recording_msid, gehörte ms, Album, Cover], neueste zuerst.
// Cover ist "release-mbid/bild-id" im Cover Art Archive oder leer.

const API = "https://api.listenbrainz.org";

const sleep = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

async function get(path, onWait) {
	for (let attempt = 1; ; attempt++) {
		let response;
		try {
			response = await fetch(`${API}/1/user/${path}`);
		} catch {
			response = undefined; // Netzwerkfehler
		}
		const reset = Number(response?.headers.get("X-RateLimit-Reset-In")) || 5;
		if (response?.ok) {
			const json = await response.json();
			const remaining = response.headers.get("X-RateLimit-Remaining");
			if (remaining !== null && Number(remaining) <= 1) {
				onWait?.();
				await sleep(reset + 1);
			}
			return json.payload;
		}
		if (response?.status === 404) throw new Error("There is no ListenBrainz user with this name.");
		if (response && response.status < 500 && response.status !== 429) {
			throw new Error(`ListenBrainz answered with error ${response.status}.`);
		}
		if (attempt >= 6) throw new Error("ListenBrainz is not reachable right now.");
		onWait?.();
		await sleep(response?.status === 429 ? reset + 1 : 2 ** attempt);
	}
}

// Derselbe Play: nur Zeit, Artist, Titel und ID. Cover-Angaben können bei ListenBrainz später dazukommen.
const rowKey = (row) => row.slice(0, 4).join("\n");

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
		meta.artist_name ?? "",
		meta.track_name ?? "",
		recording_msid ?? "",
		Number.isFinite(ms) && ms > 0 ? ms : 0,
		meta.release_name ?? "",
		map.caa_id && map.caa_release_mbid ? `${map.caa_release_mbid}/${map.caa_id}` : "",
	];
}

// Blättert von den neuesten Listens zurück, bis `until` erreicht ist (oder nichts mehr kommt).
export async function fetchListens(name, until, onProgress) {
	const rows = [];
	const seen = new Set();
	let maxTs = 0;
	for (;;) {
		const { listens } = await get(
			`${encodeURIComponent(name)}/listens?count=1000${maxTs ? `&max_ts=${maxTs}` : ""}`,
			() => onProgress?.(rows.length, true),
		);
		if (!listens.length) return rows;
		let added = 0;
		let oldest = Infinity;
		for (const listen of listens) {
			oldest = Math.min(oldest, listen.listened_at);
			const row = toRow(listen);
			const key = rowKey(row);
			if (seen.has(key)) continue;
			seen.add(key);
			rows.push(row);
			added++;
		}
		onProgress?.(rows.length, false);
		if (oldest < until) return rows;
		// max_ts ist exklusiv: +1, damit weitere Einträge derselben Sekunde nicht verloren gehen.
		// shortcut: mehr als 1000 Listens in einer Sekunde würden übersprungen, das kommt nicht vor.
		maxTs = added ? oldest + 1 : oldest;
	}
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
export const clearCache = async () => {
	try {
		for (const name of ["users", "covers"]) await request((await store(name, "readwrite")).clear());
	} catch (err) {
		console.warn("Cache not cleared:", err);
	}
};

// -----------------------------------------------------------------------------

/**
 * Liefert {rows, offline}. onProgress(geladen, gesamt, wartet)
 * full = alles neu laden.
 */
export async function load(name, onProgress, full = false) {
	const key = name.toLowerCase();
	const cached = full ? undefined : await readCache("users", key);
	try {
		const { count: serverCount } = await get(`${encodeURIComponent(name)}/listen-count`);
		const save = async (rows) => {
			await writeCache("users", key, { rows, serverCount });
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

		return save(await fetchListens(name, 0, (n, waiting) => onProgress?.(n, serverCount, waiting)));
	} catch (err) {
		if (cached) return { rows: cached.rows, offline: err.message };
		throw err;
	}
}
