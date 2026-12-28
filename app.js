import { FINE, NEUTRAL, coverColors, paint, palette, ringCurve, shades, tileColors, usePalette } from "./art.js?v=47";
import { RIM, clash, playInView } from "./clash.js?v=47";
import { coverPage, dropWaiting, isMissing, retryMissing, searchGenre, sources } from "./covers.js?v=47";
import { clean, clearCache, load, overview, playingNow } from "./data.js?v=47";
import { coverBox, drawCover, floorOf, melt } from "./ground.js?v=47";
import { discoveries, forgotten, movement, previousPeriod, recommendations, search, streaks } from "./insights.js?v=47";
import { flow } from "./count.js?v=47";
import { best, deck, duel, flip, frame as mobileFrame, hiddenBand, invite, keep, phone, picker, place, setup, shortcuts } from "./mobile.js?v=47";
import { burst, carry, dots, loading as arriving, recolor, stir, touch } from "./motion.js?v=47";
import { recapData, recapDialog } from "./recap.js?v=47";
import { drawRidge, drawRiver, drawSleeve, drawTrace, firstOf, history as valuesOf, riverOf, steadyFrom } from "./waves.js?v=47";
import {
	albumRows, artistParts, commonAlbums, commonArtists, commonSongs, count, day, fillDurations, findAlbum, findSong, month, moveDay, onlyArtists, onlySongs, overlap, period, pickDay, rank,
	splitArtists,
} from "./stats.js?v=47";

const MAX_PEOPLE = 8; // so viele Farben gibt es
const GENRE_ARTISTS = 30; // Genres kommen von den meistgehörten Artists

// --- Kleinkram ---------------------------------------------------------------

// Alles Fremde (Titel, Namen) landet nur als Text im DOM.
const h = (tag, props = {}, ...children) => {
	const el = Object.assign(document.createElement(tag), props);
	el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
	return el;
};
const css = (el, values) => {
	for (const [name, value] of Object.entries(values)) el.style.setProperty(name, value);
	return el;
};
const num = (n) => n.toLocaleString("en-GB");
const plural = (n, word) => (n === 1 ? word : `${word}s`);
const streams = (n) => `${num(n)} ${plural(n, "stream")}`;
const minutes = (ms) => Math.round(ms / 60000);
const percent = (part) => (part > 0 && part < 0.01 ? "<1%" : `${Math.round(part * 100)}%`);
// "~" und Beschriftung, wenn Songlängen fehlen und geschätzt sind (siehe fillDurations)
const mins = (entry) => `${entry.guessed ? "~" : ""}${num(minutes(entry.ms))}\u00a0min`;
const time = (entry) => (entry.ms < 36_000_000 ? mins(entry) : `${entry.guessed ? "~" : ""}${num(Math.round(entry.ms / 3_600_000))}\u00a0h`);
const quality = (guessed, all) => (guessed ? (guessed === all ? "estimated" : "partly estimated") : "approx.");
// geschützte Leerzeichen: ein Datum bricht nie um
const date = (ts) =>
	new Date(ts * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).replaceAll(" ", "\u00a0");
const and = (items) => items.flatMap((item, i) => [i ? (i === items.length - 1 ? " and " : ", ") : "", item]);
const ago = (ts) => {
	const min = Math.max(0, Math.floor((Date.now() / 1000 - ts) / 60));
	return min < 60 ? `${min} min ago` : min < 1440 ? `${Math.floor(min / 60)} h ago` : date(ts);
};
const duration = (ms) => {
	const s = Math.round(ms / 1000);
	return ms ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "–";
};
// "2026-12" -> "Dec 2026", "2026-12-25" -> "25 Dec 2026"
const bucketName = (b, options) =>
	b.length === 4 ? b : new Date(`${b}${b.length === 7 ? "-01" : ""}T12:00`).toLocaleDateString("en-GB",
		options ?? { day: b.length === 7 ? undefined : "numeric", month: "short", year: "numeric" });

const stored = (key) => {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
};
const remember = (key, value) => {
	try {
		localStorage.setItem(key, value);
		return true;
	} catch {
		return false;
	}
};

const turn = Math.trunc(Math.abs(Number(stored("palette") ?? Math.floor(Math.random() * 6)))) || 0;
usePalette(turn);
remember("palette", turn + 1); // beim nächsten Besuch die nächste

// --- Adresse -----------------------------------------------------------------

// Alles steht hinter dem #: diesen Teil schickt der Browser nicht an den Webserver, Namen und Songs
// landen also nicht in dessen Protokollen. Links mit ?u=… gehen weiter und werden umgeschrieben. Steht schon etwas hinter dem #,
// hat nur ein anderer Dienst etwas angehängt (?fbclid=…).
if (location.search) history.replaceState(null, "", location.pathname + (location.hash || `#${location.search.slice(1)}`));

