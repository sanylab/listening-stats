// Zählen wie im Tidal-Plugin: norm, normTitle und splitArtists stammen aus PlayerBar.mjs,
// das Zusammenfassen aus playcounts.py. test.mjs vergleicht beides.

export const norm = (text) =>
	(text ?? "")
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replaceAll("ß", "ss")
		.replaceAll("&", " and ")
		.replaceAll("$", "s")
		.replace(/[^\p{L}\p{N}_\s]/gu, " ")
		.split(/\s+/)
		.filter(Boolean)
		.join(" ");

export const normTitle = (title) =>
	norm(
		(title ?? "")
			.replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/gi, "")
			.replace(/\s+(?:feat\.?|ft\.?|featuring)\s.*$/i, ""),
	);

// [[Schlüssel, Schreibweise], ...] ohne Doppelte
export const artistParts = (artist) => [
	...new Map(
		(artist ?? "")
			.split(/\s*(?:,|;|&| x | \/ |\bfeat\.?\s|\bft\.?\s|\bfeaturing\s|\bund\s|\band\s)\s*/i)
			.map((raw) => [norm(raw), raw.trim()])
			.filter(([key]) => key),
	),
];

export const splitArtists = (artist) => artistParts(artist).map(([key]) => key);

const memo = (fn) => {
	const cache = new Map();
	return (text) => {
		let value = cache.get(text);
		if (value === undefined) cache.set(text, (value = fn(text)));
		return value;
	};
};
const titleKey = memo(normTitle);
const albumKey = memo(norm);
const parts = memo(artistParts);

