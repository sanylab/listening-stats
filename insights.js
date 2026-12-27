// Berechnungen über den Ergebnissen von count() ("data"). Keine Anzeige, kein DOM.
import { day, norm, onlySongs, period, rank } from "./stats.js?v=16";

// Fortlaufende Nummer eines Kalendertags "YYYY-MM-DD": Date liest ihn als UTC, dort gibt es keine Zeitumstellung
const number = (key) => Date.parse(key) / 86_400_000;
const daysBetween = (from, to) => number(day(to)) - number(day(from));

// Der gleich lange Zeitraum davor als [von, bis), null wenn die Historie nicht so weit reicht. Läuft der Zeitraum noch, endet auch der
// Vergleich zur jetzigen Stunde: sonst stünde ein angebrochener Tag gegen einen ganzen.
export function previousPeriod(id, oldest, now = new Date()) {
	const [from, to] = period(id, now);
	if (!from || oldest === undefined) return null;
	const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
	const first = new Date(from * 1000);
	const before = (days) => new Date(first.getFullYear(), first.getMonth(), first.getDate() - days);
	let start;
	let end = first;
	if (id === "4w") start = before(28);
	else if (id === "6m") start = new Date(y, m - 12, d + 1);
	else if (id === "jahr" || id === String(y)) {
		start = new Date(y - 1, 0, 1);
		// am 29.2. endet der Vergleich im Vorjahr mit dem 28.2.
		end = new Date(y - 1, m, Math.min(d, new Date(y - 1, m + 1, 0).getDate()) + 1);
	} else if (/^\d{4}$/.test(id)) start = new Date(Number(id) - 1, 0, 1);
	else {
		const days = daysBetween(from, Math.min(to, new Date(y, m, d + 1) / 1000));
		if (days <= 0) return null;
		start = before(days);
	}
	if (to > now / 1000) end = new Date(end - (23 - now.getHours()) * 3_600_000);
	return day(oldest) > day(start / 1000) ? null : [start / 1000, end / 1000];
}

// Die Einträge in data, die zu entry gehören: gleicher Schlüssel + gemeinsamer Artist
const hits = (data, kind, entry) =>
	kind === "artists"
		? [data.artists.get(entry.key) ?? []].flat()
		: (data[kind === "songs" ? "groups" : "albumGroups"].get(entry.key) ?? []).filter((e) => [...entry.artists].some((a) => e.artists.has(a)));

export function movement(current, previous, kind) {
	const top = { songs: "topSongs", artists: "topArtists", albums: "topAlbums" }[kind];
	return (entry) => {
		const place = rank(current[top], entry.count);
		const count = hits(previous, kind, entry).reduce((sum, e) => sum + e.count, 0);
		if (!count) return { place, isNew: true };
		const before = rank(previous[top], count);
		return { place, before, diff: before - place };
	};
}

// Was im Zeitraum zum allerersten Mal lief (all = ganze Historie)
export function discoveries(all, current, from, oldest) {
	// Mit weniger als 30 Tagen Vorgeschichte wäre fast alles "neu"
	if (!from || oldest === undefined || daysBetween(oldest, from) < 30) return { songs: [], artists: [] };
	const fresh = (kind) => (entry) => hits(all, kind, entry).every((e) => e.first >= from);
	return { songs: current.topSongs.filter(fresh("songs")), artists: current.topArtists.filter(fresh("artists")) };
}

export function streaks(series, now = new Date()) {
	const today = day(now / 1000);
	const none = { days: 0, from: "", to: "" };
	let run = none;
	let longest = none;
	for (const key of Object.keys(series).filter((k) => series[k] && k <= today).sort()) {
		run = run.days && number(key) - number(run.to) === 1 ? { days: run.days + 1, from: run.from, to: key } : { days: 1, from: key, to: key };
		if (run.days >= longest.days) longest = run;
	}
	// Heute noch nichts gehört bricht die Serie nicht ab
	return { longest, current: run.days && number(today) - number(run.to) <= 1 ? run : none };
}

export function forgotten(all, now = new Date()) {
	const limit = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90) / 1000;
	return all.topSongs.filter((s) => s.count >= 10 && s.last < limit);
}