// Namen sind durch Kommas getrennt, deshalb wird die Adresse selbst zerlegt.
// target: {title, artist} = Song-Seite, {album, artist} = Album-Seite, {artist} = Artist-Seite, null = Profil/Vergleich
function route() {
	const address = location.hash.slice(1);
	const params = new URLSearchParams(address);
	const raw = address.split("&").find((p) => p.startsWith("u="))?.slice(2) ?? "";
	const names = [];
	for (const part of raw.split(",", 4 * MAX_PEOPLE)) {
		let name = part.slice(0, 1000);
		try {
			name = decodeURIComponent(name.replaceAll("+", " "));
		} catch {}
		name = clean(name).trim();
		if (name && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
	}
	const title = clean(params.get("song"));
	const album = clean(params.get("album"));
	const artist = clean(params.get("artist"));
	const zeit = params.get("zeit") ?? "";
	return {
		names: names.slice(0, MAX_PEOPLE),
		target: title ? { title, artist } : album ? { album, artist } : artist ? { artist } : null,
		// period() rechnet Ungültiges zu "alles", das beginnt bei 0
		zeit: /^(4w|6m|jahr|\d{4}|\d{4}-\d\d-\d\d\.\.\d{4}-\d\d-\d\d)$/.test(zeit) && period(zeit)[0] ? zeit : "",
	};
}

// Links behalten den gewählten Zeitraum, außer er wird mit angegeben.
const href = (names, target, zeit = route().zeit) => {
	const query = [];
	if (names.length) query.push(`u=${names.map(encodeURIComponent).join(",")}`);
	if (target?.title) query.push(`song=${encodeURIComponent(target.title)}`);
	if (target?.album) query.push(`album=${encodeURIComponent(target.album)}`);
	if (target) query.push(`artist=${encodeURIComponent(target.artist)}`);
	if (zeit) query.push(`zeit=${zeit}`);
	return `#${query.join("&")}`;
};

function go(url, keepScroll) {
	burst();
	history.pushState(null, "", keep(url));
	const was = scrollY;
	if (!keepScroll) scrollTo(0, 0);
	carry(scrollY - was);
	show();
}

addEventListener("popstate", () => {
	burst();
	show();
});
addEventListener("click", (e) => {
	const link = e.target.closest("a[data-nav]");
	if (!link || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
	e.preventDefault();
	go(link.getAttribute("href"));
});
const navLink = (url, props, ...children) => {
	const a = h("a", { href: url, ...props }, ...children);
	a.dataset.nav = "";
	return a;
};
// Jeder Name aus "A, B & C" führt zu seiner Artist-Seite
const artistLinks = (names, artist) =>
	artistParts(artist).flatMap(([, name], i) => [i ? ", " : "", navLink(href(names, { artist: name }), {}, name)]);

// --- Ausgeblendete Songs (pro Person, nur in diesem Browser) -----------------

const NOT_SAVED = "Your browser blocks saving for this site, so this could not be saved.";

const excludedKey = (name) => `ohne:${name.toLowerCase()}`;
const excluded = (name) => {
	try {
		const list = JSON.parse(stored(excludedKey(name)));
		return Array.isArray(list) ? list.filter((x) => typeof x?.key === "string" && Array.isArray(x.artists)) : [];
	} catch {
		return [];
	}
};
function setExcluded(name, list) {
	if (!remember(excludedKey(name), JSON.stringify(list))) alert(NOT_SAVED);
	counted.clear();
	show();
}

// --- Favoriten (nur in diesem Browser) ---------------------------------------

function favorites() {
	try {
		const list = JSON.parse(stored("favoriten"));
		return Array.isArray(list) ? list.filter((n) => typeof n === "string" && n) : [];
	} catch {
		return [];
	}
}
const same = (a) => (b) => a.toLowerCase() === b.toLowerCase();

function star(name) {
	const on = favorites().some(same(name));
	return h("button", {
		className: "star", textContent: on ? "★" : "☆", ariaPressed: on, ariaLabel: `Favorite ${name}`,
		title: on ? "Remove from favorites" : "Add to favorites",
		onclick: () => {
			const others = favorites().filter((n) => !same(name)(n));
			if (!remember("favoriten", JSON.stringify(on ? others : [...others, name]))) alert(NOT_SAVED);
			const { names, target } = route();
			chips(names, target);
		},
	});
}

// Ein Klick auf einen Favoriten öffnet ihn bzw. nimmt ihn dazu; wer schon ausgewählt ist, steht oben
const chosen = (el) => (el.closest("#add") ? route().names : []); // auf der Startseite beginnt die Auswahl neu, auch nach einem falschen Namen
function fillFavorites(box) {
	const names = chosen(box);
	const { target } = route();
	const others = favorites().filter((n) => !names.some(same(n)));
	box.hidden = !others.length;
	box.replaceChildren(h("span", { className: "muted", textContent: "Favorites" }),
		...others.map((name) => h("span", { className: "favorite" }, star(name), navLink(href([...names, name], target), { className: "who" }, dial(name), name))),
		!names.length && others.length > 1 ? navLink(href(others.slice(0, MAX_PEOPLE)), {}, others.length > 2 ? "Compare all" : "Compare both") : "");
}

const nameField = () => h("input", { name: "name", ariaLabel: "ListenBrainz username", placeholder: "ListenBrainz username", autocomplete: "off", autocapitalize: "off", spellcheck: false, required: true });
function addPerson(e) {
	e.preventDefault();
	const names = chosen(e.target);
	const field = e.target.elements.name;
	const name = field.value.trim();
	if (!name) return;
	if (names.some(same(name))) {
		field.oninput = () => field.setCustomValidity("");
		field.setCustomValidity(`${name} is already here.`);
		return field.reportValidity();
	}
	e.target.reset();
	go(href([...names, name], route().target));
}

// --- Daten -------------------------------------------------------------------

const loaded = new Map(); // name -> {rows, offline}
const counted = new Map(); // name|Ausschnitt -> Ergebnis von count()
let queue = Promise.resolve(); // nacheinander laden, wegen des Rate-Limits

const pending = []; // Personen, die gerade laden oder darauf warten
let report = () => {}; // Fortschritt für die gerade sichtbare Seite

function fetchPerson(name, full) {
	const key = name.toLowerCase();
	if (!full && loaded.has(key) && !pending.includes(key)) return Promise.resolve(); // nicht hinter anderen anstellen
	const run = async () => {
		if (!full && loaded.has(key)) return;
		const result = await load(name, (...progress) => report(name, ...progress), full);
		loaded.set(key, { ...result, rows: fillDurations(result.rows) });
		counted.clear();
	};
	pending.push(key);
	const next = queue.then(run).finally(() => pending.splice(pending.indexOf(key), 1));
	queue = next.catch(() => {});
	return next;
}

const oldest = (name) => loaded.get(name.toLowerCase()).rows.at(-1)?.[0];

const rowsIn = (name, from, to) => {
	const { rows } = loaded.get(name.toLowerCase());
	return from || to !== Infinity ? rows.filter((r) => r[0] >= from && r[0] < to) : rows;
};

function counts(name, from, to, bucket) {
	const key = `${name.toLowerCase()}|${from}|${to}|${bucket === day}`;
	if (!counted.has(key)) {
		counted.set(key, count(rowsIn(name, from, to), excluded(name), bucket));
	}
	return counted.get(key);
}

// Alle Tage bzw. Monate von start bis end
function buckets(start, end, bucket) {
	const range = [];
	const cursor = new Date(start * 1000);
	cursor.setHours(12, 0, 0, 0);
	if (bucket === month) cursor.setDate(1);
	while (bucket(cursor.getTime() / 1000) <= bucket(end)) {
		range.push(bucket(cursor.getTime() / 1000));
		if (bucket === month) cursor.setMonth(cursor.getMonth() + 1);
		else cursor.setDate(cursor.getDate() + 1);
	}
	return range;
}

const daysAgo = (n) => {
	const d = new Date();
	d.setHours(0, 0, 0, 0);
	d.setDate(d.getDate() - n);
	return d.getTime() / 1000;
};

// Zeitfenster der Ansicht: bis 2 Monate zeigen die Diagramme Tage, sonst Monate.
function view(names, zeit) {
	const [from, to] = period(zeit);
	const now = Math.floor(Date.now() / 1000);
	const start = Math.max(from, Math.min(now, ...names.map(oldest).filter(Boolean)));
	const end = Math.min(now, to - 1);
	const bucket = end - start <= 62 * 86400 ? day : month;
	return { zeit, from, to, bucket, range: buckets(start, end, bucket) };
}

function person(name, hue, v) {
	return { name, color: color(hue), since: oldest(name), offline: loaded.get(name.toLowerCase()).offline, ...counts(name, v.from, v.to, v.bucket) };
}

// Kleines Zeichen einer Person: ihre Hör-Uhr über die ganze Historie, Mitternacht oben. Gemerkt für Favoriten,
// die noch nicht geladen sind; ohne Daten sind alle Zeiger gleich kurz.
function dial(name) {
	const key = `uhr:${name.toLowerCase()}`;
	let hours = [];
	if (loaded.has(name.toLowerCase())) remember(key, JSON.stringify((hours = allTime(name).hours)));
	else try {
		const saved = JSON.parse(stored(key));
		if (Array.isArray(saved) && saved.length === 24 && saved.every(Number.isFinite)) hours = saved;
	} catch {}
	const known = hours.some(Boolean);
	const max = known ? Math.max(...hours) : 5;
	if (!known) hours = Array(24).fill(1);
	const face = svg("svg", { viewBox: "-24 -24 48 48", class: "dial", "aria-hidden": "true" }, svg("rect", { x: -4.5, y: -4.5, width: 9, height: 9 }));
	hours.forEach((n, i) => {
		const [x, y] = [Math.sin((i * Math.PI) / 12), -Math.cos((i * Math.PI) / 12)];
		const edge = 4 / Math.max(Math.abs(x), Math.abs(y));
		const end = edge + Math.sqrt(n / max) * (23 - edge); // Wurzel: ein Zeichen, kein Diagramm, auch schwache Stunden sollen zu sehen sein
		if (n) face.append(svg("line", { x1: x * edge, y1: y * edge, x2: x * end, y2: y * end }));
	});
	return face;
}

// Unabhängig vom gewählten Zeitraum: die ganze Historie und die letzten 365 Tage, beide Tag für Tag
const allTime = (name) => counts(name, 0, Infinity, day);
const lastYear = (name) => counts(name, daysAgo(364), Infinity, day);

// --- Cover und Bilder aus dem Hörverlauf -------------------------------------

// Cover und Genres kommen vom Internet Archive und von Apple: erst nach einem Ja. "2" = ja, "0" = nein, null = noch nicht
// entschieden. "1" stammt aus einer alten Fassung, da wird neu gefragt.
let choice = stored("bilder");
if (choice === "1") choice = null;
let external = choice === "2";
function setExternal(on) {
	external = on;
	remember("bilder", (choice = on ? "2" : "0"));
	show();
}
// Beim ersten Besuch als Empfehlung. Wer das Fenster nur schließt, hat nichts entschieden: es lädt nichts, beim nächsten Besuch kommt die Frage wieder.
function askExternal() {
	const answer = (on) => {
		box.close();
		setExternal(on);
	};
	const box = h("dialog", { className: "ask", ariaLabel: "Show album covers?", onclose: () => box.remove(), onclick: (e) => e.target === box && box.close() }, h("div", {},
		h("div", { className: "ask-head" }, h("h2", { textContent: "Show album covers?" }), h("button", { className: "plain", ariaLabel: "Close", textContent: "✕", onclick: () => box.close() })),
		h("p", {}, h("b", { textContent: "Recommended." }), " The page takes its colors from your top cover, and you also get your top genres."),
		h("p", { className: "muted", textContent: "Covers and genres come from the Internet Archive and Apple, both in the USA. They would see your IP address, and Apple also the artists, albums and tracks shown. You can change this at the bottom of the page at any time." }),
		h("div", { className: "answers" }, h("button", { className: "loud", autofocus: true, textContent: "Show covers", onclick: () => answer(true) }), h("button", { textContent: "No, without covers", onclick: () => answer(false) }))));
	document.body.append(box);
	box.showModal();
}

// Meldeformular von Tally, geladen erst beim Klick. Mit Strg oder ohne Skript öffnet der Link es in einem eigenen Tab
document.querySelector(".problem").addEventListener("click", (e) => {
	if (e.ctrlKey || e.metaKey || e.shiftKey) return;
	e.preventDefault();
	const form = h("iframe", { src: "https://tally.so/embed/6DRerO?hideTitle=1", title: "Report form", referrerPolicy: "no-referrer" });
	const about = h("p", { className: "muted", textContent: "The form is run by Tally (Belgium). Please leave out anything private." });
	// Tally meldet das Absenden, dann steht hier eine eigene Bestätigung
	const sent = (e) => {
		if (e.origin !== "https://tally.so" || e.source !== form.contentWindow || !String(e.data).includes("Tally.FormSubmitted")) return;
		const done = h("button", { className: "loud", textContent: "Close", onclick: () => box.close() });
		about.remove();
		form.replaceWith(h("p", { role: "status" }, h("b", { textContent: "Thank you, your report was sent." }), " If you left your email, we may get back to you."), h("div", { className: "answers" }, done));
		done.focus();
	};
	const gone = () => {
		removeEventListener("message", sent);
		box.remove();
	};
	addEventListener("message", sent);
	const box = h("dialog", { className: "ask", ariaLabel: "Report a problem", onclose: gone, onclick: (e) => e.target === box && box.close() }, h("div", {},
		h("div", { className: "ask-head" }, h("h2", { textContent: "Report a problem" }), h("button", { className: "plain", ariaLabel: "Close", textContent: "✕", onclick: () => box.close() })),
		form, about));
	document.body.append(box);
	box.showModal();
});

// Bild, das sich bei jeder neuen Größe selbst zeichnet
const resized = new ResizeObserver((entries) => entries.forEach(({ target }) => target.draw()));
function canvas(className, draw) {
	const el = h("canvas", { className, ariaHidden: "true" });
	el.draw = () => {
		const { clientWidth: width, clientHeight: height } = el;
		const scale = Math.min(2, devicePixelRatio || 1);
		if (!width || !height) return;
		Object.assign(el, { width: width * scale, height: height * scale });
		const c = el.getContext("2d");
		c.scale(scale, scale);
		draw(c, width, height);
	};
	resized.observe(el);
	return el;
}

const jobs = new WeakMap();
const visible = new IntersectionObserver((entries) => {
	for (const { isIntersecting, target } of entries) if (isIntersecting) fill(target);
}, { rootMargin: "200px" });
const fill = (box) => {
	const job = jobs.get(box);
	jobs.delete(box);
	visible.unobserve(box);
	return job?.();
};

// Was noch nicht zu sehen ist, lädt im Hintergrund: erst die Seite von oben nach unten, dann die Zeilen hinter "See more"
const ahead = new Set();
let loading = 0;
let soon;
function preload() {
	for (; loading < 6 && ahead.size; loading++) (async () => {
		while (ahead.size) {
			const box = [...ahead].find((el) => el.offsetParent) ?? [...ahead].find((el) => el.isConnected) ?? [...ahead][0]; // versteckte Tabs zuletzt
			ahead.delete(box);
			await Promise.race([fill(box), new Promise((resolve) => setTimeout(resolve, 1500))]); // die Apple-Suche ist langsam und soll die anderen nicht aufhalten
		}
		loading--;
	})();
}

// Bilder mit Schrift neu zeichnen, sobald sie geladen ist
document.fonts.addEventListener("loadingdone", () => document.querySelectorAll("canvas").forEach((el) => el.draw?.()));

// Zeitachse aller Bilder einer Seite: der gewählte Zeitraum, ab da, wo nennenswert gehört wurde
let shownRange = [];
let coverRange = []; // für die Kurven auf den Covern: bei „All time“ erst, seit regelmäßig gehört wird
const spanOf = (range, series) => range.slice(firstOf(valuesOf(series, range)));
// Für Listen aus der ganzen Historie
const wholeSpan = (name) => {
	const range = oldest(name) ? buckets(oldest(name), Date.now() / 1000, month) : [];
	return range.slice(steadyFrom(valuesOf(allTime(name).series, range)));
};
// Zeitachse für einen Song, ein Album oder einen Artist: ab dem ersten Hören, aber mindestens 6 Schritte, damit eine Kurve zu sehen ist.
// Lief er überwiegend vor dem Beginn von range, geht sie weiter zurück
function reaching(range, series = {}) {
	const early = Object.keys(series).filter((b) => b.slice(0, 7) < range[0]?.slice(0, 7)).sort();
	if (sum(early.map((b) => series[b])) <= sum(valuesOf(series, range))) return range.slice(Math.max(0, Math.min(valuesOf(series, range).findIndex(Boolean), range.length - 6)));
	return buckets(new Date(`${early[0].slice(0, 7)}-01T12:00`) / 1000, new Date(`${range.at(-1).slice(0, 7)}-01T12:00`) / 1000, month);
}
const merged = (list) => {
	const all = {};
	for (const series of list) for (const [b, n] of Object.entries(series ?? {})) all[b] = (all[b] ?? 0) + n;
	return all;
};
const river = (songs, range = shownRange) => {
	const found = range.length ? riverOf(songs.slice(0, innerWidth < 620 ? 5 : 11), range) : null;
	return found && { layers: found.layers, ticks: axisTicks(found.range) };
};

// Zeitachse und Werte der Kurve auf einem Cover
function curveOf(item) {
	const series = typeof item.series === "function" ? item.series() : item.series;
	const range = reaching(item.range ?? coverRange, series);
	return { range, values: valuesOf(series, range) };
}
// Kurz wie „May ’25“, bei Tagen „7 Dec“
const shortName = (b) => (b.length > 7 ? bucketName(b, { day: "numeric", month: "short" }) : `${bucketName(b, { month: "short" })} ’${b.slice(2, 4)}`);

// item: {artist, release, title, cover} für die Suche; dazu wahlweise by (alle Artists des Songs, wenn artist nur einer davon ist), series (Verlauf, auch als Funktion), range (eigene Zeitachse),
// upright (Artist) und invented (Beispiel: nie danach suchen). label ist der Name auf dem Ersatz-Cover.
const colorsOf = (item, label) => palette(item.upright ? label : item.release || label);
const pageColors = () => ["--page", "--bar", "--accent"].map((name) => getComputedStyle(document.documentElement).getPropertyValue(name));
// parts = [{colors, el, place}], bei zwei Personen zwei. el ist der Kopf mit dem Cover: hat jeder Teil eins, laufen sie in die Seite aus.
let heads = [];
function repaint(...parts) {
	paint(...parts.map((part) => part.colors));
	document.querySelectorAll(".cover canvas:not(.trace)").forEach((el) => el.draw());
	heads = parts.every((part) => part.colors.pixels) ? parts : [];
	document.documentElement.classList.toggle("melted", heads.length > 0);
	drape();
	for (const { el } of parts) el?.draw();
	recolor();
}
let draped = [];
function drape() {
	const away = (el) => phone.matches && el.isConnected && !el.clientWidth; // in einem anderen Tab
	if (!heads.length || heads.some(({ el }) => !el.clientWidth && !away(el))) return; // noch nicht auf der Seite, dann meldet sich resized
	const page = document.documentElement;
	const boxes = heads.map(({ el, colors, place }, i) => {
		const { left, top, width, height } = away(el) ? hiddenBand(i, heads.length) : el.getBoundingClientRect();
		const box = coverBox(width, height, place);
		return { data: colors.pixels, x: left + box.x, y: top + scrollY, width: box.width, height };
	});
	const width = page.clientWidth;
	const now = [width, ...boxes.flatMap(Object.values)];
	if (now.length === draped.length && now.every((value, i) => value === draped[i])) return;
	draped = now;
	const height = Math.max(...boxes.map((box) => box.y + box.height)) + 1000;
	const ground = melt(boxes, width, height);
	page.style.setProperty("--melt", `url(${ground.toDataURL()})`);
	page.style.setProperty("--fall", `${height}px`);
	page.style.setProperty("--floor", `url(${floorOf(ground).toDataURL()})`); // so geht es bis zum Ende der Seite weiter
}
resized.observe(Object.assign(document.querySelector("header"), { draw: drape })); // wird sie höher, rutscht das Cover

// Zu jedem Bild von Apple gehört der Link in den Store. badge = Apples Zeichen (unverändert, mind. 30 px hoch): laut Apple
// nur einmal je Seite, deshalb nur oben im Kopf, sonst reiner Text
const storeLink = (store, name, badge) => h("a", { className: "store", href: store, target: "_blank", rel: "noopener noreferrer", ariaLabel: `Listen on Apple Music: ${name}` },
	badge ? h("img", { src: "apple-music.svg", alt: "", height: 32, width: 110 }) : "Listen on Apple Music");

// Fehlt ein Cover, kann es jeder bei MusicBrainz eintragen, von dort kommen die Cover. Hier ist dafür nichts zu verwalten.
// Das Album wird erst beim Klick gesucht. Das Fenster öffnet sich sofort, sonst hält es der Browser für unerwünschte Werbung
async function addCover(item) {
	const page = open("", "_blank");
	if (page) {
		page.opener = null;
		page.document.body.textContent = "Looking for the album on MusicBrainz …";
	}
	const url = await coverPage(item);
	if (page) page.location.replace(url);
	else location.assign(url);
}
// Kleine Karte am Rand, bis man sie einmal wegklickt
function noticeMissing() {
	if (stored("hinweis") || main.querySelector(".notice")) return;
	const box = h("p", { className: "notice", role: "status" }, h("span", {}, "Missing covers? Click ", h("b", { textContent: "!" }), " on a cover to add it on MusicBrainz."),
		h("button", { className: "plain", ariaLabel: "Dismiss", textContent: "✕", onclick: () => {
			remember("hinweis", "1");
			box.remove();
		} }));
	main.append(box);
}
// Das Ausrufezeichen liegt im Link der Zeile, darum kein eigener Knopf. Mit der Tastatur geht es über die Seite des Songs (offerCover)
const lack = (item) => h("span", { className: "lack", textContent: "!", title: "No cover yet. Add it on MusicBrainz", onclick: (e) => {
	e.preventDefault();
	e.stopPropagation();
	addCover(item);
} });
async function offerCover(item, head) {
	if (!external) return;
	for await (const _ of sources(item)) return;
	if (!(await isMissing(item))) return;
	head.querySelector(".lead > div").append(h("p", { className: "report" }, "No cover yet. ", h("button", { className: "plain", textContent: "Add it on MusicBrainz", onclick: () => addCover(item) })));
}

// Feld mit Cover oder Ersatz, gefüllt erst, wenn es zu sehen ist. extra: big = groß und mit Hörverlauf, traced = klein mit Hörverlauf
function cover(item, label, extra = "small") {
	const box = h("span", { className: `cover ${extra}` });
	box.setAttribute("aria-hidden", "true");
	let curve;
	const trace = () => (curve ??= curveOf(item)).values; // erst beim Zeichnen, die Suche nach dem Song kostet Zeit
	const big = extra === "big";
	const when = (i, width) => (width < 200 || curve.range[i].length > 7 ? shortName(curve.range[i]) : bucketName(curve.range[i]));
	if (extra === "marked") when.size = 9; // Karten in Overview: Die Schilder treten zurück
	const sleeve = () => {
		if (box.firstChild) return;
		const picture = { name: label, artist: extra !== "marked" && item.artist !== label && item.artist, values: trace(), colors: colorsOf(item, label), when };
		// neben echten Covern hält sich das Ersatzbild an die Farben der Seite
		box.append(canvas("", (c, width, height) => drawSleeve(c, external ? { ...picture, colors: pageColors() } : picture, width, height)));
	};
	// true, wenn das Bild lädt. Ein kleines ersetzt nie ein scharfes.
	const image = (src) => new Promise((resolve) => h("img", { alt: "", onerror: () => resolve(false), onload: (e) => {
		resolve(true);
		if (box.querySelector("img")?.naturalWidth > e.target.naturalWidth) return;
		box.replaceChildren(e.target);
		if (extra !== "small") box.append(canvas("trace", (c, width, height) => drawTrace(c, trace(), width, height, when)));
	}, src }));
	const sharp = async (urls) => {
		for (const url of urls) if (await image(url)) return;
	};
	jobs.set(box, async () => {
		if (!external || item.invented) return sleeve();
		setTimeout(sleeve, 400); // dauert die Suche, ist das Feld so lange nicht leer
		for await (const { small, large, store } of sources(item)) {
			if (!external) break; // inzwischen abgeschaltet
			if (big) sharp(large);
			if (!(await image(await small))) continue;
			// nicht in den Link der Zeile hinein, sondern darunter
			const host = box.closest("a");
			if (store && host) host.after(storeLink(store, label));
			return;
		}
		sleeve();
		if (!box.isConnected || item.upright || !(await isMissing(item))) return;
		box.append(lack(item));
		noticeMissing();
	});
	if (external && !item.invented) {
		ahead.add(box);
		clearTimeout(soon);
		soon = setTimeout(preload, 200); // erst, wenn die Seite steht
	}
	visible.observe(box);
	return box;
}

// Fertig geladene große Bilder: beim Wechsel des Zeitraums blitzt das Ersatzbild so nicht noch einmal auf
const photos = new Map();
async function openPhoto(url) {
	if (!photos.has(url)) {
		const img = h("img", { crossOrigin: "anonymous" }); // vor src, sonst lassen sich die Farben nicht lesen
		img.src = url;
		await img.decode();
		const c = h("canvas", { width: 48, height: 48 }).getContext("2d", { willReadFrequently: true });
		c.drawImage(img, 0, 0, 48, 48);
		const pixels = c.getImageData(0, 0, 48, 48).data;
		photos.set(url, { img, colors: { ...coverColors(pixels), pixels } });
	}
	return photos.get(url);
}
async function firstOpen(urls) {
	for (const url of urls) try {
		return await openPhoto(await url);
	} catch {}
	return null;
}
// Liefert erst das kleine Bild (oft schon geladen), dann das scharfe. So stehen Bild und Seitenfarben schnell.
async function* sharpen(small, large) {
	const sharp = firstOpen(large);
	const first = await Promise.race([firstOpen([small]), sharp]) ?? await sharp;
	if (!first) return;
	yield first;
	const best = await sharp;
	if (best && best !== first) yield { ...best, colors: first.colors };
}
// known = nur was schon gemerkt ist
// share = für ein Bild, das weitergegeben wird: keins von Apple
async function* photo(item, known, share) {
	if (!external || !item) return;
	for await (const { small, large, store } of sources(item, known)) {
		if (share && store) continue;
		let found;
		if (external) for await (found of sharpen(small, large)) yield store ? { ...found, store, name: item.release || item.title } : found;
		if (found || !external) return;
	}
}
// Das Cover des ersten Songs. Muss es erst gesucht werden oder gibt es keins, steht dort sein Ersatzbild, und nur der
// Hintergrund und die Farben der Seite kommen vom nächsten Song, dessen Cover schon bekannt ist.
async function* firstPhoto([song, ...others]) {
	if (!external || !song) return;
	let curve;
	const sleeve = (c, width, height) => {
		curve ??= curveOf(song);
		const when = (i) => (width < 200 || curve.range[i].length > 7 ? shortName(curve.range[i]) : bucketName(curve.range[i]));
		drawSleeve(c, { name: song.title, artist: song.artist, values: curve.values, colors: pageColors(), when }, width, height);
	};
	let found;
	let standIn = false;
	const next = async function* () {
		for (const other of others) {
			let back;
			for await (back of photo(other, true)) {
				standIn = true;
				yield { colors: back.colors, sleeve };
			}
			if (back) return;
		}
	};
	if (!(await sources(song, true).next()).value) {
		let ready;
		sources(song).next().then(({ value }) => (ready = value));
		for await (const other of next()) {
			if (ready) break; // das eigene ist gleich da
			yield other;
		}
	}
	for await (const own of photo(song)) {
		found = own;
		yield own;
	}
	if (found) return;
	if (!standIn) yield* next();
	if (!standIn) yield { colors: tileColors(colorsOf(song, song.title)), sleeve };
}

let leader; // das Bild, von dem die Seite gerade ihre Farben hat
const neutral = () => {
	leader = null;
	repaint({ colors: NEUTRAL });
};

// Bild über die ganze Breite: sofort der Fluss, das Cover ersetzt ihn, sobald es da ist.
// picture = photo() oder firstPhoto(), look = {colors, layers, ticks} für drawRiver(), trace = {values, when} für die Linie über dem Cover, tint = die Seite nimmt die Farben an (oder eine Funktion, die sie samt Bild bekommt), place siehe coverBox()
function band(picture, look, tint, place) {
	let found;
	const el = canvas("band", (c, width, height) => {
		const melted = heads.some((head) => head.el === el);
		if (melted) drape();
		if (found) drawCover(c, found, width, height, place, melted);
		if (found && look.trace) drawRidge(c, look.trace.values, width, height, look.trace.when);
		const drawn = found ? found.colors.pixels && look.layers?.length && { photo: found.colors.pixels, layers: look.layers, height, ...coverBox(width, height, place) } : drawRiver(c, look, width, height);
		el.shape = drawn;
		touch(el);
	});
	el.look = look;
	if (look.layers?.length) {
		const n = look.loads ? 5000 : sum(look.layers.map((l) => sum(l.values)));
		dots(el, { ...(look.loads ? { kind: "load", name: look.loads } : { kind: "river" }), tone: look.tone, n });
	}
	const use = typeof tint === "function" ? tint : (part) => leader === el && repaint(part);
	if (tint === true) leader = el;
	if (tint) use({ colors: tileColors(look.colors), el, place });
	(async () => {
		let link;
		for await (found of picture ?? []) {
			link?.remove();
			const head = found.store && el.closest(".hero");
			if (head) (head.querySelector(".stores") ?? head.querySelector(".lead > div").appendChild(h("div", { className: "stores" }))).append((link = storeLink(found.store, found.name, !head.querySelector(".store img"))));
			if (tint !== true || leader !== el) el.draw(); // sonst zeichnet repaint()
			if (tint) use({ colors: found.colors, el, place });
		}
	})().catch((err) => console.warn("No cover:", err.message));
	return el;
}

// Für Artists gibt es keine Fotos: das Cover ihres meistgehörten Songs steht für sie. Lieber einer, bei dem sie
// vorn stehen, sonst zeigen zwei, die viel zusammen machen, dasselbe Bild.
const artistItem = (p, artist) => {
	const songs = p.topSongs.filter((s) => s.artists.has(artist.key));
	const song = songs.find((s) => splitArtists(s.artist)[0] === artist.key) ?? songs[0];
	return { artist: artist.name, by: song?.artist, release: song?.release ?? "", title: song?.title ?? "", cover: song?.cover ?? "", upright: true, series: artist.series ?? p.artists?.get(artist.key)?.series };
};
const albumItem = (p, a) => ({
	artist: a.artist, release: a.release || a.title, title: "", cover: a.cover, series: a.series,
});

// --- Diagramme ---------------------------------------------------------------

const tip = document.getElementById("tip");

const tipOff = () => {
	tip.hidden = true;
};
function showTip(content, x, y) {
	tip.replaceChildren(...[content].flat());
	tip.hidden = false;
	tip.style.left = `${Math.min(innerWidth - tip.offsetWidth - 8, Math.max(8, x - tip.offsetWidth / 2))}px`;
	tip.style.top = `${Math.max(8, y - tip.offsetHeight - 6)}px`;
}
// Mit dem Finger bleibt der Hinweis nach dem Antippen stehen, bis man woanders tippt oder scrollt
let release = () => {};
const onLeave = (el, hide) => el.addEventListener("pointerleave", (e) => {
	if (e.pointerType === "touch") release = hide;
	else hide();
});
for (const type of ["pointerdown", "scroll"]) addEventListener(type, () => {
	release();
	release = () => {};
}, { capture: true, passive: true });

// Eine runde Obergrenze für die Achse
const niceMax = (n) => {
	const step = 10 ** Math.floor(Math.log10(Math.max(n, 1)));
	return [1, 2, 4, 6, 8, 10].map((f) => f * step).find((v) => v >= n);
};

const table = (rows) => {
	const details = h("details", { className: "table" }, h("summary", { textContent: "Show as table" }));
	details.addEventListener("toggle", () => {
		if (!details.open || details.children.length > 1) return;
		details.append(h("table", {}, rows().map((cells) => h("tr", {}, cells.map((c) => h("td", { textContent: c }))))));
	});
	return details;
};

// Achsenbeschriftung: Jahre, Monate oder einzelne Tage, je nach Länge
function axisTicks(range) {
	const all = range.map((b, i) => [i, b]);
	const narrow = innerWidth < 600;
	const spread = (ticks, max) => ticks.filter((_, i) => i % Math.ceil(ticks.length / max) === 0);
	const format = (ticks, options) => ticks.map(([i, b]) => [i, bucketName(b, options)]);
	const days = range[0]?.length > 7;
	if (days && range.length > 62) return format(spread(all.filter(([, b]) => b.endsWith("-01")), narrow ? 5 : 12), { month: "short" });
	if (days) return format(spread(all, narrow ? 4 : 7), { day: "numeric", month: "short" });
	if (range.length <= 24 || range[0].length === 4) return format(spread(all, narrow ? 4 : 8), { month: "short", year: "2-digit" });
	return format(spread(all.filter(([, b]) => b.endsWith("-01")), 6), { year: "numeric" });
}

function chart(series, range, max = Math.max(1, ...range.map((b) => series[b] ?? 0))) {
	const top = niceMax(max);
	// Der höchste Balken ist hervorgehoben, außer alle sind gleich hoch wie bei lauter einzelnen Streams
	const highest = Math.max(...range.map((b) => series[b] ?? 0));
	const best = highest > 1 ? range.findLastIndex((b) => series[b] === highest) : -1;
	const bars = range.map((b, i) => {
		const n = series[b] ?? 0;
		const bar = h("i", { className: n ? "on" : "" });
		bar.style.height = `${(n / top) * 100}%`;
		if (i !== best) return h("div", {}, bar);
		// am Rand wüchse die Zahl über das Diagramm hinaus
		const at = i / range.length;
		return h("div", { className: "best" }, bar, css(h("b", { className: at < 0.05 ? "left" : at > 0.95 ? "right" : "", textContent: num(n) }), { bottom: `${(n / top) * 100}%` }));
	});
	const plot = h("div", { className: range.length > 100 ? "plot dense" : "plot" }, bars);
	dots(plot, { kind: "fill", n: sum(range.map((b) => series[b] ?? 0)), cells: range.map((b, i) => [bars[i].firstChild, series[b] ?? 0, i === best]) });

	let active;
	const mark = (i) => {
		active?.classList.remove("hover");
		active = bars[i];
		active?.classList.add("hover");
	};
	return frame(plot, range, top, mark, (b) => `${bucketName(b)}: ${streams(series[b] ?? 0)}`,
		() => range.filter((b) => series[b]).reverse().map((b) => [bucketName(b), num(series[b])]));
}

// Knöpfe, von denen immer einer gedrückt ist. options = [[Text, ausführlicher Text, Argumente für draw]]
function switcher(name, options, draw) {
	const buttons = options.map(([textContent, title, ...values]) => h("button", { textContent, title, onclick: (e) => press(e.target, values) }));
	const press = (active, values) => {
		buttons.forEach((b) => b.setAttribute("aria-pressed", b === active));
		draw(...values);
	};
	press(buttons[0], options[0].slice(2));
	return h("span", { className: "switch", role: "group", ariaLabel: name }, buttons);
}

const legend = (people) => h("div", { className: "values" }, people.map((p) => h("span", {}, dot(p.color), p.name)));

// Verläufe mehrerer Personen übereinander, eine Linie pro Person. Als Anteil an den eigenen Streams
// bleibt auch die Linie sichtbar, die neben einer viel aktiveren Person ganz unten läge.
function trends(id, title, people, range, hint) {
	const body = h("div");
	const draw = (relative) => {
		const value = (p, b) => (relative ? ((p.series[b] ?? 0) / Math.max(1, p.total)) * 100 : p.series[b] ?? 0);
		const text = (p, b) => (relative ? percent(value(p, b) / 100) : num(value(p, b)));
		const top = niceMax(Math.max(1, ...people.flatMap((p) => range.map((b) => value(p, b)))));
		const cross = svg("line", { y2: 100, class: "cross" });
		const lines = people.map((p) => {
			const points = range.map((b, i) => `${i + 0.5},${100 - (value(p, b) / top) * 100}`);
			// letzter Punkt doppelt: so ist auch ein einzelner Tag als Punkt zu sehen
			const line = svg("path", { d: `M${[...points, points.at(-1)].join("L")}` });
			line.style.stroke = p.color;
			return line;
		});
		const plot = h("div", { className: "plot" }, svg("svg", { viewBox: `0 0 ${range.length} 100`, preserveAspectRatio: "none", "aria-hidden": "true" }, cross, ...lines));
		dots(plot, { kind: "area", n: sum(people.map((p) => sum(range.map((b) => p.series[b] ?? 0)))), areas: people.map((p) => ({ weights: range.map((b) => p.series[b] ?? 0), heights: range.map((b) => value(p, b) / top), tone: p.color })) });
		let lit = -1;
		const mark = (i) => {
			cross.setAttribute("transform", `translate(${i + 0.5})`);
			cross.classList.toggle("on", i >= 0);
			if (i >= 0 && i !== lit) plot.append(css(h("u", { className: "trail", onanimationend: (e) => e.target.remove() }), { left: `${((i + 0.5) / range.length) * 100}%` }));
			lit = i;
		};
		body.replaceChildren(frame(plot, range, top, mark,
			(b) => [bucketName(b), ...people.map((p) => h("div", {}, dot(p.color), `${p.name}: ${text(p, b)}`))],
			() => [["", ...people.map((p) => p.name)], ...range.filter((b) => people.some((p) => p.series[b])).reverse()
				.map((b) => [bucketName(b), ...people.map((p) => text(p, b))])], relative ? "%" : ""));
	};
	const box = section(id, title, legend(people), body, hint);
	box.firstChild.append(switcher("Lines show", [["Streams", "Number of streams", false], ["Share of own streams", "Share of each person’s own streams in this time range", true]], draw));
	return box;
}

// Rahmen eines Diagramms: Raster, Achse, Hinweis beim Zeigen und Tabelle.
// mark(i) hebt die Stelle i hervor (-1 = keine), text(b) = Hinweis, rows() = Tabellenzeilen, unit = Einheit an der Achse
function frame(plot, range, top, mark, text, rows, unit = "") {
	const hide = () => {
		mark(-1);
		tipOff();
	};
	const point = (e) => {
		const box = plot.getBoundingClientRect();
		const i = Math.min(range.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * range.length)));
		mark(i);
		showTip(text(range[i]), e.clientX, box.top);
	};
	plot.addEventListener("pointermove", point);
	plot.addEventListener("pointerdown", point);
	onLeave(plot, hide);

	const axis = h("div", { className: "axis" }, axisTicks(range).map(([i, text]) => {
		const label = h("span", { textContent: text });
		if (range.length <= 31) css(label, { left: `${((i + 0.5) / range.length) * 100}%`, translate: "-50%" }); // mittig unter dem Balken
		else label.style.left = `min(${(i / range.length) * 100}%, 100% - ${text.length}ch)`; // nicht über den Rand hinaus
		return label;
	}));
	const grid = h("div", { className: "grid" }, h("span", { textContent: num(top) + unit }), h("span", { textContent: top > 1 ? num(top / 2) + unit : "" }));
	return h("div", { className: "chart" }, h("div", { className: "area" }, grid, plot), axis,
		table(rows));
}