// Lokaler Kalendertag / Monat eines Zeitstempels (Sekunden)
export const day = (ts) => {
	const d = new Date(ts * 1000);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const month = (ts) => day(ts).slice(0, 7);

// Kalendertag verschoben um Monate, dann Tage. Gibt es den Tag dort nicht, gilt der letzte des Monats (31. Mai -> 30. April)
export const moveDay = (b, days, months = 0) => {
	const [y, m, d] = b.split("-").map(Number);
	return day(new Date(y, m - 1 + months, Math.min(d, new Date(y, m + months, 0).getDate()) + days) / 1000);
};
// Zeitraum aus zwei Klicks: Der erste beginnt neu, der zweite ergänzt das andere Ende, egal in welcher Reihenfolge
export const pickDay = (range, b) => (range.length === 1 ? [...range, b].sort() : [b]);

const addSeries = (target, series) => {
	for (const [bucket, n] of Object.entries(series)) target[bucket] = (target[bucket] ?? 0) + n;
};

// Zeiträume: "4w", "6m", "jahr", "2024", "2026-03-01..2026-04-15" (letzter Tag zählt mit) oder "" (alles)
// -> [von, bis) in Sekunden
export function period(id, now = new Date()) {
	const seconds = (date) => Math.floor(date.getTime() / 1000);
	const y = now.getFullYear();
	const m = now.getMonth();
	const d = now.getDate();
	if (id === "4w") return [seconds(new Date(y, m, d - 27)), Infinity];
	if (id === "6m") return [seconds(new Date(y, m - 6, d + 1)), Infinity];
	if (id === "jahr") return [seconds(new Date(y, 0, 1)), Infinity];
	if (/^\d{4}$/.test(id)) return [seconds(new Date(Number(id), 0, 1)), seconds(new Date(Number(id) + 1, 0, 1))];
	const range = /^(\d{4})-(\d\d)-(\d\d)\.\.(\d{4})-(\d\d)-(\d\d)$/.exec(id);
	if (range) {
		const [, y1, m1, d1, y2, m2, d2] = range.map(Number);
		const from = seconds(new Date(y1, m1 - 1, d1));
		const last = seconds(new Date(y2, m2 - 1, d2));
		// Date rechnet den 30.2. still in den März um: nur gelten lassen, was unverändert zurückkommt
		if (`${day(from)}..${day(last)}` === id && from <= last) return [from, seconds(new Date(y2, m2 - 1, d2 + 1))];
	}
	return [0, Infinity];
}

const GUESS = 210_000; // 3:30, wenn die Länge eines Songs nirgends steht

// Plays ohne Dauer: Länge desselben Songs aus einem anderen Play, sonst geschätzt (dann steht hinten true).
export function fillDurations(rows) {
	if (rows.every((r) => r[4] > 0)) return rows;
	const id = (r) => `${parts(r[1] ?? "")[0]?.[0]}|${titleKey(r[2] ?? "")}`;
	const known = new Map();
	for (const r of rows) if (r[4] > 0) known.set(id(r), Math.max(known.get(id(r)) ?? 0, r[4]));
	return rows.map((r) => {
		if (r[4] > 0) return r;
		const ms = known.get(id(r));
		return [...r.slice(0, 4), ms ?? GUESS, r[5] ?? "", r[6] ?? "", !ms];
	});
}

// Trägt einen Play in die Songs bzw. Alben ein: gleicher Schlüssel + gemeinsamer Artist = derselbe Eintrag.
function add(groups, key, names, ts, ms, guessed, bucket, title, artist, release, cover) {
	let group = groups.get(key);
	if (!group) groups.set(key, (group = []));
	let entry;
	for (let i = 0; i < group.length; i++) {
		const other = group[i];
		if (!names.some(([a]) => other.artists.has(a))) continue;
		if (!entry) {
			entry = other;
			continue;
		}
		for (const a of other.artists) entry.artists.add(a);
		entry.count += other.count;
		entry.ms += other.ms;
		entry.guessed += other.guessed;
		entry.length = Math.max(entry.length, other.length);
		addSeries(entry.series, other.series);
		entry.first = Math.min(entry.first, other.first);
		entry.cover ||= other.cover;
		entry.release ||= other.release;
		if (other.last > entry.last) [entry.last, entry.title, entry.artist] = [other.last, other.title, other.artist];
		group.splice(i--, 1);
	}
	if (!entry) {
		entry = { key, artists: new Set(), count: 0, ms: 0, guessed: 0, length: 0, first: ts, last: 0, series: {}, title: "", artist: "", release: "", cover: "" };
		group.push(entry);
	}
	for (const [a] of names) entry.artists.add(a);
	entry.count++;
	entry.ms += ms;
	if (guessed) entry.guessed++;
	// Songlänge = längster Play (gehört werden kann höchstens der ganze Song)
	else entry.length = Math.max(entry.length, ms);
	entry.series[bucket] = (entry.series[bucket] ?? 0) + 1;
	if (ts < entry.first) entry.first = ts;
	if (ts > entry.last) [entry.last, entry.title, entry.artist] = [ts, title, artist];
	entry.release ||= release;
	entry.cover ||= cover;
}

/**
 * rows: [[Zeitstempel, Artist, Titel, ID, gehörte ms, Album, Cover, Dauer geschätzt?]], Reihenfolge egal.
 * guessed zählt überall die Plays mit geschätzter Dauer.
 * excluded: [{key: Titel-Schlüssel, artists: [Artist-Schlüssel]}]
 * bucket: Einteilung für die Verlaufs-Diagramme (month oder day)
 */
export function count(rows, excluded = [], bucket = month) {
	const groups = new Map(); // Songs
	const albumGroups = new Map();
	const artists = new Map();
	const series = {};
	const hours = new Array(24).fill(0); // Streams je Tageszeit
	const weekdays = new Array(7).fill(0); // Montag zuerst
	let total = 0;
	let totalMs = 0;
	let totalGuessed = 0;
	let first = Infinity;
	let last = 0;

	for (const [ts, artist, title, , ms = 0, release = "", cover = "", guessed = false] of rows) {
		const key = titleKey(title ?? "");
		const names = parts(artist ?? "");
		if (excluded.some((x) => x.key === key && names.some(([a]) => x.artists.includes(a)))) continue;
		const at = bucket(ts);
		total++;
		totalMs += ms;
		if (guessed) totalGuessed++;
		const time = new Date(ts * 1000);
		hours[time.getHours()]++;
		weekdays[(time.getDay() + 6) % 7]++;
		series[at] = (series[at] ?? 0) + 1;
		if (ts < first) first = ts;
		if (ts > last) last = ts;
		if (!names.length) continue;
		const album = albumKey(release);
		if (album) add(albumGroups, album, names, ts, ms, guessed, at, release, artist, release, cover);
		if (!key) continue;

		for (const [a, name] of names) {
			let entry = artists.get(a);
			if (!entry) artists.set(a, (entry = { key: a, name, count: 0, ms: 0, guessed: 0, first: ts, last: 0, series: {} }));
			entry.count++;
			entry.ms += ms;
			if (guessed) entry.guessed++;
			entry.series[at] = (entry.series[at] ?? 0) + 1;
			if (ts < entry.first) entry.first = ts;
			if (ts > entry.last) [entry.last, entry.name] = [ts, name]; // Schreibweise vom letzten Play
		}
		if (key === "unknown track name") continue; // kein Song, der Artist zählt trotzdem
		add(groups, key, names, ts, ms, guessed, at, title, artist, release, cover);
	}

	const byCount = (a, b) => b.count - a.count || b.last - a.last;
	return {
		total,
		ms: totalMs,
		guessed: totalGuessed,
		series,
		hours,
		weekdays,
		first: total ? first : 0,
		last,
		groups,
		albumGroups,
		artists,
		topSongs: [...groups.values()].flat().sort(byCount),
		topArtists: [...artists.values()].sort(byCount),
		topAlbums: [...albumGroups.values()].flat().sort(byCount),
	};
}

// Platz = 1 + Anzahl der Einträge mit mehr Plays (Gleichstand teilt sich den Platz, wie im Plugin)
export const rank = (sorted, n) => {
	let low = 0;
	let high = sorted.length;
	while (low < high) {
		const mid = (low + high) >> 1;
		if (sorted[mid].count > n) low = mid + 1;
		else high = mid;
	}
	return low + 1;
};

// Wie findSong im Plugin: alle Einträge mit diesem Titel und einem der Artists
export const findSong = (data, title, artist) => findByKeys(data, normTitle(title), splitArtists(artist));
export const findAlbum = (data, title, artist) => findByKeys(data, norm(title), splitArtists(artist), data.albumGroups, data.topAlbums);

// Alle Plays von diesem Album (album = Ergebnis von findAlbum)
export const albumRows = (rows, album) =>
	rows.filter((r) => albumKey(r[5] ?? "") === album.key && parts(r[1] ?? "").some(([a]) => album.artists.has(a)));

function findByKeys(data, key, wanted, groups = data.groups, sorted = data.topSongs) {
	const hits = (groups.get(key) ?? []).filter((e) => wanted.some((a) => e.artists.has(a)));
	if (!hits.length) return undefined;
	const series = {};
	for (const hit of hits) addSeries(series, hit.series);
	const total = hits.reduce((sum, hit) => sum + hit.count, 0);
	const latest = hits.reduce((a, b) => (b.last > a.last ? b : a));
	return {
		key: latest.key,
		artists: new Set(hits.flatMap((hit) => [...hit.artists])),
		title: latest.title,
		artist: latest.artist,
		count: total,
		ms: hits.reduce((sum, hit) => sum + hit.ms, 0),
		guessed: hits.reduce((sum, hit) => sum + hit.guessed, 0),
		length: Math.max(...hits.map((hit) => hit.length)),
		release: latest.release || hits.find((hit) => hit.release)?.release || "",
		cover: latest.cover || hits.find((hit) => hit.cover)?.cover || "",
		rank: rank(sorted, total), // Treffer selbst haben nie mehr als ihre Summe
		first: Math.min(...hits.map((hit) => hit.first)),
		last: latest.last,
		series,
	};
}

// Artists, die alle gehört haben
export function commonArtists(all) {
	const result = [];
	for (const artist of all[0].topArtists) {
		const entries = all.map((d) => d.artists.get(artist.key));
		if (entries.every(Boolean)) result.push({ name: artist.name, counts: entries.map((e) => e.count) });
	}
	return sortShared(result);
}

// Songs bzw. Alben, die alle gehört haben, mit dem ersten Play je Person
export const commonSongs = (all) => common(all, "groups", "topSongs");
export const commonAlbums = (all) => common(all, "albumGroups", "topAlbums");

function common(all, groups, top) {
	const result = [];
	const used = new Set();
	for (const song of all[0][top]) {
		if (used.has(song)) continue;
		const hits = all.map((d) => findByKeys(d, song.key, [...song.artists], d[groups], d[top]));
		if (!hits.every(Boolean)) continue;
		for (const e of all[0][groups].get(song.key)) if ([...e.artists].some((a) => hits[0].artists.has(a))) used.add(e);
		result.push({
			title: song.title,
			artist: song.artist,
			release: song.release,
			cover: song.cover,
			counts: hits.map((h) => h.count),
			firsts: hits.map((h) => h.first),
		});
	}
	return sortShared(result);
}

// Übereinstimmung von 0 bis 1: der Anteil der Streams, der bei allen auf dieselben Einträge fällt.
// common = commonArtists(all) bzw. commonSongs(all), tops = topArtists bzw. topSongs je Person
export const overlap = (common, tops) => {
	const totals = tops.map((top) => sum(top.map((e) => e.count)));
	return Math.min(1, sum(common.map(({ counts }) => Math.min(...counts.map((n, i) => n / totals[i])))));
};

// Was nur diese Person gehört hat
export const onlyArtists = (own, others) => own.topArtists.filter((a) => !others.some((d) => d.artists.has(a.key)));
export const onlySongs = (own, others) =>
	own.topSongs.filter((s) => !others.some((d) => (d.groups.get(s.key) ?? []).some((e) => [...s.artists].some((a) => e.artists.has(a)))));

// Am wichtigsten ist, was alle oft gehört haben
const sum = (list) => list.reduce((a, b) => a + b, 0);
const sortShared = (list) =>
	list.sort((a, b) => Math.min(...b.counts) - Math.min(...a.counts) || sum(b.counts) - sum(a.counts));