// Höchstens drei Sätze. Gewicht = Wert / Schwelle: je weiter darüber, desto auffälliger.
export function sentences(data, bucketDays) {
	const { total, weekdays, hours, topArtists, topSongs } = data;
	if (bucketDays < 14 || total < 100) return [];
	const found = [];
	const notice = (value, threshold, text) => value >= threshold && found.push([value / threshold, text(Math.round(value * 100))]);
	const share = (from, to) => hours.slice(from, to).reduce((a, b) => a + b, 0) / total;

	// Gleichanteil 14 %. Unter 8 Wochen reicht ein einziger langer Abend für einen Ausreißer.
	if (bucketDays >= 28) {
		const most = Math.max(...weekdays);
		const name = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][weekdays.indexOf(most)];
		notice(most / total, bucketDays < 56 ? 0.25 : 0.2, (p) => `${name} is the biggest day: ${p}% of all streams`);
	}
	// Gleichanteil je 21 % (5 Stunden). Nachts schlafen die meisten, deshalb fällt schon ein Viertel auf.
	const before = found.length;
	notice(share(0, 5), 0.25, (p) => `Late nights: ${p}% of all streams are between 00:00 and 05:00`);
	notice(share(5, 10), 0.3, (p) => `Early starts: ${p}% of all streams are between 05:00 and 10:00`);
	// Gleichanteil 4 %, auf 14 wache Stunden verteilt 7 %. Nur ohne die beiden Sätze davor, sonst steht dasselbe zweimal da.
	if (found.length === before) {
		const most = Math.max(...hours);
		const hour = (h) => `${String(h % 24).padStart(2, "0")}:00`;
		const peak = hours.indexOf(most);
		notice(most / total, 0.08, (p) => `Peak hour is ${hour(peak)} to ${hour(peak + 1)}: ${p}% of all streams`);
	}
	// Üblich sind für den Spitzenreiter unter 10 % (Artist) bzw. 1-2 % (Song)
	const song = topSongs[0];
	const repeat = song?.count >= 15 && song.count / total >= 0.05;
	if (repeat) notice(song.count / total, 0.05, (p) => `“${song.title}” by ${song.artist} is on repeat: ${p}% of all streams`);
	// Besteht der Artist fast nur aus diesem Song, sagt ein zweiter Satz nichts Neues
	const [artist, second] = topArtists;
	if (artist && !(repeat && song.artists.has(artist.key) && song.count >= 0.8 * artist.count)) {
		if (artist.count / total >= 0.1) notice(artist.count / total, 0.1, (p) => `${artist.name} is on heavy rotation: ${p}% of all streams`);
		// Über viele Jahre verteilt sich alles, dann zählt der Abstand zum Nächsten
		else if (second && artist.count / total >= 0.05) notice(artist.count / second.count, 1.5, (p) => `${artist.name} is far ahead: ${(p / 100).toFixed(1)} times as many streams as ${second.name}`);
	}
	// Sieben von zehn Streams ein anderer Song: kaum Wiederholungen
	notice(topSongs.length / total, 0.7, () => `A wide mix: ${topSongs.length.toLocaleString("en-GB")} different tracks in ${total.toLocaleString("en-GB")} streams`);

	return found.sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, text]) => text);
}

// Songs, die andere oft hören und own noch nie
export function recommendations(own, others) {
	const candidates = others.flatMap((data, from) => onlySongs(data, [own]).filter((s) => s.count >= 5).map((song) => ({ song, from })));
	const seen = new Map(); // Titel-Schlüssel -> Artists, unter denen der Song schon vorkam
	const picks = [];
	for (const pick of candidates.sort((a, b) => b.song.count - a.song.count)) {
		const { key, artists } = pick.song;
		const known = seen.get(key) ?? new Set();
		if (![...artists].some((a) => known.has(a))) picks.push(pick);
		seen.set(key, new Set([...known, ...artists]));
	}
	const familiar = ({ song }) => [...song.artists].some((a) => own.artists.has(a));
	return picks.sort((a, b) => familiar(b) - familiar(a));
}

export function search(data, query, limit = 8) {
	const q = norm(query);
	if (!q) return [];
	const found = [];
	for (const [kind, list] of [["artist", data.topArtists], ["song", data.topSongs], ["album", data.topAlbums]])
		for (const entry of list) {
			const text = ` ${norm(`${entry.title ?? entry.name} ${entry.artist ?? ""}`)}`;
			if (text.includes(q)) found.push({ kind, entry, start: text.includes(` ${q}`) });
		}
	found.sort((a, b) => b.start - a.start || b.entry.count - a.entry.count);
	return found.slice(0, limit).map(({ kind, entry }) => ({ kind, entry }));
}