// Streams pro Tag in den letzten n Tagen, frühestens ab dem ersten Stream der Person; ohne Streams kein Diagramm.
// others = gemeinsamer Maßstab mehrerer Personen
function dayChart(n, series, since, others = [series]) {
	const days = buckets(daysAgo(n - 1), Date.now() / 1000, day);
	return days.some((b) => series[b]) && chart(series, days.filter((b) => b >= day(since)), Math.max(1, ...others.flatMap((s) => days.map((b) => s[b] ?? 0))));
}
// Für Song-, Album- und Artist-Seiten: letzte 30 Tage, darunter ein Jahr zum Blättern (nur Jahre mit Streams) oder alles
// in Monaten. series = ganze Historie in Tagen, others = dasselbe von allen Personen, für einen gemeinsamen Maßstab
function streamCharts(name, series, since, others, v) {
	const recent = dayChart(30, series, since, others);
	const parts = [recent && [h("h3", { textContent: "Last 30 days" }), recent]];
	if (since < daysAgo(29)) {
		const latest = "Last 12 months";
		const lately = buckets(daysAgo(364), Date.now() / 1000, day);
		const years = [...new Set(Object.keys(series).map((b) => b.slice(0, 4)))].sort();
		const pages = [...years.filter((y) => Number(y) < new Date().getFullYear()), ...(lately.some((b) => series[b]) ? [latest] : [])]; // das laufende Jahr steckt in den 12 Monaten
		const wanted = pages.indexOf(String(new Date(Math.min(Date.now(), v.to * 1000 - 1)).getFullYear()));
		const scaled = (own, range, all) => chart(own, range, Math.max(1, ...all.flatMap((s) => range.map((b) => s[b] ?? 0))));
		const [pick, byYear] = pager(pages, wanted < 0 ? pages.length - 1 : wanted, (page, turn) => {
			const days = page === latest ? lately : yearDays(page);
			return [swipe(scaled(series, days.filter((b) => b >= day(since)), others), turn)];
		});

		const span = reaching(wholeSpan(name), series);
		const range = span.slice(valuesOf(series, span).findIndex(Boolean));
		const monthly = (s) => Object.fromEntries(valuesOf(s, range).map((n, i) => [range[i], n]));
		const all = () => h("div", {}, scaled(monthly(series), range, others.map(monthly)), Object.keys(series).some((b) => b.slice(0, 7) < range[0]) && startNote(range[0]));
		const box = h("div");
		const row = h("div", { className: "pages" }, pick);
		row.append(switcher("Shown", [["By year", "Streams per day, one year at a time", true], ["All time", "Streams per month", false]], (paged) => {
			pick.hidden = !paged;
			box.replaceChildren(paged ? byYear : all());
		}));
		parts.push([row, box]);
	}
	return section("", "Streams over time", parts);
}

const yearDays = (year) => buckets(new Date(year, 0, 1) / 1000, new Date(year, 11, 31, 12) / 1000, day);

// Blättern mit Pfeilen: [Zeile mit den Pfeilen, Inhalt]. draw(Seite, turn) liefert den Inhalt, los geht es bei pages[at]
function pager(pages, at, draw) {
	const box = h("div", { ariaLive: "off" }); // vorgelesen wird nur die Jahreszahl
	const shown = h("b", { ariaLive: "polite" });
	const turn = (by) => {
		if (!(at + by in pages)) return;
		at += by;
		fill();
	};
	const arrow = (by, text, name) => h("button", { textContent: text, ariaLabel: name, onclick: () => turn(by) });
	const [back, on] = [arrow(-1, "←", "Previous year"), arrow(1, "→", "Next year")];
	const fill = () => {
		const open = box.querySelector("details")?.open;
		const held = document.activeElement;
		shown.textContent = pages[at];
		back.disabled = at === 0;
		on.disabled = at === pages.length - 1;
		if (held?.disabled) (held === back ? on : back).focus(); // sonst verliert die Tastatur am Rand ihren Platz
		tipOff();
		box.replaceChildren(...draw(pages[at], turn));
		box.querySelector("details").open = open;
	};
	fill();
	return [h("div", { className: "year", role: "group", ariaLabel: "Year" }, back, shown, on), box];
}

// Mit dem Finger zur Seite gewischt: nächstes oder voriges Jahr. Senkrechtes scrollt weiter die Seite, siehe touch-action
function swipe(el, turn) {
	let from;
	el.classList.add("swipe");
	el.addEventListener("pointerdown", (e) => { from = e.pointerType === "touch" && e.isPrimary ? [e.clientX, e.clientY] : undefined; });
	el.addEventListener("pointerup", (e) => {
		if (!from || !e.isPrimary) return;
		const [x, y] = [e.clientX - from[0], e.clientY - from[1]];
		if (Math.abs(x) > 45 && Math.abs(x) > 2 * Math.abs(y)) turn(x < 0 ? 1 : -1);
	});
	return el;
}

// Kalender: ein Jahr als zwölf Monatsblätter, ein Kästchen pro Tag (Montag links), je kräftiger, desto mehr Streams.
// Blättern vom ersten bis zum letzten Jahr mit Streams, los geht es mit dem Jahr, in dem der gewählte Zeitraum endet
function calendar(p, v) {
	const { series } = allTime(p.name);
	const heard = Object.keys(series).sort();
	if (!heard.length) return null;
	const [oldest, newest] = [heard[0], heard.at(-1)].map((b) => Number(b.slice(0, 4)));
	const wanted = new Date(Math.min(Date.now(), v.to * 1000 - 1)).getFullYear();
	const years = Array.from({ length: newest - oldest + 1 }, (_, i) => oldest + i);
	return section("calendar", "Calendar", pager(years, Math.min(newest, Math.max(oldest, wanted)) - oldest, (year, turn) => yearSheets(p.name, year, series, turn)));
}
function yearSheets(name, year, series, turn) {
	const days = yearDays(year);
	const today = day(Date.now() / 1000);
	const sorted = days.map((b) => series[b]).filter(Boolean).sort((a, b) => a - b);
	// Stufen nach Vierteln der gehörten Tage, sonst macht ein einzelner Rekordtag alle anderen blass
	const steps = [...new Set([1, ...[0.25, 0.5, 0.75].map((q) => sorted[Math.floor(sorted.length * q)] ?? 1)])];
	const square = (n) => h("i", { className: `level-${steps.filter((s) => n >= s).length}` });

	const dayOf = new Map();
	const months = [...new Set(days.map((b) => b.slice(0, 7)))].map((key) => [key, days.filter((b) => b.startsWith(key))]);
	const grid = h("div", { className: "calendar", role: "img", ariaLabel: `Streams per day of ${name} in ${year}` }, months.map(([key, dates]) =>
		h("div", { className: "month" }, h("p", {}, h("b", { textContent: bucketName(key, { month: "short" }) }), h("small", { textContent: num(sum(dates.map((b) => series[b] ?? 0))) })),
			dates.map((b, i) => {
				const cell = square(series[b] ?? 0);
				if (!i) css(cell, { "grid-column": ((new Date(`${b}T12:00`).getDay() + 6) % 7) + 1 });
				if (b > today) cell.classList.add("ahead");
				else dayOf.set(cell, b);
				return cell;
			}))));
	dots(grid, { kind: "fill", n: sum(sorted), cells: [...dayOf].map(([cell, b]) => [cell, series[b] ?? 0]) });
	const point = (e) => {
		const b = dayOf.get(e.target);
		if (!b) return tipOff();
		const box = e.target.getBoundingClientRect();
		showTip(`${bucketName(b, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}: ${streams(series[b] ?? 0)}`, box.left + box.width / 2, box.top);
	};
	grid.addEventListener("pointermove", point);
	grid.addEventListener("pointerdown", point);
	onLeave(grid, tipOff);
	swipe(grid, turn);
	const legend = h("p", { className: "legend" }, "Streams per day",
		[0, ...steps].map((n) => h("span", {}, square(n), n ? `${num(n)}+` : "0")));
	return [grid, legend, table(() => days.filter((b) => series[b]).reverse().map((b) => [bucketName(b), num(series[b])]))];
}

const svg = (tag, attributes = {}, ...children) => {
	const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
	for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
	el.append(...children);
	return el;
};
const hourName = (hour) => `${String(hour % 24).padStart(2, "0")}:00`;

const PARTS = ["Night", "Morning", "Afternoon", "Evening"]; // je 6 Stunden, ab 0 Uhr
const sum = (list) => list.reduce((a, b) => a + b, 0);

const label = (x, y, name, ...content) => svg("text", { x: x.toFixed(1), y: y.toFixed(1), class: name }, ...content);
const polar = (r, angle) => [r * Math.sin(angle), -r * Math.cos(angle)]; // 0 = oben, im Uhrzeigersinn
const point = (r, angle) => polar(r, angle).map((n) => n.toFixed(2)).join(" ");
const arc = (r, from, to) => `M${point(r, from)}A${r} ${r} 0 0 1 ${point(r, to)}`;
const circle = (r) => `M0 ${-r}A${r} ${r} 0 1 1 0 ${r}A${r} ${r} 0 1 1 0 ${-r}Z`;
// radii von ringCurve(), der erste Wert steht in der Mitte seiner Stunde
const ringPath = (radii) => `M${radii.map((r, k) => point(r, ((k + FINE / 2) / radii.length) * 2 * Math.PI)).join("L")}Z`;

// Text, der im Abstand r am Kreis entlangläuft, seine Mitte liegt bei angle. Unten umgedreht, damit er lesbar bleibt
let curves = 0;
const curved = (content, r, angle, name) => {
	const low = Math.cos(angle) < 0;
	const [id, line, half] = [`curve-${curves++}`, low ? r + 5 : r - 5, 0.7];
	const path = low ? `M${point(line, angle + half)}A${line} ${line} 0 0 0 ${point(line, angle - half)}` : arc(line, angle - half, angle + half);
	return svg("g", {}, svg("path", { id, d: path }), svg("text", { class: `curved ${name}` }, svg("textPath", { href: `#${id}`, startOffset: "50%" }, content)));
};

// Maße der Uhren: Innenkreis, längster Ausschlag, Stundenzahlen, Prozente, Tageszeiten (Außenlinie: RIM)
const [INNER, LENGTH, NUMBERS, SHARES, TITLES] = [56, 72, 150, 191, 214];

// Balken der stärksten Stunde bis zum Rand des Rings
const hand = (angle, r) => {
	const [[x1, y1], [x2, y2]] = [polar(INNER + 5, angle), polar(r, angle)];
	return svg("g", { class: "hand" }, ...["halo", ""].map((name) => svg("line", { x1, y1, x2, y2, class: name })), svg("circle", { cx: x2, cy: y2, r: 5 }));
};

const span = (hour) => `${hourName(hour)}–${hourName(hour + 1)}`;
// Je Stunde die Zahl am Rand und eine unsichtbare Fläche für den Hinweis
const hourMarks = (start, size, content) => Array.from({ length: size }, (_, i) => {
	const step = (2 * Math.PI) / size;
	const group = svg("g", {}, label(...polar(NUMBERS, (i + 0.5) * step), "hour", size === 24 ? i : i || 12),
		svg("path", { d: `${arc(NUMBERS + 14, i * step, (i + 1) * step)}L${point(INNER, (i + 1) * step)}L${point(INNER, i * step)}Z`, class: "hit" }));
	const show = (e) => showTip(content(start + i), e.clientX, e.clientY - 8);
	group.addEventListener("pointermove", show);
	group.addEventListener("pointerdown", show);
	onLeave(group, tipOff);
	return group;
});
const partShares = (p) => PARTS.map((_, i) => sum(p.hours.slice(i * 6, i * 6 + 6)) / Math.max(1, sum(p.hours)));

// Hör-Uhr: fester Kreis, außen herum wächst der Ring mit den Streams jeder Stunde. Die stärkste gezeigte Stunde ist
// hervorgehoben und steht in der Mitte. Der dünne Außenring füllt sich je Tageszeit nach ihrem Anteil am ganzen Tag.
// Farben kommen aus --bar und --accent der Umgebung.
// size = 24 (ganzer Tag, 0 Uhr oben) oder 12 (ab start = 0 oder 12). Alle Ansichten haben denselben Maßstab.
function clock(p, start = 0, size = 24) {
	const step = (2 * Math.PI) / size;
	const shown = p.hours.slice(start, start + size);
	const best = Math.max(...shown);
	const peak = shown.indexOf(best);
	const radii = shown.map((n) => INNER + (n / Math.max(1, ...p.hours)) * LENGTH);
	const curve = ringCurve(radii);
	const parts = partShares(p).map((share, i) => ({ name: PARTS[i], share })).slice(start / 6, (start + size) / 6);
	const most = Math.max(...parts.map((p) => p.share));

	const face = svg("svg", {
		viewBox: "-186 -186 372 372", role: "img",
		"aria-label": best ? `Streams by time of day, most between ${hourName(start + peak)} and ${hourName(start + peak + 1)}. ${parts.map((p) => `${p.name} ${percent(p.share)}`).join(", ")}` : "No streams",
	},
	svg("path", { d: ringPath(curve) + circle(INNER), class: "body" }),
	...[0.2, 0.4, 0.6, 0.8].map((f) => svg("path", { d: ringPath(curve.map((r) => INNER + (r - INNER) * f)), class: "line" })),
	svg("path", { d: ringPath(curve), class: "edge" }),
	svg("circle", { r: INNER, class: "core" }));
	parts.forEach(({ name, share }, i) => {
		const [from, to] = [i * 6 * step + 0.04, (i + 1) * 6 * step - 0.04];
		const strongest = share > 0 && share === most;
		face.append(svg("path", { d: arc(RIM, from, to), class: "rim" }));
		if (share) face.append(svg("path", { d: arc(RIM, from, from + (to - from) * (share / most)), class: strongest ? "rim on best" : "rim on" }));
		const middle = size === 24 ? (from + to) / 2 : ((i ? -1 : 1) * Math.PI) / 4; // genau seitlich wäre kein Platz
		face.append(curved(percent(share), SHARES, middle, strongest ? "best" : ""), curved(name, TITLES, middle, strongest ? "name best" : "name"));
	});
	const marks = hourMarks(start, size, (hour) => `${span(hour)}: ${streams(p.hours[hour])}`);
	if (best) {
		marks[peak].classList.add("best");
		if (radii[peak] > INNER + 8) face.append(hand((peak + 0.5) * step, radii[peak]));
		face.append(label(0, -5, "middle", hourName(start + peak)), label(0, 17, "", streams(best)));
	}
	face.append(...marks);
	dots(face, { kind: "ring", n: sum(shown), view: 186, inner: INNER, rings: [{ hours: shown, curve, best: peak, hand: (peak + 0.5) / size }] });
	return h("div", { className: "clock" }, face);
}

const fineShare = (part) => `${(part * 100).toFixed(1)}%`; // eine einzelne Stunde hat oft nur wenige Prozent

// Zwei Personen in einer Uhr, jede als Anteil an ihren eigenen Streams. Wo beide hören, liegen feine Linien abwechselnd
// in beiden Farben (gemischt würde es braun), was eine mehr hört, ist flächig. --who ist die Farbe der Person.
function together(people) {
	const step = Math.PI / 12;
	const colored = (el, i) => css(el, { "--who": people[i].color });
	const shares = people.map((p) => p.hours.map((n) => n / p.total));
	const radius = (share) => INNER + (share / Math.max(...shares.flat())) * LENGTH;
	const curves = shares.map((list) => ringCurve(list.map(radius)));
	const low = curves[0].map((r, k) => Math.min(r, curves[1][k]));
	// Innen sind die Linien fast Kreise, nach außen nehmen sie die echte Form an
	const average = (list) => list.map((_, k) => sum(Array.from({ length: 15 }, (_, j) => list.at((k + j - 7) % list.length))) / 15);
	const soft = average(average(low)).map((r, k) => Math.min(r, low[k]));
	const fine = Array.from({ length: 22 }, (_, i) => {
		const f = (i + 0.5) / 22;
		return colored(svg("path", { d: ringPath(soft.map((r, k) => INNER + (r + (low[k] - r) * f * f - INNER) * f)), class: "fine" }), (i + 1) % 2);
	});
	// Linie nur dort, wo wirklich etwas übersteht
	const partly = (curve, f) => {
		let d = "";
		let on = false;
		for (let k = 0; k <= curve.length; k++) {
			const n = k % curve.length;
			const more = curve[n] - low[n];
			if (more > 1.5) d += `${on ? "L" : "M"}${point(low[n] + more * f, ((n + FINE / 2) / FINE) * step)}`;
			on = more > 1.5;
		}
		return svg("path", { d, class: "line" });
	};
	const areas = curves.map((curve, i) => colored(svg("g", {}, svg("path", { d: ringPath(curve) + ringPath(low), class: "more" }), partly(curve, 0.33), partly(curve, 0.66)), i));
	const edges = curves.map((curve, i) => colored(svg("path", { d: ringPath(curve), class: "edge" }), i)); // über beiden Flächen, sonst wäre eine Linie stellenweise halb verdeckt

	// Außenlinie: je Tageszeit im Verhältnis der beiden geteilt, an der Trennstelle prallen beide Linien zusammen
	const parts = people.map(partShares);
	const living = new Set(); // was an den Stoßstellen tropft und glimmt
	const rim = PARTS.map((name, q) => {
		const [from, to] = [q * 6 * step + 0.04, (q + 1) * 6 * step - 0.04];
		const [a, b] = parts.map((list) => list[q]);
		const cut = from + (to - from) * (a + b ? a / (a + b) : 0.5);
		const ahead = percent(a) === percent(b) ? 0 : a - b; // was gleich aussieht, gilt als gleich
		// Die Zahlen stehen sich an der Trennstelle gegenüber, die Tageszeit genau darüber; nah am Ende des Viertels rückt alles herein
		const centre = Math.min(to - 0.32, Math.max(from + 0.32, cut));
		const rank = [ahead, -ahead].map((lead) => (lead > 0 ? "first" : lead < 0 ? "second" : ""));
		return svg("g", {}, clash({ from, to, cut, ahead, silent: !(a + b), colors: people.map((p) => p.color), order: q, living }),
			...[a, b].map((share, i) => colored(curved(percent(share), SHARES + (rank[i] === "first" ? 4 : 0), centre + (i ? 0.14 : -0.14), `person ${rank[i]}`), i)), curved(name, TITLES + 3, centre, "name"));
	});

	const peaks = shares.map((list) => list.indexOf(Math.max(...list)));
	const tie = peaks[0] === peaks[1]; // dann stehen die Balken nebeneinander und die Zahl bleibt neutral
	const hands = peaks.map((hour, i) => colored(hand((hour + 0.5) * step + (tie ? (i ? 0.055 : -0.055) : 0), radius(shares[i][hour])), i));
	const marks = hourMarks(0, 24, (hour) => [span(hour), ...people.map((p, i) => h("div", {}, dot(p.color), `${p.name}: ${fineShare(shares[i][hour])}, ${streams(p.hours[hour])}`))]);
	if (!tie) peaks.forEach((hour, i) => colored(marks[hour], i).classList.add("best"));
	const face = svg("svg", {
		viewBox: "-232 -232 464 464", role: "img",
		"aria-label": `Share of each person’s own streams by time of day. ${people.map((p, i) => `${p.name}: most between ${hourName(peaks[i])} and ${hourName(peaks[i] + 1)}, ${PARTS.map((name, q) => `${name} ${percent(parts[i][q])}`).join(", ")}`).join(". ")}`,
	}, ...fine, ...areas, ...edges, svg("circle", { r: INNER, class: "core" }), ...hands, ...rim,
	label(0, -27, "", "peak hours"), ...peaks.map((hour, i) => colored(label(0, i ? 23 : -4, "middle", hourName(hour)), i)), ...marks);
	playInView(face, living);
	dots(face, { kind: "ring", n: sum(people.map((p) => p.total)), view: 232, inner: INNER, rings: people.map((p, i) => ({ hours: p.hours, curve: curves[i], tone: p.color, hand: (peaks[i] + 0.5) / 24 })) });
	return h("div", { className: "clock both" }, face);
}

const hoursTable = (people, cell) => table(() => [...(people.length > 1 ? [["", ...people.map((p) => p.name)]] : []),
	...people[0].hours.map((_, i) => [span(i), ...people.map((p) => cell(p, i))])]);

// Zwei Personen, die beide etwas gehört haben, teilen sich Uhr und Wochentage
const asPair = (people) => people.length === 2 && people.every((p) => p.total);

function clocks(people) {
	if (asPair(people)) return section("clock", "Listening clock", h("p", { className: "note", textContent: "Shares of each person’s own streams, so it shows when you listen, not who listens more." }),
		legend(people), together(people), hoursTable(people, (p, i) => fineShare(p.hours[i] / p.total)));
	// Sonst eine Uhr je Person, gemeinsam umschaltbar; am Anfang der ganze Tag
	const body = h("div", { className: "clocks" });
	const draw = (start, size) => body.replaceChildren(...people.map((p) =>
		own(people, p, h("div", {}, people.length > 1 && h("h3", {}, who(p.name)), p.total ? clock(p, start, size) : h("p", { textContent: "No streams." })))));
	const box = section("clock", people.length > 1 ? "Listening clocks" : "Listening clock", body, hoursTable(people, (p, i) => num(p.hours[i])), people.length > 2 && whoWhen(people));
	box.firstChild.append(switcher("Hours shown", [["24 h", "Whole day", 0, 24], ["AM", "Midnight to noon", 0, 12], ["PM", "Noon to midnight", 12, 12]], draw));
	return box;
}

// Ein Balken mit Prozentzahl; best hebt ihn hervor
const shareBar = (people, p, share, max, best, after) => own(people, p, h("div", { className: best ? "share best" : "share" },
	h("span", {}, dots(css(h("i"), { width: `${(share / (max || 1)) * 100}%` }), { kind: "fill", n: share * p.total, tone: people.length > 1 ? p.color : undefined, best })), h("b", { textContent: percent(share) }), after));

// Je Tageszeit ein Balken pro Person, wer vorn liegt mit Namen
function whoWhen(people) {
	const shares = people.map(partShares);
	const max = Math.max(...shares.flat());
	return h("div", { className: "when" }, h("h3", { textContent: "Who listens when?" }), h("p", { className: "note", textContent: "Shares of each person’s own streams." }),
		h("div", { className: "parts" }, PARTS.map((name, q) => {
			const most = Math.max(...shares.map((list) => list[q]));
			const ahead = (i) => most > 0 && percent(shares[i][q]) === percent(most); // was gleich aussieht, liegt gemeinsam vorn
			return h("div", {}, h("h4", {}, name, h("span", {}, and(people.filter((_, i) => ahead(i)).map((p) => p.name)))),
				people.map((p, i) => h("div", { className: "person" }, h("span", { textContent: p.name, title: p.name }), shareBar(people, p, shares[i][q], max, ahead(i)))));
		})));
}

// Anteil der Streams je Wochentag, alle Personen im selben Maßstab
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function weekdays(people) {
	const share = (p, i) => p.weekdays[i] / Math.max(1, p.total);
	const max = Math.max(...people.flatMap((p) => WEEKDAYS.map((_, i) => share(p, i))));
	const best = (p, i) => p.weekdays[i] > 0 && p.weekdays[i] === Math.max(...p.weekdays);
	const days = (group) => h("ol", { className: "weekdays" }, WEEKDAYS.map((name, i) => h("li", { className: group.length < 2 && best(group[0], i) ? "best" : "" }, h("span", { textContent: name }),
		h("div", {}, group.map((p) => shareBar(people, p, share(p, i), max, best(p, i), h("small", { textContent: num(p.weekdays[i]), title: streams(p.weekdays[i]) })))))));
	// auf dem Profil steht das neben der Uhr und braucht keinen eigenen Knopf in der Navigation
	return section(people.length > 1 ? "weekdays" : "", "Weekdays", people.length < 2 || asPair(people) ? [people.length > 1 && legend(people), days(people)]
		: h("div", { className: "clocks" }, people.map((p) => h("div", {}, h("h3", {}, css(who(p.name), { "--who": p.color })), p.total ? days([p]) : h("p", { textContent: "No streams." })))));
}

// --- Bausteine ---------------------------------------------------------------

const color = (i) => `var(--series-${i + 1})`;

const dot = (fill) => {
	const el = h("b", { className: "dot" });
	el.style.background = fill;
	return el;
};

// Name mit der kleinen Uhr davor
const who = (name) => navLink(href([name]), { className: "who" }, dial(name), name);
// Bei mehreren Personen hat jede ihre eigene Farbe, sonst gelten die Farben der Seite
const own = (people, p, el) => {
	if (people.length < 2) return el;
	el.classList.add("own");
	return css(el, { "--who": p.color });
};

// Veränderung zum vorherigen Zeitraum, null ohne vergleichbare Zahl
const change = (now, before) => {
	if (!before) return null;
	const p = Math.round((now / before - 1) * 100);
	return h("span", { className: p > 0 ? "change up" : "change", textContent: p > 0 ? `+${num(p)}%` : p < 0 ? `−${num(-p)}%` : "±0%" });
};

// Angaben als [Wert, Beschriftung, Veränderung]
const numbers = (items) => h("dl", { className: "numbers" }, items.filter(Boolean).map(([value, label, changed]) =>
	h("div", {}, h("dd", {}, value, changed), h("dt", { textContent: label }))));

// Die große Zahl, daneben die übrigen Angaben; facts stehen in der dritten Spalte
const figures = ([total, ...changed], items, ...facts) => h("div", { className: facts.length ? "figures" : "figures bare" },
	h("p", { className: "total" }, dots(h("b", { textContent: num(total) }), { kind: "text", n: total }), total === 1 ? "stream" : "streams", changed),
	numbers(items), facts.length > 0 && h("div", { className: "facts" }, facts));
const played = (entry, all) => [time(entry), `streamed (${quality(entry.guessed, all)})`];

const PERIODS = [["", "All time"], ["4w", "Last 4 weeks"], ["6m", "Last 6 months"], ["jahr", "This year"]];

// "2026-03-01..2026-04-15" -> ["1 Mar", "15 Apr 2026"], bei einem einzelnen Tag nur er
const ends = (zeit) => {
	const [a, b] = zeit.split("..");
	return a === b ? [bucketName(a)] : [bucketName(a, { day: "numeric", month: "short", year: a.slice(0, 4) === b.slice(0, 4) ? undefined : "numeric" }), bucketName(b)];
};
const isCustom = (zeit) => zeit.includes("..");
const during = (zeit) => {
	if (!isCustom(zeit)) return { "": " of all time", "4w": " of the last 4 weeks", "6m": " of the last 6 months", jahr: " of this year" }[zeit] ?? ` of ${zeit}`;
	const [a, b] = ends(zeit);
	return b ? ` from ${a} to ${b}` : ` on ${a}`;
};
// before = Ergebnis von previousPeriod()
const versus = (zeit, before) => {
	const year = new Date().getFullYear();
	if (zeit === "4w") return "previous 4 weeks";
	if (zeit === "6m") return "previous 6 months";
	if (zeit === "jahr" || zeit === String(year)) return `same days in ${year - 1}`;
	if (!isCustom(zeit)) return String(zeit - 1);
	const days = Math.round((before[1] - before[0]) / 86400);
	return days === 1 ? "the day before" : `the ${days} days before`;
};

// Fenster für einen eigenen Zeitraum: ein Kalender für Anfang und Ende, Jahr und Monat je ein Klick.
// cursor = Tag, auf dem die Tastatur steht; sein Monat ist zu sehen. over = Tag unter der Maus, solange das Ende fehlt
function askPeriod(names, zeit, first, nav) {
	const today = day(Date.now() / 1000);
	const within = (b) => (b < first ? first : b > today ? today : b);
	let range = (isCustom(zeit) ? zeit.split("..") : [day(daysAgo(29)), today]).map(within);
	let cursor = range[1];
	let shown, over;
	let cells = new Map();

	const monthNo = (b) => Number(b.slice(0, 4)) * 12 + Number(b.slice(5, 7)) - 1; // fortlaufend gezählt
	const visit = (b, focus) => {
		cursor = within(b);
		if (shown !== cursor.slice(0, 7)) fill();
		if (focus) {
			if (range.length === 1) over = cursor;
			cells.get(cursor).focus();
		}
		paint();
	};
	const turn = (by) => visit(moveDay(cursor, 0, by));
	const choose = (b) => {
		range = pickDay(range, b);
		over = undefined;
		visit(b);
	};
	const fill = () => {
		shown = cursor.slice(0, 7);
		const days = buckets(new Date(`${shown}-01T12:00`) / 1000, new Date(`${moveDay(`${shown}-01`, -1, 1)}T12:00`) / 1000, day);
		const lead = (new Date(`${days[0]}T12:00`).getDay() + 6) % 7;
		cells = new Map(days.map((b) => [b, h("button", {
			type: "button", role: "gridcell", textContent: Number(b.slice(8)), disabled: b !== within(b), onclick: () => choose(b),
			ariaLabel: bucketName(b, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
		})]));
		const all = [...Array(lead).fill(null), ...cells.values()];
		const weeks = Array.from({ length: Math.ceil(all.length / 7) }, (_, i) => h("div", { role: "row" }, all.slice(i * 7, i * 7 + 7)));
		css(cells.get(days[0]), { "grid-column": lead + 1 });
		grid.replaceChildren(...weeks);
		title.textContent = grid.ariaLabel = bucketName(shown, { month: "long", year: "numeric" });
	};
	const paint = () => {
		const [a, b] = range.length === 2 ? range : pickDay(range, over ?? range[0]);
		for (const [key, cell] of cells) {
			cell.className = [key >= a && key <= b && "in", key === a && "from", key === b && "to", range.includes(key) && "picked"].filter(Boolean).join(" ");
			cell.ariaSelected = String(key >= a && key <= b);
			cell.tabIndex = key === cursor ? 0 : -1;
		}
		const at = monthNo(cursor);
		years.forEach((button) => (button.ariaCurrent = button.textContent === shown.slice(0, 4) ? "true" : null));
		months.forEach((button, i) => {
			const m = at - (at % 12) + i;
			button.ariaCurrent = m === at ? "true" : null;
			button.disabled = m < monthNo(first) || m > monthNo(today);
		});
		const held = document.activeElement;
		back.disabled = at === monthNo(first);
		on.disabled = at === monthNo(today);
		if (held?.disabled && box.contains(held)) cells.get(cursor).focus(); // sonst verliert die Tastatur am Rand ihren Platz
		[start, end].forEach((el, i) => {
			const text = range[i] ? bucketName(range[i]) : "Pick a day";
			if (el.textContent !== text) el.textContent = text; // sonst liest ein Vorleser es bei jeder Bewegung neu vor
		});
		end.parentNode.classList.toggle("open", !range[1]);
	};

	const button = (textContent, onclick, more) => h("button", { type: "button", textContent, onclick, ...more });
	const [firstYear, lastYear] = [first, today].map((b) => Number(b.slice(0, 4)));
	const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => button(String(firstYear + i), () => turn((firstYear + i - Number(cursor.slice(0, 4))) * 12)));
	const months = Array.from({ length: 12 }, (_, i) => button(bucketName(`2024-${String(i + 1).padStart(2, "0")}`, { month: "short" }), () => turn(i - (monthNo(cursor) % 12))));
	const [start, end] = [h("b"), h("b")];
	const [back, on] = [button("←", () => turn(-1), { ariaLabel: "Previous month" }), button("→", () => turn(1), { ariaLabel: "Next month" })];
	const title = h("b", { ariaLive: "polite" });
	const grid = h("div", {
		className: "days", role: "grid", ariaMultiSelectable: "true",
		onpointermove: (e) => { // nicht pointerover: das käme auch bei ruhender Maus, wenn die Tastatur den Monat wechselt
			const hit = [...cells].find(([, cell]) => cell === e.target);
			if (range.length === 2 || !hit || hit[0] === over) return;
			over = hit[0];
			paint();
		},
		onpointerleave: () => {
			over = undefined;
			paint();
		},
		onkeydown: (e) => {
			const weekday = (new Date(`${cursor}T12:00`).getDay() + 6) % 7;
			const by = { ArrowLeft: [-1], ArrowRight: [1], ArrowUp: [-7], ArrowDown: [7], Home: [-weekday], End: [6 - weekday], PageUp: [0, e.shiftKey ? -12 : -1], PageDown: [0, e.shiftKey ? 12 : 1] }[e.key];
			if (!by) return;
			e.preventDefault();
			visit(moveDay(cursor, ...by), true);
		},
	});
	const whole = button("Whole month", () => {
		range = [within(`${shown}-01`), within(moveDay(`${shown}-01`, -1, 1))];
		paint();
	}, { className: "plain" });
	const box = h("dialog", { className: "ask range", ariaLabel: "Custom time range", onclose: () => box.remove(), onclick: (e) => e.target === box && box.close() }, h("div", {},
		h("div", { className: "ends", ariaLive: "polite" }, h("p", {}, h("small", { textContent: "From" }), start), h("p", {}, h("small", { textContent: "To" }), end)),
		h("div", { className: "jump", role: "group", ariaLabel: "Year" }, years),
		h("div", { className: "jump months", role: "group", ariaLabel: "Month" }, months),
		h("div", { className: "year" }, back, title, on, whole),
		h("div", { className: "week-names", ariaHidden: "true" }, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => h("span", { textContent: name }))),
		swipe(grid, turn),
		h("div", { className: "answers" }, button("Show", () => {
			box.close();
			go(href(names, route().target, `${range[0]}..${range.at(-1)}`), true); // ohne Ende: nur dieser Tag
		}, { className: "loud" }), button("Cancel", () => box.close()))));
	nav.append(box);
	box.showModal();
	visit(cursor, true);
}

function periodPicker(names, zeit) {
	const thisYear = new Date().getFullYear();
	const since = day(Math.min(Date.now() / 1000, ...names.map(oldest).filter(Boolean)));
	const first = Number(since.slice(0, 4));
	const years = [];
	for (let y = thisYear - 1; y >= first; y--) years.push([String(y), String(y)]);
	if (/^\d{4}$/.test(zeit) && !years.some(([id]) => id === zeit)) years.push([zeit, zeit]);
	const choices = [...PERIODS, ...years, ...(isCustom(zeit) ? [[zeit, ends(zeit).join(" – ")]] : []), ["custom", "Custom …"]];
	const choose = (value) => (value === "custom" ? askPeriod(names, zeit, since, box.parentNode) : go(href(names, route().target, value), true));
	const box = phone.matches ? h("select", {
		ariaLabel: "Time range",
		onchange: () => {
			const { value } = box;
			if (value === "custom") box.value = zeit; // falls das Fenster ohne Auswahl zugeht
			choose(value);
		},
	}, choices.map(([value, text]) => h("option", { value, textContent: text }))) : periodMenu(choices, zeit, choose);
	if (phone.matches) box.value = zeit;
	return box;
}
// Am PC ein eigenes Menü: Das eines <select> lässt sich in Firefox nicht animieren und meldet nicht, worüber die Maus fährt.
// Der Knopf behält die Tastatur, die Liste zeigt nur, was markiert ist
function periodMenu(choices, zeit, choose) {
	const current = choices.findIndex(([value]) => value === zeit);
	let marked = current;
	const mark = (i) => {
		options[marked].classList.remove("marked");
		options[marked = i].classList.add("marked");
		button.setAttribute("aria-activedescendant", options[i].id);
	};
	const open = (yes) => {
		list.hidden = !yes;
		button.setAttribute("aria-expanded", yes);
		if (!yes) return button.removeAttribute("aria-activedescendant");
		const { top, bottom } = button.getBoundingClientRect();
		const [over, under] = [top - 16, innerHeight - bottom - 16];
		const above = under < list.scrollHeight && over > under; // ganz oben auf der Seite liegt die Leiste am unteren Bildrand
		list.classList.toggle("above", above);
		css(list, { "--room": `${above ? over : under}px` });
		mark(current);
	};
	const pick = (i) => {
		open(false);
		if (i !== current) choose(choices[i][0]);
	};
	const options = choices.map(([, text], i) => h("li", { id: `period-${i}`, role: "option", ariaSelected: String(i === current), textContent: text, onpointermove: () => mark(i), onclick: () => pick(i) }));
	const list = h("ul", { id: "periods", role: "listbox", ariaLabel: "Time range", hidden: true, onmousedown: (e) => e.preventDefault() }, options); // sonst verliert der Knopf den Fokus vor dem Klick
	const button = h("button", {
		role: "combobox", ariaLabel: "Time range", ariaHasPopup: "listbox", ariaExpanded: "false", textContent: choices[current][1],
		onclick: (e) => {
			button.focus({ preventScroll: true }); // Safari tut das nicht selbst
			if (list.hidden) open(true);
			else if (e.detail) open(false);
			else pick(marked); // Enter oder Leertaste
		},
		onblur: () => open(false),
		onkeydown: (e) => {
			const to = { ArrowDown: marked + 1, ArrowUp: marked - 1, Home: 0, End: choices.length - 1 }[e.key];
			if (e.key === "Escape" && !list.hidden) open(false);
			else if (to === undefined || (list.hidden && !e.key.startsWith("Arrow"))) return;
			else if (list.hidden) button.click();
			else {
				mark(Math.max(0, Math.min(choices.length - 1, to)));
				options[marked].scrollIntoView({ block: "nearest" });
			}
			e.preventDefault();
		},
	});
	button.setAttribute("aria-controls", list.id);
	return h("div", { className: "period" }, button, list);
}

// Mit id bekommt der Abschnitt einen Knopf in der Navigation, siehe bar()
const section = (id, title, ...children) => h("section", { id, tabIndex: -1 }, h("h2", {}, title), children);

// Klebende Leiste: links die Person(en) oder der Weg zurück, in der Mitte die Abschnitte der Seite, rechts der Zeitraum
let spy;
function bar(people, zeit, content, back) {
	if (phone.matches) return picker(periodPicker(people.map((p) => p.name), zeit));
	const names = people.map((p) => p.name);
	const sections = content.flat(Infinity).filter(Boolean).flatMap((el) => [el, ...(el.querySelectorAll?.("section[id]") ?? [])]).filter((el) => el.id);
	const buttons = new Map(sections.map((el) => [el, h("button", {
		textContent: el.id[0].toUpperCase() + el.id.slice(1).replaceAll("-", " "),
		onclick: () => {
			el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
			el.focus({ preventScroll: true });
		},
	})]));
	const row = h("div", { className: "sections" }, [...buttons.values()]);
	spy?.disconnect();
	spy = new IntersectionObserver((entries) => {
		for (const { isIntersecting, target } of entries) {
			const button = buttons.get(target);
			button.ariaCurrent = isIntersecting ? "true" : null;
			// nur die Leiste verschieben: scrollIntoView würde das Scrollen der Seite abbrechen
			if (isIntersecting) row.scrollTo({ left: button.offsetLeft - (row.clientWidth - button.offsetWidth) / 2 });
		}
	}, { rootMargin: "-25% 0px -74% 0px" });
	for (const el of buttons.keys()) spy.observe(el);
	const links = people.map((p) => css(navLink(href([p.name]), { className: "who", title: p.name }, dial(p.name), h("span", { textContent: p.name })), names.length > 1 ? { "--who": p.color } : {}));
	const nav = h("nav", { ariaLabel: "This page" },
		h("div", { className: names.length > 1 ? "people many" : "people" }, back && navLink(href(names), { className: "back", ariaLabel: names.length > 1 ? "Back to comparison" : "Back to profile" }, "←"), links),
		row, periodPicker(names, zeit));
	stuck.observe(nav);
	return nav;
}
// Auf dem Cover-Grund ist die Leiste durchsichtig, bis sie oben klebt und Text unter ihr durchläuft
const stuck = new IntersectionObserver((entries) => {
	for (const { target, intersectionRatio, boundingClientRect } of entries) target.classList.toggle("stuck", intersectionRatio < 1 && boundingClientRect.top <= 0);
}, { rootMargin: "-1px 0px 0px", threshold: [0, 1] });

// Liste mit "See more"
function list(items, row, step = 10) {
	const ol = h("ol", { className: "rows" });
	const left = h("small");
	const more = h("button", { className: "more" }, "See more", left);
	let shown = 0;
	const make = (n) => items.slice(shown, shown + n).map((item, i) => row(item, shown + i));
	let next = make(step);
	const extend = () => {
		ol.append(...next);
		shown += next.length;
		next = make(40); // schon jetzt, damit ihre Cover vorladen
		more.hidden = shown >= items.length;
		left.textContent = `${num(items.length - shown)} left`;
	};
	more.onclick = () => {
		const first = ol.children.length;
		extend();
		ol.children[first].querySelector("a")?.focus({ preventScroll: true }); // mit der Tastatur geht es bei den neuen Zeilen weiter
	};
	extend();
	return h("div", {}, ol, more);
}

const wrap = (url, className, ...children) => (url ? navLink(url, { className }, children) : h("div", { className }, children));
const titled = (title, sub) => h("span", { className: "name" }, h("strong", { textContent: title }), sub && h("small", { textContent: sub }));
const amount = (item) => h("span", { className: "n" }, num(item.count), item.ms !== undefined && h("small", { textContent: mins(item) }));

// Bewegung zum vorherigen Zeitraum, quiet = "new" ist hier nichts Besonderes
const moved = ({ isNew, diff }, quiet) => {
	const [text, spoken, name] = isNew ? ["new", "new in the list", quiet ? "" : "fresh"] : diff > 0 ? [`▲\u00a0${num(diff)}`, `up ${num(diff)}`, "up"]
		: diff < 0 ? [`▼\u00a0${num(-diff)}`, `down ${num(-diff)}`, ""] : ["=", "same place as before", ""];
	const el = h("small", { className: `move ${name}`, textContent: text, title: spoken, ariaLabel: spoken });
	el.setAttribute("role", "img");
	return el;
};

// Platz 1 groß, der Rest in gleichmäßigen Zeilen. Die Linie unter jeder Zeile zeigt den Anteil an Platz 1.
// describe(item) -> {title, sub, url, image, extra}; extra steht anstelle der Streams (Gemeinsames im Vergleich)
// move = Ergebnis von movement() oder null
function top(items, describe, move) {
	const quiet = move && items.slice(0, 10).filter((item) => move(item).isNew).length > Math.min(10, items.length) / 2;
	const place = (item, start) => item.count !== undefined && h("span", { className: "pos" }, num(rank(items, item.count)), move && moved(move(item), quiet), start);
	// Wo die Kurve beginnt. Nur ohne Auf- und Absteiger, für beides ist unter der Platznummer kein Platz
	const since = (image) => {
		if (move) return null;
		const { range, values } = curveOf(image);
		const first = range[values.findIndex(Boolean)];
		return first && h("small", { className: "since" }, "since", h("br"), shortName(first));
	};
	const d = describe(items[0]);
	const row = (item, i) => {
		const d = describe(item);
		return css(dots(h("li", {}, wrap(d.url, "row", place(item, item.count !== undefined && since(d.image)), cover(d.image, d.title, i < 9 ? "traced" : "small"), // Verlauf bis Platz 10
			titled(d.title, d.sub), d.extra ?? amount(item))), item.count && { kind: "row", n: item.count, share: item.count / items[0].count }),
			item.count ? { "--share": `${(item.count / items[0].count) * 100}%` } : {});
	};
	return h("div", { className: move ? "top moves" : "top dated" },
		h("div", { className: "peak" }, wrap(d.url, "first", dots(cover(d.image, d.title, "big"), { kind: "aura", n: items[0].count ?? sum(items[0].counts) }), h("span", { className: "one" }, place(items[0]), titled(d.title, d.sub)),
			d.extra ?? h("span", { className: "plays" }, h("b", { textContent: num(items[0].count) }), ` ${items[0].count === 1 ? "stream" : "streams"}`, items[0].ms !== undefined && ` · ${mins(items[0])}`))),
		items.length > 1 && list(items.slice(1), row, 9));
}
const ranking = (id, title, items, describe, move) => items.length > 0 && section(id, title, top(items, describe, move));
// Einfache Liste mit Überschrift und Anzahl
const plain = (describe) => (item) => {
	const d = describe(item);
	return dots(h("li", {}, navLink(d.url, { className: "row" }, cover(d.image, d.title), titled(d.title, d.sub), d.extra ?? h("span", { className: "n", textContent: num(item.count) }))), item.count && { kind: "row", n: item.count });
};
const block = (title, items, describe, step) => items.length > 0 && h("div", { className: `in-${title.toLowerCase()}` }, h("h3", { textContent: `${title} (${num(items.length)})` }), list(items, plain(describe), step));

const songText = (names) => (s) => ({ title: s.title, sub: s.artist, url: href(names, { title: s.title, artist: s.artist }), image: s });
const trackRanking = (names, songs, id = "", move = null) => ranking(id, "Top tracks", songs, songText(names), move);
const albumRanking = (p, names, albums, id = "", move = null) => ranking(id, "Top albums", albums, (a) => ({
	title: a.title, sub: a.artist, url: href(names, { album: a.title, artist: a.artist }), image: albumItem(p, a),
}), move);

// Ein Balken, der sich mit n Punkten füllt
const bead = (n, tone) => dots(h("i"), { kind: "fill", n, tone });

// Rangliste der Personen nach gehörter Zeit. entries[i] gehört zu people[i].
function leaderboard(people, entries) {
	const rows = people.map((p, i) => ({ p, ms: entries[i]?.ms ?? 0, count: entries[i]?.count ?? 0, guessed: entries[i]?.guessed ?? 0 }))
		.sort((a, b) => b.ms - a.ms || b.count - a.count);
	const max = Math.max(1, ...rows.map((r) => r.ms));
	return section("leaderboard", "Leaderboard", h("ol", { className: "board" }, rows.map((r) =>
		own(people, r.p, css(h("li", {}, who(r.p.name), h("b", { textContent: time(r) }), bead(r.count, r.p.color), h("small", { textContent: streams(r.count) })), { "--share": `${(r.ms / max) * 100}%` })))),
	rows.some((r) => r.guessed) && h("p", { className: "note", textContent: "~ includes estimates: 3:30 per stream where ListenBrainz has no track length." }));
}

const friendsHint = () => h("p", { className: "note", textContent: "Add a person at the top to compare." });

// Top-Genres der meistgehörten Artists; füllt sich nach und nach, weil iTunes wenige Anfragen erlaubt
function genres(p) {
	if (!external) return null;
	const artists = p.topArtists.slice(0, GENRE_ARTISTS);
	if (!artists.length) return null;
	const body = h("div", {}, h("p", { className: "muted", textContent: "Looking up genres …" }));
	const found = new Map();
	let open = artists.length;
	for (const artist of artists) {
		searchGenre(artistItem(p, artist)).then((genre) => {
			open--;
			if (genre) found.set(genre, (found.get(genre) ?? 0) + artist.count);
			const total = [...found.values()].reduce((a, b) => a + b, 0);
			const chips = [...found].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, n]) =>
				css(h("span", { className: "chip" }, name, h("small", { textContent: `${Math.round((n / total) * 100)}%` })), { "--share": n / total }));
			body.replaceChildren(
				h("div", { className: "genres" }, chips),
				h("small", { textContent: open ? `Looking up genres … ${artists.length - open} of ${artists.length} ${plural(artists.length, "artist")}` : total ? "" : "No genres found." }),
			);
		});
	}
	return section("genres", "Top genres", h("p", { className: "note", textContent: `Based on the top ${artists.length === 1 ? "artist" : `${artists.length} artists`}, rough categories from iTunes.` }), body);
}

// Leeres Flussbett mit dem Namen darin: das füllt der Schwarm beim Laden, bis die echten Verläufe da sind. Geladen wird von heute zurück in
// die Vergangenheit und gelesen von links nach rechts: Beim Laden steht heute links. perYear = {Jahr: Streams}, sobald es bekannt ist
function bed(name, perYear = {}) {
	const range = Object.keys(perYear).filter((y) => perYear[y]).sort().reverse();
	const every = Math.ceil(range.length / (innerWidth / 160));
	return {
		loads: name, layers: [{ title: name, values: range.length ? range.map((y) => perYear[y]) : [5, 7, 4, 6, 9, 7, 5, 8, 10, 7, 6, 9, 8, 6] }],
		years: range.map((y, i) => [i / Math.max(1, range.length - 1), Number(y) === new Date().getFullYear() ? "Today" : y]).filter(([x], i) => i % every === 0 && x < 0.93),
	};
}
// Jahreszahlen über dem Bett
const yearLine = (years) => h("div", { className: "years", ariaHidden: "true" }, years.map(([x, text]) => css(h("span", { textContent: text }), { left: `${x * 100}%` })));

// Der Sand am Ende der Seite: alle Streams des Zeitraums, je Person ein Haufen, auf der Seite eines Songs, Albums oder Artists nur seine.
// .per füllt motion.js
function pile(people, v, target) {
	const key = target && splitArtists(target.artist)[0];
	const entries = target && people.map((p) => (target.title ? findSong(p, target.title, target.artist) : target.album ? findAlbum(p, target.album, target.artist) : p.artists.get(key)));
	if (target) people = people.map((p, i) => ({ name: p.name, color: p.color, total: entries[i]?.count ?? 0, series: entries[i]?.series ?? {} }));
	const of = target ? ` of ${entries.map((e) => e?.title ?? e?.name).find(Boolean)}` : "";
	const footer = document.querySelector(phone.matches ? "#dune" : "footer"); // am Handy liegt der Sand über dem Fußblock
	const some = people.filter((p) => p.total);
	const several = people.length > 1;
	document.querySelector(".pile")?.remove();
	for (const el of document.querySelectorAll("footer, #dune")) {
		el.dots = null;
		el.classList.remove("dots");
	}
	if (!some.length) return;
	dots(footer, { kind: "dune", n: sum(some.map((p) => p.total)), parts: some.map((p) => ({ n: p.total, values: v.range.map((b) => p.series[b] ?? 0), tone: several ? p.color : undefined })) });
	footer.append(h("div", { className: "pile" }, some.map((p) => css(h("p", {}, several && h("span", {}, dot(p.color), p.name),
		v.zeit ? streams(p.total) + of + during(v.zeit).replace(" of this", " this").replace(" of ", " in ") : `All ${streams(p.total)}${of}`), { "--who": p.color })), h("small", { className: "per" })));
}

// Kopf jeder Seite: das Bild führt, Text steht nie darauf. aside = Zahl rechts
const hero = (picture, text, aside) => h("div", { className: "hero" }, picture,
	h("div", { className: "lead" }, h("div", {}, text), aside));
// Kopf eines Songs oder Albums: ohne Cover steht dort, wo man eins eintragen kann
const coverHero = (image, ...parts) => {
	const head = hero(...parts);
	offerCover(image, head);
	return head;
};
const headline = (title, ...before) => h("h1", { className: title.length > 30 ? "long" : "" }, before.length > 0 && h("small", {}, before), title);
const plays = (entry) => h("p", { className: "plays" }, dots(h("b", { textContent: num(entry.count) }), { kind: "text", n: entry.count }), entry.count === 1 ? "stream" : "streams", entry.ms !== undefined && h("small", { textContent: mins(entry) }));

// --- Profil ------------------------------------------------------------------

// Der meistgehörte Song des Zeitraums, ohne Streams der Name
function personHero(name, songs, zeit, text, linked, look = river(songs)) {
	const [song] = songs;
	if (!song) return hero(css(band(null, { colors: palette(name) }, true), { height: "72px" }), [h("h1", {}, h("span", { className: "who" }, dial(name), name)), h("p", { className: "by", textContent: text })]);
	// beim Laden bleibt der Fluss stehen, der sich füllt, das Cover kommt danach
	return hero([band(look.loads ? null : firstPhoto(songs.slice(0, 10)), { ...look, colors: colorsOf(song, song.title) }, true), look.years && yearLine(look.years)], [
		h("h1", { className: song.title.length > 30 ? "long" : "" },
			h("small", {}, linked ? who(name) : h("span", { className: "who" }, dial(name), name), `’s most played song${during(zeit)}`),
			linked ? navLink(href([name], { title: song.title, artist: song.artist }), {}, song.title) : song.title),
		h("p", { className: "by" }, linked ? artistLinks([name], song.artist) : song.artist,
			song.release && h("span", { className: "muted" }, " · ", linked ? navLink(href([name], { album: song.release, artist: song.artist }), {}, song.release) : song.release)),
	], plays(song));
}

// Zuletzt Gehörtes, unabhängig vom gewählten Zeitraum (deshalb Links ohne Zeitraum)
const recentStreams = (name, range = wholeSpan(name)) => section("recent", "Recently played",
	list(loaded.get(name.toLowerCase()).rows.slice(0, 250), ([ts, artist, title, , , release, cover_]) =>
		h("li", {}, navLink(href([name], { title, artist }, ""), { className: "row" },
			cover({ artist, release, title, cover: cover_, range, series: () => findSong(allTime(name), title, artist)?.series }, title), titled(title, artist),
			h("small", { className: "n", textContent: ago(ts), title: new Date(ts * 1000).toLocaleString("en-GB") })))));

// Gemerkt, damit beim Zurückgehen gleich alles so hoch ist wie vorher: sonst verrutscht die Stelle, an der man war.
const playing = new Map();
// "Läuft gerade", wird jede Minute erneuert, solange die Seite zu sehen ist
function nowPlaying(name) {
	const box = h("p", { className: "now", ariaLive: "off" });
	const fill = () => {
		const [, artist, title] = playing.get(name) ?? [];
		box.replaceChildren(...(title ? [h("small", { textContent: "Playing now" }), navLink(href([name], { title, artist }, ""), {}, title), h("small", { textContent: artist })] : []));
	};
	const refresh = async () => {
		if (!document.hidden) {
			playing.set(name, await playingNow(name).catch(() => undefined));
			fill();
		}
		setTimeout(() => box.isConnected && refresh(), 60_000);
	};
	fill();
	refresh();
	return box;
}

// Serien von Tagen mit Musik: ein Kästchen pro Tag
function streakSection(series) {
	// in jedem Kästchen die Streams seines Tages
	const filled = (box, { from, to }) => {
		const days = buckets(new Date(`${from}T12:00`) / 1000, new Date(`${to}T12:00`) / 1000, day);
		return dots(box, { kind: "fill", n: sum(days.map((b) => series[b] ?? 0)), cells: days.map((b, i) => [box.children[i], series[b] ?? 0]).filter(([el]) => el) });
	};
	const { longest, current } = streaks(series);
	if (longest.days < 2) return null;
	const running = current.days === longest.days;
	const one = (label, { days, from, to }, className) => h("div", {}, h("dt", { textContent: label }),
		h("dd", {}, num(days), h("span", { textContent: days === 1 ? " day" : " days" })), h("dd", { className: "muted", textContent: from === to ? bucketName(to) : `${bucketName(from)} – ${bucketName(to)}` }),
		filled(h("dd", { className: `cells ${className}`, ariaHidden: "true" }, Array.from({ length: days }, () => h("i"))), { from, to }));
	return section("streaks", "Streaks", h("p", { className: "note", textContent: "Days in a row with at least one stream, all time." }),
		h("dl", { className: "streaks" }, one(running ? "Longest streak, still going" : "Longest streak", longest, running ? "on" : ""),
			current.days > 0 && !running && one("Current streak", current, "on")));
}

// Monat oder Jahr als Bild, nur solche mit Streams
function openRecap(name) {
	const days = Object.keys(allTime(name).series).sort().reverse();
	const ids = [...new Set(days.flatMap((d) => [d.slice(0, 7), d.slice(0, 4)]))];
	recapDialog({
		name,
		periods: ids.map((id) => ({ id, title: bucketName(id, { month: "long", year: "numeric" }) })),
		dataFor: (id) => {
			const [y, m] = id.split("-").map(Number); // period() kennt keine einzelnen Monate
			const data = counts(name, ...(m ? [new Date(y, m - 1, 1) / 1000, new Date(y, m, 1) / 1000] : period(id)), day);
			const range = Object.keys(data.series).sort();
			const days = buckets(new Date(`${range[0]}T12:00`) / 1000, new Date(`${range.at(-1)}T12:00`) / 1000, m ? day : month);
			return { ...recapData(data, data.series), river: river(data.topSongs, days) };
		},
		imageFor: async ({ songs }) => {
			for (const song of songs) {
				let found;
				for await (found of photo(song, false, true)); // das letzte ist das schärfste
				if (found) return found;
			}
			return null;
		},
	});
}

// Monate der Verläufe: bei „All time“ erst, seit regelmäßig gehört wird; im Vergleich ab der Person, bei der das am frühesten war
function steady(people, v) {
	const active = people.filter((p) => p.total);
	if (v.zeit || v.bucket !== month || !active.length) return { range: v.range };
	const start = Math.min(...active.map((p) => steadyFrom(valuesOf(p.series, v.range))));
	return { range: v.range.slice(start), hint: start > 0 && startNote(v.range[start]) };
}
const startNote = (b) => h("p", { className: "note", textContent: `Starts in ${bucketName(b)}. There are only a few streams before that.` });

// Streams über die Zeit: bei Monaten lassen sich stattdessen die letzten 30 Tage zeigen
function timeline(p, v) {
	const perDay = v.bucket === day;
	const { range, hint } = steady([p], v);
	const year = p.since ? buckets(p.since, Date.now() / 1000, month).slice(-12) : [];
	const views = [
		p.total > 0 && [perDay ? "Per day" : "Per month", perDay ? "Streams per day" : "Streams per month", h("div", {}, chart(p.series, range), hint)],
		!perDay && year[0] !== range[0] && ["Last year", "Streams per month, last 12 months", chart(Object.fromEntries(valuesOf(lastYear(p.name).series, year).map((n, i) => [year[i], n])), year)],
		!perDay && p.since && ["Last 30 days", "Streams per day, last 30 days", dayChart(30, lastYear(p.name).series, p.since)],
	].filter((view) => view && view[2]);
	if (!views.length) return null;
	const body = h("div", {}, views[0][2]);
	const box = section("over-time", views.length > 1 ? "Streams over time" : views[0][1], body);
	if (views.length > 1) box.firstChild.append(switcher("Shown", views, (el) => body.replaceChildren(el)));
	return box;
}

function profile(p, v) {
	const hidden = excluded(p.name);
	const names = [p.name];
	const all = allTime(p.name);
	const quiet = all.last < daysAgo(29); // länger nichts gehört
	const before = previousPeriod(v.zeit, p.since);
	const then = before && counts(p.name, ...before, v.bucket);
	const old = then?.total ? then : null;
	const move = (kind) => old && movement(p, old, kind);
	const versusOld = (value) => old && change(value(p), value(old));
	const fresh = discoveries(all, p, v.from, p.since);
	const lost = all.last < daysAgo(90) ? [] : forgotten(all); // sonst wären es einfach alle Lieblingssongs
	const whole = wholeSpan(p.name);
	const artistText = (a) => ({ title: a.name, url: href(names, { artist: a.name }), image: artistItem(p, a) });
	const albumText = (a) => ({ title: a.title, sub: a.artist, url: href(names, { album: a.title, artist: a.artist }), image: albumItem(p, a) });
	const days = (Math.min(Date.now() / 1000, v.to) - Math.max(v.from, p.since)) / 86400;
	const numbers = p.total > 0 && h("section", { id: "numbers", tabIndex: -1, ariaLabel: "Numbers" }, figures(
			[p.total, old && h("span", { className: "versus" }, versusOld((d) => d.total), ` vs. ${versus(v.zeit, before)}`)], [
				[...played(p, p.total), versusOld((d) => d.ms)],
				[num(p.topSongs.length), plural(p.topSongs.length, "track"), versusOld((d) => d.topSongs.length)],
				[num(p.topArtists.length), plural(p.topArtists.length, "artist"), versusOld((d) => d.topArtists.length)],
				[num(p.topAlbums.length), plural(p.topAlbums.length, "album"), versusOld((d) => d.topAlbums.length)],
			], nowPlaying(p.name),
			h("p", { className: "muted" }, `Streaming since ${date(p.since)}.`, quiet && ` Last streamed on ${date(all.last)}.`),
			h("button", { textContent: "Create recap image", onclick: () => openRecap(p.name) })));
	const three = (items, describe) => best(items.slice(0, 3).map((item) => ({ ...describe(item), count: item.count })));
	const content = [
		phone.matches ? [p.total > 0 && deck([["", "", numbers], ["", "", invite()], ["tracks", "Tracks", three(p.topSongs, songText(names)), "All tracks"], ["artists", "Artists", three(p.topArtists, artistText), "All artists"],
			["albums", "Albums", p.topAlbums.length > 0 && three(p.topAlbums, albumText), "All albums"], ["genres", "Genres", external && h("div", { className: "genre-card" }), "All genres"], ["clock", "Clock", clock(p), "When you listen"]]), p.total === 0 && invite()] : numbers,
		genres(p),
		trackRanking(names, p.topSongs, "tracks", move("songs")),
		ranking("artists", "Top artists", p.topArtists, artistText, move("artists")),
		albumRanking(p, names, p.topAlbums, "albums", move("albums")),
		p.total > 0 && h("div", { className: "pair" }, clocks([p]), weekdays([p])),
		streakSection(all.series),
		calendar(p, v),
		timeline(p, v),
		p.since && recentStreams(p.name),
		fresh.songs.length + fresh.artists.length > 0 && section("discoveries", "New discoveries", h("p", { className: "note", textContent: "Streamed for the first time ever in this time range." }),
			h("div", { className: "pair" }, block("Tracks", fresh.songs, songText(names)), block("Artists", fresh.artists, artistText))),
		lost.length > 0 && section("forgotten", "Forgotten favorites", h("p", { className: "note", textContent: "At least 10 streams, but none in the last 90 days." }),
			// aus der ganzen Historie, deshalb Links ohne Zeitraum
			list(lost, plain((s) => ({ title: s.title, sub: s.artist, url: href(names, { title: s.title, artist: s.artist }, ""), image: { ...s, range: whole },
				extra: h("span", { className: "n" }, num(s.count), h("small", { textContent: `last ${date(s.last)}` })) })))),
		hidden.length > 0 && h("p", { className: "note" }, "Not counted (this browser only): ",
			hidden.map((x, i) => h("button", {
				className: "chip", textContent: `${x.label} ✕`, title: "Count again",
				onclick: () => setExcluded(p.name, hidden.filter((_, j) => j !== i)),
			}))),
	];
	return [
		personHero(p.name, p.topSongs, v.zeit, all.total ? `No streams in this time range. Last streamed on ${date(all.last)}.` : "No streams yet.", true),
		bar([p], v.zeit, content),
		content,
	];
}

// Während eine lange Historie lädt: die fertige Statistik von ListenBrainz, ohne Links und Minuten
// alive() = wird noch darauf gewartet? Eine verspätete Vorschau darf die Farben der nächsten Seite nicht ändern.
// grow(look) = zu mehreren bleibt oben das Bild aller stehen, dort bekommt nur das Bett dieser Person seine Jahre
async function preview(name, total, alive, grow) {
	const { artists, songs, years } = await overview(name);
	if (!alive()) return null;
	if (!artists?.artists?.length && !songs?.recordings?.length) return null;
	const p = {
		topSongs: (songs?.recordings ?? []).map((s) => ({
			title: s.track_name, artist: s.artist_name, artists: new Set(splitArtists(s.artist_name)), release: s.release_name ?? "",
			cover: s.caa_id && s.caa_release_mbid ? `${s.caa_release_mbid}/${s.caa_id}` : "", count: s.listen_count,
		})),
		topArtists: (artists?.artists ?? []).map((a) => ({ name: a.artist_name, key: splitArtists(a.artist_name)[0], count: a.listen_count })),
	};
	const perYear = Object.fromEntries((years?.listening_activity ?? []).map((y) => [y.time_range, y.listen_count]));
	const range = Object.keys(perYear).sort();
	while (range.length && !perYear[range[0]]) range.shift();
	if (grow) grow(bed(name, perYear));
	return [
		grow ? h("h2", { className: "whose" }, name) : personHero(name, p.topSongs, "", "Preview", false, bed(name, perYear)),
		h("section", {}, figures([total], [
			songs && [num(songs.total_recording_count), plural(songs.total_recording_count, "track")],
			artists && [num(artists.total_artist_count), plural(artists.total_artist_count, "artist")],
		], h("p", { textContent: "Exact numbers, minutes and all charts appear as soon as everything is loaded." }),
		h("p", { className: "muted", textContent: `Preview with ListenBrainz statistics from ${date((artists ?? songs).last_updated)}` }))),
		ranking("", "Top tracks", p.topSongs, (s) => ({ title: s.title, sub: s.artist, image: s })),
		ranking("", "Top artists", p.topArtists, (a) => ({ title: a.name, image: artistItem(p, a) })),
		range.length > 0 && section("", "Streams per year", chart(perYear, range)),
	];
}

// Hörverlauf über dem Cover im Kopf von Song-, Album- und Artist-Seite, mehrere Personen zusammengezählt
function headTrace(entries) {
	const heard = merged(entries.map((entry) => entry?.series));
	const range = reaching(coverRange, heard);
	const when = Object.assign((i) => bucketName(range[i], range[i].length > 7 ? { day: "numeric", month: "short" } : undefined), { size: innerWidth > 1200 ? 16 : 13 });
	return { values: valuesOf(heard, range), when };
}

// --- Song-Seite --------------------------------------------------------------

function songPage(people, song, names, v) {
	const hits = people.map((p) => findSong(p, song.title, song.artist));
	const whole = people.map((p) => findSong(allTime(p.name), song.title, song.artist)?.series ?? {});
	const known = hits.find(Boolean);
	const title = known?.title ?? song.title;
	const artist = known?.artist ?? song.artist;
	const image = { artist, release: known?.release ?? "", title, cover: known?.cover ?? "" };
	const look = river(hits.flatMap((hit, i) => (hit ? [{ title: people.length > 1 ? names[i] : title, series: hit.series }] : [])));

	return [
		coverHero(image, band(photo(image), { ...look, trace: headTrace(hits), colors: colorsOf(image, title) }, true), [headline(title),
			h("p", { className: "by" }, artistLinks(names, artist),
				image.release && h("span", { className: "muted" }, " · ", navLink(href(names, { album: image.release, artist }), {}, image.release)))]),
		bar(people, v.zeit, [], true),
		people.length > 1 && leaderboard(people, hits),
		people.map((p, i) => {
			const hit = hits[i];
			const hidden = excluded(p.name);
			return part(people, p, v, hit, () => [
				figures([hit.count], [
					played(hit, hit.count),
					[duration(hit.length), "track length"],
					[`#${num(hit.rank)}`, "among tracks"],
					[date(hit.first), "first streamed"],
					[date(hit.last), "last streamed"],
				]),
				streamCharts(p.name, whole[i], p.since, whole, v),
				h("button", {
					className: "plain",
					textContent: people.length > 1 ? `Don’t count for ${p.name}` : "Don’t count this track",
					title: "Applies to this person only, and only in this browser",
					onclick: () => setExcluded(p.name, [...hidden, { key: hit.key, artists: [...hit.artists], label: `${hit.title} – ${hit.artist}` }]),
				}),
			]);
		}),
		people.length < 2 && friendsHint(),
	];
}

// Der Teil einer Person auf Song-, Album- und Artist-Seiten; content() nur, wenn sie davon etwas gehört hat
const part = (people, p, v, entry, content) => own(people, p, h("section", {},
	people.length > 1 && h("h2", {}, who(p.name)),
	entry ? content() : h("p", { textContent: v.zeit ? "Not streamed in this time range." : "Not streamed yet." })));

// Songs aller Personen zusammengezählt, für den Kopf von Album- und Artist-Seite
function sharedSongs(people, wanted) {
	const found = new Map();
	for (const s of people.flatMap((p) => p.topSongs.filter(wanted))) {
		const known = found.get(s.key);
		found.set(s.key, known ? { ...known, count: known.count + s.count, series: merged([known.series, s.series]) } : s);
	}
	return [...found.values()].sort((a, b) => b.count - a.count);
}

// --- Album-Seite -------------------------------------------------------------

function albumPage(people, target, names, v) {
	const hits = people.map((p) => findAlbum(p, target.album, target.artist));
	const whole = people.map((p) => findAlbum(allTime(p.name), target.album, target.artist)?.series ?? {});
	const known = hits.find(Boolean);
	const title = known?.title ?? target.album;
	const artist = known?.artist ?? target.artist;

	const owner = people[hits.findIndex(Boolean)] ?? people[0];
	const image = albumItem(owner, known ?? { artist, title, cover: "" });

	return [
		coverHero(image, band(photo(image), { ...river(sharedSongs(people, (s) => s.release === image.release && [...s.artists].some((a) => splitArtists(artist).includes(a)))), trace: headTrace(hits), colors: colorsOf(image, title) }, true), [headline(title, "Album"), h("p", { className: "by" }, artistLinks(names, artist))]),
		bar(people, v.zeit, [], true),
		people.length > 1 && leaderboard(people, hits),
		people.map((p, i) => {
			const hit = hits[i];
			return part(people, p, v, hit, () => {
				const songs = count(albumRows(rowsIn(p.name, v.from, v.to), hit), excluded(p.name)).topSongs;
				return [
					figures([hit.count], [
						played(hit, hit.count),
						[num(songs.length), plural(songs.length, "track")],
						[`#${num(hit.rank)}`, "among albums"],
						[date(hit.first), "first streamed"],
						[date(hit.last), "last streamed"],
					]),
					trackRanking(names, songs),
					streamCharts(p.name, whole[i], p.since, whole, v),
				];
			});
		}),
		people.length < 2 && friendsHint(),
	];
}

// --- Artist-Seite ------------------------------------------------------------

function artistPage(people, target, names, v) {
	const key = splitArtists(target.artist)[0];
	const entries = people.map((p) => p.artists.get(key));
	const whole = people.map((p) => allTime(p.name).artists.get(key)?.series ?? {});
	const owner = entries.findIndex(Boolean);
	const name = entries[owner]?.name ?? target.artist;

	const image = owner < 0 ? { artist: name, release: "", title: "", cover: "", upright: true } : artistItem(people[owner], entries[owner]);

	return [
		hero(band(photo(image), { ...river(sharedSongs(people, (s) => s.artists.has(key))), trace: headTrace(entries), colors: colorsOf(image, name) }, true), [headline(name, "Artist")]),
		bar(people, v.zeit, [], true),
		people.length > 1 && leaderboard(people, entries),
		people.map((p, i) => {
			const entry = entries[i];
			return part(people, p, v, entry, () => [
				figures([entry.count], [
					played(entry, entry.count),
					[`#${num(rank(p.topArtists, entry.count))}`, "among artists"],
					[date(entry.first), "first streamed"],
					[date(entry.last), "last streamed"],
				]),
				trackRanking(names, p.topSongs.filter((s) => s.artists.has(key))),
				albumRanking(p, names, p.topAlbums.filter((a) => a.artists.has(key))),
				streamCharts(p.name, whole[i], p.since, whole, v),
			]);
		}),
		people.length < 2 && friendsHint(),
	];
}

// --- Vergleich ---------------------------------------------------------------

// Ein Bild je Person nebeneinander, bei vielen in zwei Reihen. Bei zweien geht ihre Farbe darunter als Hintergrund weiter.
function peopleBand(people, common) {
	const n = people.length;
	const root = getComputedStyle(document.documentElement);
	const me = leader = {};
	const halves = [];
	const half = (i) => (part) => {
		halves[i] = part;
		if (leader === me && halves[0] && halves[1]) repaint(...halves);
	};
	const row = css(h("div", { className: "band-row" }, people.map((p, i) =>
		band(firstPhoto((p.topSongs ?? []).slice(0, 10)), { ...(p.topSongs ? river(p.topSongs) : bed(p.name)), tone: p.color, colors: shades(root.getPropertyValue(p.color.slice(4, -1)).trim()) }, n === 2 && half(i), n === 2 && innerWidth > 620 ? 1 - i : 0.5))),
	{ "--columns": n > 4 ? Math.ceil(n / 2) : n, "--narrow": n > 3 ? 2 : 1 });
	return n === 2 && common ? dots(row, { kind: "meet", n: common, bands: [...row.children], tones: people.map((p) => p.color) }) : row;
}

// Wie viel zwei oder mehr Personen gemeinsam haben: jeder Balken sind alle Streams einer Person, und alle
// Balken überlappen sich genau in dem Anteil, der auf dasselbe fällt. common = das Gemeinsame, link(item) führt dorthin.
function match(people, share, what, common, link) {
	const length = 100 / (2 - share);
	const start = 100 - length;
	const shared = `${common.length === 1 ? what.slice(0, -1) : what} in common`;
	const bars = people.map((p, i) => css(h("i"), { "--who": p.color, "margin-left": `${(start * i) / (people.length - 1)}%` }));
	const few = share < 0.1 && common.length > 0; // "4%" sagt wenig, die Anzahl mehr
	return h("div", { className: "match" },
		h("p", {}, h("b", { textContent: few ? num(common.length) : percent(share) }), few ? ` ${shared}` : ` the same ${what}`),
		css(dots(h("div", { className: "bars", role: "img", ariaLabel: `${percent(share)} of the streams go to the same ${what}` },
			bars, share > 0 && h("span")), { kind: "match", n: sum(people.map((p) => p.total)), bars: people.map((p, i) => ({ el: bars[i], n: p.total, tone: p.color })), start: start / 100, both: (length - start) / 100 }),
		{ "--length": `${length}%`, "--start": `${start}%`, "--both": `${length - start}%` }),
		h("p", { className: "behind" }, few ? `${percent(share)} of the streams` : common.length ? `${num(common.length)} ${shared}` : `No ${what} in common yet`,
			common.length > 0 && [", most played together: ", and(common.slice(0, 3).map(link))]));
}

// Was die anderen im Zeitraum oft hören und p in der ganzen Historie noch nie. Was p ausgeblendet hat, zählt als gehört.
function tips(p, people, names) {
	const others = people.filter((o) => o !== p);
	const hidden = excluded(p.name);
	const picks = recommendations(allTime(p.name), others).filter(({ song }) => !hidden.some((x) => x.key === song.key && x.artists.some((a) => song.artists.has(a))));
	const row = plain(({ song, from }) => ({ ...songText(names)(song), extra: h("span", { className: "n" }, num(song.count),
		others.length > 1 && h("small", {}, dot(others[from].color), others[from].name)) }));
	return own(people, p, h("div", {}, h("h3", {}, "For ", who(p.name)),
		h("p", { className: "note", textContent: picks.length ? `${others.length > 1 ? "The others stream" : `${others[0].name} streams`} these a lot, ${p.name} never did.` : "Nothing new found." }),
		picks.length > 0 && list(picks, row, 5)));
}

function compare(people, names, v) {
	const artists = commonArtists(people);
	const songs = commonSongs(people);
	const albums = commonAlbums(people);
	const winner = (firsts) => firsts.indexOf(Math.min(...firsts));
	const firstCounts = people.map((_, i) => songs.filter((s) => winner(s.firsts) === i).length);

	const values = (list) => h("span", { className: "values" }, list.map((n, i) => h("span", {}, dot(people[i].color), `${people[i].name}: ${num(n)}`)));
	// Balken je Person, gemessen am größten Wert der ganzen Liste
	const shared = (items, describe) => {
		const max = items.reduce((max, { counts }) => Math.max(max, ...counts), 1);
		return (item) => ({
			...describe(item),
			extra: h("span", { className: people.length > 3 ? "counts many" : "counts" }, item.counts.map((n, i) =>
				css(h("span", {}, bead(n, people[i].color), h("b", { textContent: num(n) }), ` ${people[i].name}`), { "--who": people[i].color, "--part": `${(n / max) * 100}%` }))),
		});
	};
	// ein gemeinsamer Artist kommt ohne Schlüssel: der erste Name ist er selbst
	const artistText = (p) => (a) => ({ title: a.name, url: href(names, { artist: a.name }), image: artistItem(p, { name: a.name, key: a.key ?? splitArtists(a.name)[0], series: a.series ?? merged(people.map((o) => o.artists.get(splitArtists(a.name)[0])?.series)) }) });
	const songLine = (s) => {
		const first = winner(s.firsts);
		return { ...songText(names)(s), image: { ...s, series: () => merged(people.map((p) => findSong(p, s.title, s.artist)?.series)) }, sub: `${s.artist} · first: ${people[first].name}, ${date(s.firsts[first])}` };
	};
	const albumText = (a) => ({ title: a.title, sub: a.artist, url: href(names, { album: a.title, artist: a.artist }), image: { ...albumItem(people[0], a), series: () => merged(people.map((p) => findAlbum(p, a.title, a.artist)?.series)) } });

	const only = (p) => {
		const others = people.filter((o) => o !== p);
		const step = phone.matches ? 5 : undefined; // sonst sieht man nicht, dass darunter noch jemand kommt
		const lists = [block("Artists", onlyArtists(p, others), artistText(p), step), block("Tracks", onlySongs(p, others), songText(names), step)];
		return own(people, p, h("div", {}, h("h3", { className: "whose" }, "Only ", who(p.name)),
			lists.some(Boolean) ? h("div", { className: "pair" }, lists) : h("p", { textContent: "Nothing." })));
	};
	const row = (label, cell) => h("tr", {}, h("th", { scope: "row", textContent: label }), people.map((p) => h("td", {}, cell(p))));

	const { range, hint } = steady(people, v);
	const content = [
		leaderboard(people, people.map((p) => ({ ms: p.ms, count: p.total, guessed: p.guessed }))),
		section("match", "Match", h("div", { className: "pair" },
			match(people, overlap(artists, people.map((p) => p.topArtists)), "artists", artists, (a) => navLink(href(names, { artist: a.name }), {}, a.name)),
			match(people, overlap(songs, people.map((p) => p.topSongs)), "tracks", songs, (s) => navLink(href(names, { title: s.title, artist: s.artist }), {}, s.title))),
		h("p", { className: "note", textContent: "Each bar is everything one person played. Where the bars overlap, those streams go to the same artists or tracks. At 100% everyone plays the same things equally often." })),
		people.some((p) => p.total) && trends(v.bucket === day ? "days" : "months", v.bucket === day ? "Streams per day" : "Streams per month", people, range, hint),
		asPair(people) ? h("div", { className: "pair" }, clocks(people), weekdays(people)) : [clocks(people), weekdays(people)],
		section("in-common", "In common",
			!artists.length && !songs.length && !albums.length && h("p", { textContent: "Nothing yet." }),
			songs.length > 0 && [
				h("h3", { textContent: `Tracks (${num(songs.length)})` }),
				h("p", { className: "note" }, "Heard it first: ", values(firstCounts)),
				top(songs, shared(songs, songLine)),
			],
			h("div", { className: "pair" }, block("Artists", artists, shared(artists, artistText(people[0]))), block("Albums", albums, shared(albums, albumText)))),
		people.some((p) => p.total) && section("recommendations", "Recommendations", h("div", { className: "clocks" }, people.map((p) => tips(p, people, names)))),
		section("side-by-side", "Side by side", phone.matches ? duel(people, [["Time", (p) => p.ms, time], ["Streams", (p) => p.total], ["Tracks", (p) => p.topSongs.length], ["Artists", (p) => p.topArtists.length], ["Albums", (p) => p.topAlbums.length],
			["Top artist", null, (p) => (p.topArtists[0] ? navLink(href([p.name], { artist: p.topArtists[0].name }), {}, p.topArtists[0].name) : "–")], ["Streaming since", null, (p) => (p.since ? date(p.since) : "–")]]) : h("div", { className: "wide", tabIndex: 0, role: "region", ariaLabel: "Side by side" }, h("table", {},
			h("thead", {}, h("tr", {}, h("td"), people.map((p) => css(h("th", { scope: "col" }, who(p.name)), { "--who": p.color })))),
			h("tbody", {},
				row("Time", (p) => time(p)),
				row("Streams", (p) => num(p.total)),
				row("Tracks", (p) => num(p.topSongs.length)),
				row("Artists", (p) => num(p.topArtists.length)),
				row("Albums", (p) => num(p.topAlbums.length)),
				row("Top artist", (p) => (p.topArtists[0] ? navLink(href([p.name], { artist: p.topArtists[0].name }), {}, p.topArtists[0].name) : "–")),
				row("Streaming since", (p) => (p.since ? date(p.since) : "–")))))),
		section("not-shared", "Not shared", h("p", { className: "note", textContent: `Not streamed by anyone else here${v.zeit ? " in this time range" : ""}.` }), phone.matches && shortcuts(people), people.map(only)),
		phone.matches && people.length < MAX_PEOPLE && invite(true),
	];
	neutral(); // hier gehören die Farben den Personen
	return [
		hero(peopleBand(people, overlap(artists, people.map((p) => p.topArtists))), [
			h("h1", { className: names.join("").length > 24 ? "long" : "" }, and(people.map((p) => css(who(p.name), { "--who": p.color })))),
			h("p", { className: "tops" }, people.filter((p) => p.topSongs[0]).map(({ name, color, topSongs: [song] }) => css(h("span", {},
				h("small", { textContent: `${name}’s most played song` }), navLink(href([name], { title: song.title, artist: song.artist }), {}, song.title), h("small", { textContent: song.artist })), { "--who": color }))),
		]),
		bar(people, v.zeit, content),
		content,
	];
}

// --- Startseite --------------------------------------------------------------

// Erfundene Songs und Artists: [Titel, Artist, Album, Streams, Tage seit der stärksten Zeit]
const INVENTED = [
	["Neon auf Asphalt", "Mira Falk", "Nachtlinie", 412, 215], ["Paper Moons", "The Lowlights", "Slow Exit", 367, 60], ["Klares Wasser", "Oda Brandt", "Ufer", 311, 300],
	["Left on Read", "Juno Park", "Typing …", 254, 130], ["Rooftop Radio", "Mira Falk", "Nachtlinie", 231, 190], ["Gravity Kids", "Halfway Home", "Orbit", 176, 20],
];
function invented() {
	let seed = 42;
	const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // feste Folge: jeder Besuch zeigt dasselbe
	const rows = INVENTED.flatMap(([title, artist, release, n, peak]) => Array.from({ length: n }, () => {
		const time = new Date();
		time.setDate(time.getDate() - Math.min(364, 1 + Math.floor(Math.abs(peak + (random() + random() + random() - 1.5) * (random() < 0.8 ? 90 : 240)))));
		time.setHours(7 + Math.floor(17 * Math.max(random(), random()))); // abends mehr
		return [Math.floor(time / 1000), artist, title, "", 190_000, release];
	}));
	const p = { name: "nova", ...count(rows) };
	coverRange = shownRange = buckets(daysAgo(364), Date.now() / 1000, month);
	return { p, songs: p.topSongs.map((s) => ({ ...s, invented: true })) };
}
function example({ p, songs }) {
	const [song] = songs;
	return section("", "What you get", h("p", { className: "note", textContent: "An example with made-up data." }),
		h("div", { className: "example" },
			band(null, { ...river(songs), colors: colorsOf(song, song.title) }),
			h("div", { className: "lead" }, h("p", {}, h("small", { textContent: "nova’s most played song of this year" }), h("strong", { textContent: song.title }), song.artist), plays(song)),
			h("div", { className: "inside" }, top(songs, (s) => ({ title: s.title, sub: s.artist, image: s })), h("div", { className: "pair" }, clocks([p]), weekdays([p])))));
}

function start() {
	const colors = palette("Whose music");
	const input = nameField();
	const favorites = h("div", { className: "favorites" });
	fillFavorites(favorites);
	const data = invented();
	const look = { ...river(data.songs), colors };
	const flow = look.layers.find((l) => l.first); // hier schwimmt mit, was eingetippt wird
	flow.title = "Whose music?";
	const picture = band(null, look, true);
	input.addEventListener("input", () => {
		flow.title = input.value.trim() || "Whose music?";
		stir(picture);
		picture.draw();
	});
	return [
		h("div", { className: "hero" }, picture),
		h("div", { className: "start" }, h("h1", { textContent: "Whose music?" }), h("form", { onsubmit: addPerson }, input, h("button", { className: "loud", textContent: "Show" })), favorites,
			h("p", { className: "note" }, "No username yet? Sign up at ", h("a", { href: "https://listenbrainz.org", textContent: "listenbrainz.org" }), ", connect the player you listen with, then type your name here. Tap the star next to a name to keep it on this page.")),
		example(data),
	];
}

// --- Suche -------------------------------------------------------------------

// Über alles Geladene, unabhängig vom Zeitraum. Songs, Artists und Alben mehrerer Personen erscheinen nur einmal.
function lookup(query) {
	const names = route().names.filter((n) => loaded.has(n.toLowerCase()));
	const found = new Map();
	for (const { kind, entry } of names.flatMap((name) => search(allTime(name), query))) {
		const key = `${kind}|${entry.key}|${kind === "artist" ? "" : splitArtists(entry.artist)[0]}`;
		if (!(found.get(key)?.entry.count >= entry.count)) found.set(key, { kind, entry });
	}
	const of = (kind) => [...found.values()].filter((f) => f.kind === kind).map((f) => f.entry);
	return search({ topArtists: of("artist"), topSongs: of("song"), topAlbums: of("album") }, query).map(({ kind, entry }) => ({
		kind, title: entry.title ?? entry.name, sub: entry.artist,
		url: href(names, kind === "artist" ? { artist: entry.name } : kind === "song" ? { title: entry.title, artist: entry.artist } : { album: entry.title, artist: entry.artist }, ""),
	}));
}

const finder = document.querySelector("#search input");
const results = document.getElementById("results");
let hits = []; // {url, el}
let marked = -1;
function mark(i) {
	marked = i;
	hits.forEach(({ el }, j) => el.setAttribute("aria-selected", i === j));
	if (i < 0) finder.removeAttribute("aria-activedescendant");
	else {
		finder.setAttribute("aria-activedescendant", hits[i].el.id);
		hits[i].el.scrollIntoView({ block: "nearest" });
	}
}
function closeResults() {
	results.hidden = true;
	finder.setAttribute("aria-expanded", "false");
	mark(-1);
}
function pick(i) {
	const { url } = hits[i];
	finder.value = "";
	closeResults();
	finder.blur();
	go(url);
}
function openResults() {
	if (!finder.value.trim()) return closeResults();
	hits = lookup(finder.value).map((hit, i) => {
		const el = h("li", { id: `hit-${i}`, role: "option", onclick: () => pick(i) }, titled(hit.title, hit.sub), h("small", { textContent: hit.kind === "song" ? "track" : hit.kind }));
		return { url: hit.url, el };
	});
	results.replaceChildren(...(hits.length ? hits.map(({ el }) => el) : [h("li", { role: "option", ariaDisabled: "true", className: "muted", textContent: "Nothing found" })]));
	results.hidden = false;
	finder.setAttribute("aria-expanded", "true");
	mark(-1);
}
finder.addEventListener("input", openResults);
finder.addEventListener("focus", openResults);
finder.addEventListener("blur", closeResults);
results.addEventListener("pointerdown", (e) => e.preventDefault()); // sonst schließt das Feld die Liste vor dem Klick
finder.addEventListener("keydown", (e) => {
	if (e.isComposing) return;
	const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
	if (step) {
		e.preventDefault();
		if (results.hidden) openResults();
		else if (hits.length) mark(marked < 0 && step < 0 ? hits.length - 1 : (marked + step + hits.length) % hits.length);
	} else if (e.key === "Enter" && !results.hidden && hits.length) {
		e.preventDefault();
		pick(Math.max(0, marked));
	} else if (e.key === "Escape" && !results.hidden) {
		e.preventDefault(); // erst die Liste zu, beim zweiten Mal leert der Browser das Feld
		closeResults();
	}
});

// --- Ablauf ------------------------------------------------------------------

const main = document.getElementById("main");
let run = 0;

// Der Fokus geht verloren, wenn neu gebaut wird, was ihn hatte. Dann bekommt ihn, was jetzt an seiner Stelle steht.
const labelOf = (el) => el.ariaLabel ?? el.textContent;
function refocus(had, boxes, otherwise) {
	if (had.isConnected || document.activeElement !== document.body) return;
	const twin = [...document.querySelectorAll(boxes)].find((el) => labelOf(el) === labelOf(had)) ?? otherwise;
	twin?.focus({ preventScroll: true });
}

function chips(names, target) {
	const had = document.activeElement;
	document.getElementById("people").replaceChildren(...names.map((name, i) => css(h("span", { className: "chip" },
		star(name),
		who(name),
		navLink(href(names.filter((n) => n !== name), target), { className: "remove", ariaLabel: `Remove ${name}`, title: "Remove" }, "✕"),
	), names.length > 1 ? { "--who": color(i) } : {})));
	document.querySelectorAll(".favorites").forEach(fillFavorites);
	const open = document.getElementById("open");
	open.hidden = !names.length || names.length >= MAX_PEOPLE;
	refocus(had, "#people :is(a, button), .favorites :is(a, button)", open);
}

let address; // der zuletzt gezeigten Seite
async function show(full = false) {
	if (!full && flip(address, location.hash)) {
		address = location.hash;
		return;
	}
	const current = ++run;
	const had = main.contains(document.activeElement) && document.activeElement;
	const stay = address === location.hash;
	address = location.hash;
	const { names, target, zeit } = route();
	chips(names, target);
	document.querySelector(".brand").href = href(names); // zur Übersicht, die Personen bleiben ausgewählt
	tip.hidden = true;
	dropWaiting();
	if (full) retryMissing();
	ahead.clear();
	document.getElementById("reload").hidden = !names.length;
	document.getElementById("covers").textContent = external ? "Turn off covers and genres" : "Load covers and genres";
	document.getElementById("add").hidePopover?.();
	finder.parentNode.hidden = !names.some((n) => loaded.has(n.toLowerCase()));
	mobileFrame(names, target);
	const subject = target ? `${target.title ?? target.album ?? target.artist} · ` : "";
	document.title = names.length ? `${subject}${names.join(" & ")} – Listening stats` : "Listening stats";

	if (!names.length) {
		pile([]);
		main.replaceChildren(...start().flat(Infinity).filter(Boolean));
		return;
	}

	const progress = h("progress", { max: 1, value: 0, ariaLabel: "Loading" });
	const text = h("p", { ariaLive: "off" }, h("span", { textContent: names.join(" & ") }), h("b", { textContent: "Loading …" }), h("small", { textContent: "Waiting for the ListenBrainz server …" }));
	const spoken = h("p", { className: "spoken", role: "status" });
	// Die Zahl fließt hoch, statt je Stapel zu springen. Balken und Punkte folgen ihr
	const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
	let gauge, ending;
	const paint = () => {
		const { count, name, total } = gauge;
		gauge.number.textContent = num(count.value);
		progress.value = total ? count.value / total : 0;
		arriving(name, count.value, total);
	};
	const turn = (now) => {
		if (!text.isConnected || calm) return;
		gauge.count.step(Math.min(0.1, (now - gauge.at) / 1000), ending);
		gauge.at = now;
		if (gauge.count.value !== gauge.painted) paint();
		gauge.painted = gauge.count.value;
		requestAnimationFrame(turn);
	};
	const previews = h("div", { className: "page" });
	const shown = new Set();
	report = (name, n, total, waiting) => {
		if (!total) return; // noch keine Antwort: es bleibt beim Hinweis, dass wir auf ListenBrainz warten
		const first = !gauge;
		if (gauge?.name !== name) {
			gauge = { name, count: flow(), number: h("b", { textContent: "0" }), rest: h("em"), note: h("small"), at: performance.now(), painted: 0 };
			progress.value = 0;
			text.replaceChildren(h("span", { textContent: `Loading ${name}` }), gauge.number, gauge.rest, gauge.note);
		}
		Object.assign(gauge, { total: total ?? 0, waiting });
		gauge.count.update(n, gauge.total, Boolean(waiting), performance.now() / 1000);
		gauge.rest.textContent = `of ${streams(gauge.total)} loaded`;
		gauge.note.textContent = waiting ? "ListenBrainz is slow or busy. The dots drift until it goes on." : "From today back into the past";
		const step = `${name}: ${total ? Math.floor((n / total) * 4) * 25 : 0}% loaded`;
		if (spoken.textContent !== step) spoken.textContent = step;
		if (calm) [gauge.number.textContent, progress.value] = [num(n), total ? Math.min(1, n / total) : 0];
		else if (first) requestAnimationFrame(turn);
		arriving(name, gauge.count.value, gauge.total);
		// Bei wenig Rest würde die Vorschau nur kurz aufblitzen
		if (target || zeit || total - n < 5000 || !names.includes(name) || shown.has(name)) return;
		shown.add(name);
		preview(name, total, () => previews.isConnected, names.length > 1 && ((look) => {
			const el = empty.querySelectorAll(".band")[names.indexOf(name)];
			Object.assign(el.look, look);
			el.draw();
			const row = el.parentNode;
			el.after(css(yearLine(look.years), Object.fromEntries([["left", "offsetLeft", "clientWidth"], ["top", "offsetTop", "clientHeight"], ["width", "offsetWidth", "clientWidth"], ["height", "offsetHeight", "clientHeight"]]
				.map(([key, own, all]) => [key, `${(el[own] / row[all]) * 100}%`]))));
		}))
			.then((part) => {
				if (!part || !previews.isConnected) return;
				if (names.length < 2 && previews.firstChild === empty) previews.replaceChildren();
				previews.append(...part.filter(Boolean));
			})
			.catch((err) => console.warn("No preview:", err));
	};
	const key = (n) => n.toLowerCase();
	// Bis zur Vorschau steht dort der Name, der Platz für den Kopf ist damit schon da
	let empty;
	if (full || names.some((n) => !loaded.has(key(n)) || pending.includes(key(n)))) {
		if (names.length > 1) neutral();
		empty = h("div", { className: "hero" }, names.length > 1 ? peopleBand(names.map((name, i) => ({ name, color: color(i) }))) : band(null, { ...bed(names[0]), colors: palette(names[0]) }, true));
		previews.append(empty);
		pile([]);
		if (phone.matches) picker(null);
		main.replaceChildren(h("div", { className: "loading" }, text, progress, spoken), previews);
	}

	const errors = [];
	for (const name of names) {
		try {
			await fetchPerson(name, full);
		} catch (err) {
			errors.push([name, err.message]);
		}
		if (current !== run) return;
	}
	if (gauge && !calm && !document.hidden) { // die Zahl kommt noch an, dann erst die Seite
		ending = true;
		previews.classList.add("done"); // erst gehen die Jahreszahlen, dann schwenkt der Fluss in die Richtung der Seite
		await new Promise((r) => setTimeout(r, 480));
		if (current !== run) return;
	}

	const found = names.filter((n) => loaded.has(key(n)));
	const v = view(found, zeit);
	const people = found.map((n) => person(n, names.indexOf(n), v));
	shownRange = v.bucket === month ? spanOf(v.range, merged(people.map((p) => p.series))) : v.range;
	const since = steady(people, v);
	coverRange = since.hint ? since.range : shownRange;
	const offline = people.filter((p) => p.offline);
	let page;
	if (!people.length) page = start(); // niemand geladen: unter der Meldung gleich noch einmal fragen
	else if (target?.title) page = songPage(people, target, found, v);
	else if (target?.album) page = albumPage(people, target, found, v);
	else if (target) page = artistPage(people, target, found, v);
	else page = people.length > 1 ? compare(people, found, v) : profile(people[0], v);
	chips(names, target); // jetzt ist die Uhr jeder Person bekannt
	pile(people, v, target);
	finder.parentNode.hidden = !people.length;
	main.replaceChildren(...[
		errors.map(([name, message]) => h("p", { className: "error", textContent: `${name}: ${message}` })),
		offline.map((p) => h("p", { className: "error", textContent: `${p.name}: showing saved data. ${p.offline}` })),
		page,
	].flat(Infinity).filter(Boolean));
	main.querySelector(".total, #leaderboard")?.append(h("small", { className: "per" }));
	if (people.length) place();
	else mobileFrame([], null); // niemand geladen: wie die Startseite
	if (!had) return;
	// Auf derselben Seite geht es mit der Tastatur im selben Abschnitt weiter, auf einer neuen bei der Überschrift
	const near = had.closest("section[id]")?.id;
	const heading = main.querySelector("h1");
	if (heading) heading.tabIndex = -1;
	refocus(had, had.matches("nav :is(select, .period button)") ? "nav :is(select, .period button)" : stay ? "main button" : "nothing", (stay && near && document.getElementById(near)) || heading);
}

document.querySelector("#add form").append(Object.assign(nameField(), { autofocus: true }), h("button", { className: "loud", textContent: "Add" }));
document.querySelector("#add form").addEventListener("submit", addPerson);
document.getElementById("reload").addEventListener("click", () => show(true));
document.getElementById("covers").addEventListener("click", () => setExternal(!external));
const tabs = window.BroadcastChannel && new BroadcastChannel("listening-stats");
tabs?.addEventListener("message", () => location.replace(location.pathname));
document.getElementById("forget").addEventListener("click", async () => {
	if (!confirm("Delete everything this site saved in this browser? This includes your favorites and the tracks you chose not to count.")) return;
	// Andere Tabs zuerst auf die Startseite schicken, sonst speichert ein noch ladender alles wieder
	tabs?.postMessage("forget");
	await new Promise((resolve) => setTimeout(resolve, 300));
	await clearCache();
	try {
		// nur eigene Einträge: andere Seiten unter derselben Domain teilen sich den Speicher
		for (const key of Object.keys(localStorage)) if (/^(ohne:|liste:|uhr:|bilder$|palette$|favoriten$|hinweis$|ton$)/.test(key)) localStorage.removeItem(key);
	} catch {}
	location.replace(location.pathname); // lädt neu, damit auch nichts im Arbeitsspeicher bleibt
});

setup({ h, css, svg, dial, color, cover, streams, num, who, most: MAX_PEOPLE, href, navLink, go, stored, external: () => external });
phone.addEventListener("change", () => show());
show();
if (choice === null) askExternal();
