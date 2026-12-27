import { archiveUrl, dropWaiting, searchCover, searchGenre } from "./covers.js?v=11";
import { clearCache, load, overview, playingNow } from "./data.js?v=11";
import {
	albumRows, artistParts, commonAlbums, commonArtists, commonSongs, count, day, fillDurations, findAlbum, findSong, month, onlyArtists, onlySongs, overlap, period, rank,
	splitArtists,
} from "./stats.js?v=11";

const MAX_PEOPLE = 8; // so viele Farben gibt es
const TILES = 30;
const GENRE_ARTISTS = 30; // Genres kommen von den meistgehörten Artists

// --- Kleinkram ---------------------------------------------------------------

// Alles Fremde (Titel, Namen) landet nur als Text im DOM.
const h = (tag, props = {}, ...children) => {
	const el = Object.assign(document.createElement(tag), props);
	el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
	return el;
};
const num = (n) => n.toLocaleString("en-GB");
const streams = (n) => `${num(n)} ${n === 1 ? "stream" : "streams"}`;
const minutes = (ms) => Math.round(ms / 60000);
const percent = (part) => (part > 0 && part < 0.01 ? "<1%" : `${Math.round(part * 100)}%`);
// "~" und Beschriftung, wenn Songlängen fehlen und geschätzt sind (siehe fillDurations)
const mins = (entry) => `${entry.guessed ? "~" : ""}${num(minutes(entry.ms))} min`;
const quality = (guessed, all) => (guessed ? (guessed === all ? "estimated" : "partly estimated") : "approx.");
// geschützte Leerzeichen: ein Datum bricht nie um
const date = (ts) =>
	new Date(ts * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).replaceAll(" ", "\u00a0");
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

// --- Adresse -----------------------------------------------------------------

// Alles steht hinter dem #: diesen Teil schickt der Browser nicht an den Webserver, Namen und Songs
// landen also nicht in dessen Protokollen. Links mit ?u=… gehen weiter und werden umgeschrieben.
if (location.search) history.replaceState(null, "", `${location.pathname}#${location.search.slice(1)}`);

// Namen sind durch Kommas getrennt, deshalb wird die Adresse selbst zerlegt.
// target: {title, artist} = Song-Seite, {album, artist} = Album-Seite, {artist} = Artist-Seite, null = Profil/Vergleich
function route() {
	const address = location.hash.slice(1);
	const params = new URLSearchParams(address);
	const raw = address.split("&").find((p) => p.startsWith("u="))?.slice(2) ?? "";
	const names = [];
	for (const part of raw.split(",")) {
		let name = part;
		try {
			name = decodeURIComponent(part.replaceAll("+", " "));
		} catch {}
		name = name.trim();
		if (name && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
	}
	const title = params.get("song");
	const album = params.get("album");
	const artist = params.get("artist") ?? "";
	const zeit = params.get("zeit") ?? "";
	return {
		names: names.slice(0, MAX_PEOPLE),
		target: title ? { title, artist } : album ? { album, artist } : artist ? { artist } : null,
		zeit: /^(4w|6m|jahr|\d{4})$/.test(zeit) ? zeit : "",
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
	history.pushState(null, "", url);
	if (!keepScroll) scrollTo(0, 0);
	show();
}

addEventListener("popstate", () => show());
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

const excludedKey = (name) => `ohne:${name.toLowerCase()}`;
const excluded = (name) => {
	try {
		return JSON.parse(stored(excludedKey(name))) ?? [];
	} catch {
		return [];
	}
};
function setExcluded(name, list) {
	if (!remember(excludedKey(name), JSON.stringify(list))) alert("This browser does not allow saving here.");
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
			if (!remember("favoriten", JSON.stringify(on ? others : [...others, name]))) alert("This browser does not allow saving here.");
			const { names, target } = route();
			chips(names, target);
		},
	});
}

function addPerson(name) {
	const { names, target } = route();
	if (!name || names.some(same(name))) return;
	if (names.length >= MAX_PEOPLE) return alert(`${MAX_PEOPLE} people at most.`);
	go(href([...names, name], target));
}

// --- Daten -------------------------------------------------------------------

const loaded = new Map(); // name -> {rows, offline}
const counted = new Map(); // name|Ausschnitt -> Ergebnis von count()
let queue = Promise.resolve(); // nacheinander laden, wegen des Rate-Limits

let pending = 0; // so viele Ladevorgänge laufen oder warten
let report = () => {}; // Fortschritt für die gerade sichtbare Seite

function fetchPerson(name, full) {
	const key = name.toLowerCase();
	const run = async () => {
		if (!full && loaded.has(key)) return;
		const result = await load(name, (...progress) => report(name, ...progress), full);
		loaded.set(key, { ...result, rows: fillDurations(result.rows) });
		counted.clear();
	};
	pending++;
	const next = queue.then(run).finally(() => pending--);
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
	const start = from || Math.min(now, ...names.map(oldest).filter(Boolean));
	const end = Math.min(now, to - 1);
	const bucket = end - start <= 62 * 86400 ? day : month;
	return { zeit, from, to, bucket, range: buckets(start, end, bucket) };
}

function person(name, hue, v) {
	return { name, color: color(hue), since: oldest(name), offline: loaded.get(name.toLowerCase()).offline, ...counts(name, v.from, v.to, v.bucket) };
}

// Die letzten 365 Tage, Tag für Tag (unabhängig vom gewählten Zeitraum)
const lastYear = (name) => counts(name, daysAgo(364), Infinity, day);

// --- Cover -------------------------------------------------------------------

// Cover und Genres kommen von Apple und dem Internet Archive: erst nach Klick, die Wahl wird gemerkt
let external = stored("bilder") === "1";
function setExternal(on) {
	external = on;
	remember("bilder", on ? "1" : "");
	show();
}
const askExternal = () => h("div", { className: "ask" },
	h("p", { textContent: "Covers and genres come from Apple and the Internet Archive. They would see your IP address, and Apple the artists and tracks shown." }),
	h("button", { textContent: "Load covers and genres", onclick: () => setExternal(true) }));

const jobs = new WeakMap();
const visible = new IntersectionObserver((entries) => {
	for (const { isIntersecting, target } of entries) {
		if (!isIntersecting) continue;
		visible.unobserve(target);
		jobs.get(target)();
	}
}, { rootMargin: "200px" });

// Feld mit Platzhalter (Anfangsbuchstabe), das Bild wird erst geladen, wenn es zu sehen ist
function cover(item, label, extra = "") {
	const box = h("span", { className: `cover ${extra}`, textContent: [...label.trim()][0]?.toUpperCase() ?? "♪" });
	box.setAttribute("aria-hidden", "true");
	box.style.setProperty("--hue", [...label].reduce((sum, c) => (sum * 31 + c.codePointAt(0)) % 360, 0));
	const image = (url, onerror) => {
		const img = h("img", { alt: "", src: url, onerror: () => (img.remove(), onerror?.()) });
		box.append(img);
	};
	const search = async () => {
		const url = await searchCover(item);
		if (url && external) image(url);
	};
	if (external) {
		jobs.set(box, () => (item.cover ? image(archiveUrl(item.cover), search) : search()));
		visible.observe(box);
	}
	return box;
}

// Für Artists gibt es keine Fotos: das Cover ihres meistgehörten Songs steht für sie.
const artistItem = (p, artist) => {
	const song = p.topSongs.find((s) => s.artists.has(artist.key));
	return { artist: artist.name, release: song?.release ?? "", title: song?.title ?? "", cover: song?.cover ?? "" };
};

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

function chart(series, range, max, color) {
	const top = niceMax(max);
	const bars = range.map((b) => {
		const bar = h("i");
		bar.style.height = `${((series[b] ?? 0) / top) * 100}%`;
		if (series[b]) bar.className = "on";
		return h("div", {}, bar);
	});
	const plot = h("div", { className: range.length > 100 ? "plot dense" : "plot" }, bars);
	plot.style.setProperty("--bar", color);

	let active;
	const mark = (i) => {
		active?.classList.remove("hover");
		active = bars[i];
		active?.classList.add("hover");
	};
	return frame(plot, range, top, mark, (b) => `${bucketName(b)}: ${streams(series[b] ?? 0)}`,
		() => range.filter((b) => series[b]).reverse().map((b) => [bucketName(b), num(series[b])]));
}

// Verläufe mehrerer Personen übereinander, eine Linie pro Person
function lineChart(people, range) {
	const top = niceMax(Math.max(1, ...people.flatMap((p) => Object.values(p.series))));
	const cross = svg("line", { y2: 100, class: "cross" });
	const lines = people.map((p) => {
		const points = range.map((b, i) => `${i + 0.5},${100 - ((p.series[b] ?? 0) / top) * 100}`);
		// letzter Punkt doppelt: so ist auch ein einzelner Tag als Punkt zu sehen
		const line = svg("path", { d: `M${[...points, points.at(-1)].join("L")}` });
		line.style.stroke = p.color;
		return line;
	});
	const plot = h("div", { className: "plot" }, svg("svg", { viewBox: `0 0 ${range.length} 100`, preserveAspectRatio: "none", "aria-hidden": "true" }, cross, ...lines));
	const mark = (i) => {
		cross.setAttribute("transform", `translate(${i + 0.5})`);
		cross.classList.toggle("on", i >= 0);
	};
	const legend = h("div", { className: "values" }, people.map((p) => h("span", {}, dot(p.color), p.name)));
	return [legend, frame(plot, range, top, mark,
		(b) => [bucketName(b), ...people.map((p) => h("div", {}, dot(p.color), `${p.name}: ${num(p.series[b] ?? 0)}`))],
		() => [["", ...people.map((p) => p.name)], ...range.filter((b) => people.some((p) => p.series[b])).reverse()
			.map((b) => [bucketName(b), ...people.map((p) => num(p.series[b] ?? 0))])])];
}

// Rahmen eines Diagramms: Raster, Achse, Hinweis beim Zeigen und Tabelle.
// mark(i) hebt die Stelle i hervor (-1 = keine), text(b) = Hinweis, rows() = Tabellenzeilen
function frame(plot, range, top, mark, text, rows) {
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
	plot.addEventListener("pointerleave", hide);

	const axis = h("div", { className: "axis" }, axisTicks(range).map(([i, text]) => {
		const label = h("span", { textContent: text });
		if (i / range.length > 0.9) label.style.right = "0";
		else label.style.left = `${(i / range.length) * 100}%`;
		return label;
	}));
	const grid = h("div", { className: "grid" }, h("span", { textContent: num(top) }), h("span", { textContent: top > 1 ? num(top / 2) : "" }));
	return h("div", { className: "chart" }, h("div", { className: "area" }, grid, plot), axis,
		table(rows));
}

// Streams pro Tag: letzte 30 Tage und letzte 12 Monate. max = gemeinsamer Maßstab mehrerer Personen.
function dayCharts(series, color, others = [series]) {
	return [["last 30 days", 30], ["last 12 months", 365]].map(([label, n]) => {
		const range = buckets(daysAgo(n - 1), Date.now() / 1000, day);
		const max = Math.max(1, ...others.flatMap((s) => range.map((b) => s[b] ?? 0)));
		return [h("h3", { textContent: `Streams per day · ${label}` }), chart(series, range, max, color)];
	});
}

// Kalender: ein Kästchen pro Tag, eine Spalte pro Woche (Montag oben), je kräftiger, desto mehr Streams.
// Mit einem Jahr als Zeitraum dieses Jahr, sonst die letzten 12 Monate.
function calendar(p, v) {
	const year = /^(jahr|\d{4})$/.test(v.zeit);
	const { series } = year ? counts(p.name, v.from, v.to, day) : lastYear(p.name);
	const days = buckets(year ? v.from : daysAgo(364), Math.min(Date.now() / 1000, v.to - 1), day);
	const sorted = days.map((b) => series[b]).filter(Boolean).sort((a, b) => a - b);
	// Stufen nach Vierteln der gehörten Tage, sonst macht ein einzelner Rekordtag alle anderen blass
	const steps = [...new Set([1, ...[0.25, 0.5, 0.75].map((q) => sorted[Math.floor(sorted.length * q)] ?? 1)])];
	const square = (n) => h("i", { className: `level-${steps.filter((s) => n >= s).length}` });

	const lead = (new Date(`${days[0]}T12:00`).getDay() + 6) % 7;
	const column = (i) => Math.floor((lead + i) / 7) + 2; // Spalte 1 sind die Wochentage
	const last = column(days.length - 1);
	const place = (el, gridRow, gridColumn) => (Object.assign(el.style, { gridRow, gridColumn }), el);
	const dayOf = new Map();
	const grid = h("div", { className: "calendar", role: "img", ariaLabel: `Streams per day in ${p.name}'s calendar` },
		WEEKDAYS.map((name, i) => i % 2 === 0 && i < 6 && place(h("span", { className: "weekday", textContent: name }), i + 2, 1)),
		days.map((b, i) => {
			const cell = place(square(series[b] ?? 0), ((lead + i) % 7) + 2, column(i));
			dayOf.set(cell, b);
			// am rechten Rand wäre kein Platz für den Monatsnamen
			return [b.endsWith("-01") && column(i) < last && place(h("span", { textContent: bucketName(b, { month: "short" }) }), 1, column(i)), cell];
		}));
	grid.style.setProperty("--weeks", last - 1);
	grid.style.setProperty("--bar", p.color);
	const point = (e) => {
		const b = dayOf.get(e.target);
		if (!b) return tipOff();
		const box = e.target.getBoundingClientRect();
		showTip(`${bucketName(b, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}: ${streams(series[b] ?? 0)}`, box.left + box.width / 2, box.top);
	};
	grid.addEventListener("pointermove", point);
	grid.addEventListener("pointerdown", point);
	grid.addEventListener("pointerleave", tipOff);
	requestAnimationFrame(() => (grid.scrollLeft = grid.scrollWidth)); // Handy: die neuesten Wochen zuerst

	const legend = h("div", { className: "legend" }, "Streams per day:",
		[0, ...(sorted.length ? steps : [])].map((n) => h("span", {}, square(n), n ? `${num(n)}+` : "0")));
	legend.style.setProperty("--bar", p.color);
	return section(`Calendar · ${year ? new Date(v.from * 1000).getFullYear() : "last 12 months"}`, grid, legend,
		table(() => days.filter((b) => series[b]).reverse().map((b) => [bucketName(b), num(series[b])])));
}

const svg = (tag, attributes = {}, ...children) => {
	const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
	for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
	el.append(...children);
	return el;
};
const hourName = (hour) => `${String(hour % 24).padStart(2, "0")}:00`;

// Hör-Uhr: Zifferblatt mit einem Zeiger pro Stunde, je länger der Zeiger, desto mehr Streams in dieser Stunde.
// size = 24 (ganzer Tag, 0 Uhr oben) oder 12 (ab start = 0 oder 12). Alle Ansichten haben denselben Maßstab.
function clockFace(hours, start, size, color) {
	const full = size === 24;
	const hub = full ? 14 : 8; // mehr Zeiger brauchen in der Mitte mehr Platz
	const max = Math.max(1, ...hours);
	const peak = hours.indexOf(max);
	const face = svg("svg", { viewBox: "-104 -104 208 208", role: "img", "aria-label": `Streams by time of day, most at ${hourName(peak)}` });
	face.style.setProperty("--bar", color);
	face.append(svg("circle", { r: 101, class: "rim" }));
	const ticks = full ? 48 : 60;
	for (let i = 0; i < ticks; i++) {
		const hour = i % (ticks / size) === 0;
		face.append(svg("line", { y1: -96, y2: hour ? -89 : -93, class: hour ? "tick hour" : "tick", transform: `rotate(${(i * 360) / ticks})` }));
	}
	const hits = [];
	const half = Math.PI / size;
	for (let i = 0; i < size; i++) {
		const angle = i * 2 * half;
		const transform = `rotate(${(i * 360) / size})`;
		const label = svg("text", { x: (Math.sin(angle) * 79).toFixed(1), y: (-Math.cos(angle) * 79).toFixed(1) });
		label.textContent = full ? i : i || 12;
		face.append(label);

		const n = hours[start + i];
		// Die Länge zählt ab dem Rand der Nabe, sonst wären kurze Zeiger verdeckt
		const hand = svg("line", {
			y1: 1 - hub,
			y2: -hub - (n / max) * (66 - hub),
			class: start + i === peak ? "hand peak" : "hand",
			transform,
		});
		if (n) face.append(hand);

		const hit = svg("path", { d: `M0,0 L${-100 * Math.sin(half)},${-100 * Math.cos(half)} A100,100 0 0 1 ${100 * Math.sin(half)},${-100 * Math.cos(half)} Z`, class: "hit", transform });
		const point = (e) => {
			hand.classList.add("hover");
			showTip(`${hourName(start + i)}–${hourName(start + i + 1)}: ${streams(n)}`, e.clientX, e.clientY - 8);
		};
		hit.addEventListener("pointermove", point);
		hit.addEventListener("pointerdown", point);
		hit.addEventListener("pointerleave", () => {
			hand.classList.remove("hover");
			tipOff();
		});
		hits.push(hit);
	}
	face.append(svg("circle", { r: hub - 1, class: "hub" }), ...hits);
	return h("div", { className: "clock" }, face,
		h("p", {}, hours[peak] ? `Peak hour: ${hourName(peak)}–${hourName(peak + 1)}` : ""));
}

// Eine Uhr je Person, gemeinsam umschaltbar; am Anfang der ganze Tag
function clocks(people) {
	const body = h("div", { className: "clocks" });
	const buttons = [["24 h", "Whole day", 0, 24], ["AM", "Midnight to noon", 0, 12], ["PM", "Noon to midnight", 12, 12]].map(([text, title, start, size], i) =>
		h("button", { textContent: text, title, onclick: () => draw(i, start, size) }));
	const draw = (active, start, size) => {
		buttons.forEach((b, i) => b.setAttribute("aria-pressed", i === active));
		body.replaceChildren(...people.map((p) => h("div", {},
			people.length > 1 && h("h3", {}, dot(p.color), p.name),
			clockFace(p.hours, start, size, p.color))));
	};
	draw(0, 0, 24);
	return h("section", {},
		h("div", { className: "head" }, h("h2", { textContent: people.length > 1 ? "Listening clocks" : "Listening clock" }), h("div", { className: "switch" }, buttons)),
		h("small", { textContent: "Each hand points to an hour. The longer the hand, the more streams." }),
		body);
}

// Anteil der Streams je Wochentag, alle Personen im selben Maßstab
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
function weekdays(people) {
	const share = (p, n) => n / Math.max(1, p.total);
	const max = Math.max(...people.flatMap((p) => p.weekdays.map((n) => share(p, n)))) || 1;
	return section("Weekdays", h("div", { className: "clocks" }, people.map((p) => h("div", {},
		people.length > 1 && h("h3", {}, dot(p.color), p.name),
		h("ol", { className: "weekdays" }, p.weekdays.map((n, i) => {
			const bar = h("i", { className: "meter" });
			bar.style.width = `${(share(p, n) / max) * 100}%`;
			bar.style.background = p.color;
			return h("li", {}, WEEKDAYS[i], bar, h("span", { className: "n" }, percent(share(p, n)), h("small", { textContent: streams(n) })));
		}))))));
}

// --- Bausteine ---------------------------------------------------------------

const color = (i) => `var(--series-${i + 1})`;

const dot = (fill) => {
	const el = h("b", { className: "dot" });
	el.style.background = fill;
	return el;
};

const numbers = (items) => h("dl", { className: "numbers" }, items.map(([value, label]) =>
	h("div", {}, h("dd", { textContent: value }), h("dt", { textContent: label }))));

const totals = (p) => [
	[num(p.total), "streams"],
	[num(minutes(p.ms)), `minutes streamed (${quality(p.guessed, p.total)})`],
	[num(Math.round(p.ms / 3600000)), `hours streamed (${quality(p.guessed, p.total)})`],
	[num(p.topSongs.length), "different tracks"],
	[num(p.topArtists.length), "different artists"],
	[num(p.topAlbums.length), "different albums"],
];

const PERIODS = [["", "All time"], ["4w", "Last 4 weeks"], ["6m", "Last 6 months"], ["jahr", "This year"]];

function periodPicker(names, zeit) {
	const thisYear = new Date().getFullYear();
	const first = new Date(Math.min(Date.now(), ...names.map(oldest).filter(Boolean).map((ts) => ts * 1000))).getFullYear();
	const years = [];
	for (let y = thisYear - 1; y >= first; y--) years.push([String(y), String(y)]);
	if (/^\d{4}$/.test(zeit) && !years.some(([id]) => id === zeit)) years.push([zeit, zeit]);
	const select = h("select", {
		className: "period",
		ariaLabel: "Time range",
		onchange: () => go(href(names, route().target, select.value), true),
	}, [...PERIODS, ...years].map(([value, text]) => h("option", { value, textContent: text })));
	select.value = zeit;
	return select;
}

const section = (title, ...children) => h("section", {}, h("h2", { textContent: title }), children);

// Liste mit "Show more"
function list(items, row, step = 10) {
	const ol = h("ol", { className: "list" });
	const more = h("button", { className: "more", textContent: "Show more" });
	let shown = 0;
	const extend = () => {
		ol.append(...items.slice(shown, shown + step).map((item, i) => row(item, shown + i)));
		shown += step;
		step = 40;
		more.hidden = shown >= items.length;
	};
	more.onclick = extend;
	extend();
	return items.length ? h("div", {}, ol, more) : h("p", { className: "muted", textContent: "Nothing yet." });
}

// Abschnitt mit Kacheln zum Seitwärtsblättern oder wahlweise Liste (nach Streams sortiert).
// describe(item) -> {title, sub, url, image: {artist, release, title, cover}}
function ranking(title, id, items, describe, round) {
	const body = h("div");
	const toggle = h("button", {});
	const arrow = (text, direction, label) => h("button", {
		className: "arrow", textContent: text, ariaLabel: label,
		onclick: () => body.firstChild.scrollBy({ left: direction * body.firstChild.clientWidth * 0.9, behavior: "smooth" }),
	});
	const arrows = [arrow("‹", -1, "Back"), arrow("›", 1, "Forward")];
	const wrap = (url, className, ...children) =>
		url ? navLink(url, { className }, children) : h("div", { className }, children);

	const tile = (item) => {
		const d = describe(item);
		return h("li", {}, wrap(d.url, "tile",
			cover(d.image, d.title, round ? "round" : ""),
			h("strong", { textContent: `${rank(items, item.count)}. ${d.title}` }),
			d.sub && h("small", { textContent: d.sub }),
			h("small", { textContent: `${streams(item.count)}${item.ms === undefined ? "" : ` · ${mins(item)}`}` }),
		));
	};
	const row = (item) => {
		const d = describe(item);
		return h("li", {}, wrap(d.url, "row",
			h("span", { className: "pos", textContent: rank(items, item.count) }),
			cover(d.image, d.title, round ? "small round" : "small"),
			h("span", { className: "name" }, h("span", { textContent: d.title }), d.sub && h("small", { textContent: d.sub })),
			h("span", { className: "n" }, num(item.count), item.ms !== undefined && h("small", { textContent: mins(item) })),
		));
	};
	const draw = () => {
		const asList = stored(`liste:${id}`) === "1";
		toggle.textContent = asList ? "Show as tiles" : "Show as list";
		for (const a of arrows) a.hidden = asList;
		body.replaceChildren(asList ? list(items, row) : h("ol", { className: "tiles" }, items.slice(0, TILES).map(tile)));
	};
	toggle.onclick = () => {
		remember(`liste:${id}`, stored(`liste:${id}`) === "1" ? "" : "1");
		draw();
	};
	if (!items.length) return section(title, h("p", { className: "muted", textContent: "Nothing in this time range." }));
	draw();
	return h("section", {}, h("div", { className: "head" }, h("h2", { textContent: title }), toggle, arrows), body);
}

const trackRanking = (p, names, songs, id) => ranking("Top tracks", id, songs, (s) => ({
	title: s.title, sub: s.artist, url: href(names, { title: s.title, artist: s.artist }), image: s,
}));
const albumRanking = (names, albums, id) => ranking("Top albums", id, albums, (a) => ({
	title: a.title, sub: a.artist, url: href(names, { album: a.title, artist: a.artist }), image: { artist: a.artist, release: a.release, title: "", cover: a.cover },
}));

// Rangliste der Personen nach gehörten Minuten. entries[i] gehört zu people[i].
function leaderboard(people, entries) {
	const rows = people.map((p, i) => ({ p, ms: entries[i]?.ms ?? 0, count: entries[i]?.count ?? 0, guessed: entries[i]?.guessed ?? 0 }))
		.sort((a, b) => b.ms - a.ms || b.count - a.count);
	const max = Math.max(1, ...rows.map((r) => r.ms));
	return section("Leaderboard", h("ol", { className: "list" }, rows.map((r, i) => {
		const bar = h("i", { className: "meter" });
		bar.style.width = `${(r.ms / max) * 100}%`;
		bar.style.background = r.p.color;
		return h("li", {}, h("div", { className: "row" },
			h("span", { className: "pos", textContent: i + 1 }),
			h("span", { className: "name" }, h("span", {}, dot(r.p.color), r.p.name), bar),
			h("span", { className: "n" }, mins(r), h("small", { textContent: streams(r.count) })),
		));
	})), rows.some((r) => r.guessed) && h("small", { className: "note", textContent: "~ includes estimates: 3:30 per stream where ListenBrainz has no track length." }));
}

const friendsHint = () => h("p", { className: "muted", textContent: "Add friends at the top to see a leaderboard." });

// Top-Genres der meistgehörten Artists; füllt sich nach und nach, weil iTunes wenige Anfragen erlaubt
function genres(p) {
	if (!external) return null;
	const artists = p.topArtists.slice(0, GENRE_ARTISTS);
	const body = h("div", {}, h("p", { className: "muted", textContent: "Looking up genres …" }));
	const found = new Map();
	let open = artists.length;
	for (const artist of artists) {
		searchGenre(artistItem(p, artist)).then((genre) => {
			open--;
			if (genre) found.set(genre, (found.get(genre) ?? 0) + artist.count);
			const total = [...found.values()].reduce((a, b) => a + b, 0);
			const chips = [...found].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, n]) =>
				h("span", { className: "chip" }, name, h("small", { textContent: `${Math.round((n / total) * 100)}%` })));
			body.replaceChildren(
				h("div", { className: "genres" }, chips),
				h("small", { textContent: open ? `Looking up genres … ${artists.length - open} of ${artists.length} artists` : total ? "" : "No genres found." }),
			);
		});
	}
	return artists.length ? section("Top genres", h("small", { textContent: `Based on your top ${artists.length} artists, rough categories from iTunes` }), body) : null;
}

const hero = (picture, ...text) => h("div", { className: "hero" }, picture, h("div", {}, text));

const toolbar = (names, zeit) => h("div", { className: "toolbar" },
	navLink(href(names), {}, names.length > 1 ? "← Back to comparison" : "← Back to profile"),
	periodPicker(names, zeit));

// --- Profil ------------------------------------------------------------------

function personHero(name, fill, text) {
	const avatar = h("span", { className: "avatar", textContent: [...name][0].toUpperCase() });
	avatar.style.background = fill;
	return hero(avatar, h("h1", { textContent: name }), h("p", { className: "muted", textContent: text }));
}

// Zuletzt Gehörtes, unabhängig vom gewählten Zeitraum (deshalb Links ohne Zeitraum)
const recentStreams = (name) => section("Recently played",
	list(loaded.get(name.toLowerCase()).rows.slice(0, 250), ([ts, artist, title, , , release, cover_]) =>
		h("li", {}, navLink(href([name], { title, artist }, ""), { className: "row" },
			cover({ artist, release, title, cover: cover_ }, title, "small"),
			h("span", { className: "name" }, h("span", { textContent: title }), h("small", { textContent: artist })),
			h("small", { className: "n", textContent: ago(ts), title: new Date(ts * 1000).toLocaleString("en-GB") })))));

// "Läuft gerade", wird jede Minute erneuert, solange die Seite zu sehen ist
function nowPlaying(name) {
	const box = h("p", { className: "now", ariaLive: "off" });
	const refresh = async () => {
		if (!document.hidden) {
			const [, artist, title] = (await playingNow(name).catch(() => undefined)) ?? [];
			box.replaceChildren(...(title ? ["Now playing: ", navLink(href([name], { title, artist }, ""), {}, `${title} – ${artist}`)] : []));
		}
		setTimeout(() => box.isConnected && refresh(), 60_000);
	};
	refresh();
	return box;
}

function profile(p, v) {
	const hidden = excluded(p.name);
	const year = lastYear(p.name);
	return [
		personHero(p.name, p.color, p.since ? `Streaming since ${date(p.since)}` : "No streams yet"),
		nowPlaying(p.name),
		h("div", { className: "summary" }, numbers(totals(p)), periodPicker([p.name], v.zeit)),
		genres(p),
		trackRanking(p, [p.name], p.topSongs, "songs"),
		ranking("Top artists", "artists", p.topArtists, (a) => ({
			title: a.name, url: href([p.name], { artist: a.name }), image: artistItem(p, a),
		}), true),
		albumRanking([p.name], p.topAlbums, "albums"),
		p.since && recentStreams(p.name),
		// Bei kurzen Zeiträumen zeigen schon die Tages-Diagramme alles
		p.total > 0 && v.bucket === month && section("Streams per month", chart(p.series, v.range, Math.max(...Object.values(p.series)), p.color)),
		section("Streams per day", dayCharts(year.series, p.color)),
		calendar(p, v),
		p.total > 0 && [clocks([p]), weekdays([p])],
		hidden.length > 0 && h("p", { className: "muted" }, "Not counted (this browser only): ",
			hidden.map((x, i) => h("button", {
				className: "chip", textContent: `${x.label} ✕`, title: "Count again",
				onclick: () => setExcluded(p.name, hidden.filter((_, j) => j !== i)),
			}))),
	];
}

// Während eine lange Historie lädt: die fertige Statistik von ListenBrainz, ohne Links und Minuten
async function preview(name, total, fill) {
	const { artists, songs, years } = await overview(name);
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
	return h("div", {},
		personHero(name, fill, `Preview · ListenBrainz statistics from ${date((artists ?? songs).last_updated)}`),
		h("p", { className: "muted", textContent: "Exact numbers, minutes and all charts appear as soon as everything is loaded." }),
		numbers([
			[num(total), "streams"],
			songs && [num(songs.total_recording_count), "different tracks"],
			artists && [num(artists.total_artist_count), "different artists"],
		].filter(Boolean)),
		p.topSongs.length > 0 && ranking("Top tracks", "songs", p.topSongs, (s) => ({ title: s.title, sub: s.artist, image: s })),
		p.topArtists.length > 0 && ranking("Top artists", "artists", p.topArtists, (a) => ({ title: a.name, image: artistItem(p, a) }), true),
		range.length > 0 && section("Streams per year", chart(perYear, range, Math.max(...Object.values(perYear)), fill)),
	);
}

// --- Song-Seite --------------------------------------------------------------

function songPage(people, song, names, v) {
	const hits = people.map((p) => findSong(p, song.title, song.artist));
	const recent = people.map((p) => findSong(lastYear(p.name), song.title, song.artist)?.series ?? {});
	const known = hits.find(Boolean);
	const title = known?.title ?? song.title;
	const artist = known?.artist ?? song.artist;
	const image = { artist, release: known?.release ?? "", title, cover: known?.cover ?? "" };

	return [
		toolbar(names, v.zeit),
		hero(cover(image, title, "big"),
			h("p", { className: "muted" }, artistLinks(names, artist)),
			h("h1", { textContent: title }),
			image.release && h("p", { className: "muted" }, "Album: ", navLink(href(names, { album: image.release, artist }), {}, image.release))),
		people.length > 1 ? leaderboard(people, hits) : friendsHint(),
		people.map((p, i) => {
			const hit = hits[i];
			const hidden = excluded(p.name);
			return h("section", {},
				people.length > 1 && h("h2", {}, dot(p.color), p.name),
				hit
					? [
						numbers([
							[num(hit.count), "times streamed"],
							[num(minutes(hit.ms)), `minutes streamed (${quality(hit.guessed, hit.count)})`],
							[duration(hit.length), "track length"],
							[date(hit.first), "first streamed"],
							[date(hit.last), "last streamed"],
							[`#${num(hit.rank)}`, "rank among tracks"],
						]),
						dayCharts(recent[i], p.color, recent),
					]
					: h("p", { textContent: v.zeit ? "Not streamed in this time range." : "Not streamed yet." }),
				hit && h("button", {
					className: "plain",
					textContent: people.length > 1 ? `Don't count for ${p.name}` : "Don't count this track",
					title: "Applies to this person only, and only in this browser",
					onclick: () => setExcluded(p.name, [...hidden, { key: hit.key, artists: [...hit.artists], label: `${hit.title} – ${hit.artist}` }]),
				}),
			);
		}),
	];
}

// --- Album-Seite -------------------------------------------------------------

function albumPage(people, target, names, v) {
	const hits = people.map((p) => findAlbum(p, target.album, target.artist));
	const recent = people.map((p) => findAlbum(lastYear(p.name), target.album, target.artist)?.series ?? {});
	const known = hits.find(Boolean);
	const title = known?.title ?? target.album;
	const artist = known?.artist ?? target.artist;

	return [
		toolbar(names, v.zeit),
		hero(cover({ artist, release: title, title: "", cover: known?.cover ?? "" }, title, "big"),
			h("p", { className: "muted" }, "Album · ", artistLinks(names, artist)),
			h("h1", { textContent: title })),
		people.length > 1 ? leaderboard(people, hits) : friendsHint(),
		people.map((p, i) => {
			const hit = hits[i];
			const songs = hit && count(albumRows(rowsIn(p.name, v.from, v.to), hit), excluded(p.name)).topSongs;
			return h("section", {},
				people.length > 1 && h("h2", {}, dot(p.color), p.name),
				hit
					? [
						numbers([
							[num(hit.count), "times streamed"],
							[num(minutes(hit.ms)), `minutes streamed (${quality(hit.guessed, hit.count)})`],
							[num(songs.length), "different tracks"],
							[date(hit.first), "first streamed"],
							[date(hit.last), "last streamed"],
							[`#${num(hit.rank)}`, "rank among albums"],
						]),
						trackRanking(p, names, songs, "album-songs"),
						dayCharts(recent[i], p.color, recent),
					]
					: h("p", { textContent: v.zeit ? "Not streamed in this time range." : "Not streamed yet." }),
			);
		}),
	];
}

// --- Artist-Seite ------------------------------------------------------------

function artistPage(people, target, names, v) {
	const key = splitArtists(target.artist)[0];
	const entries = people.map((p) => p.artists.get(key));
	const recent = people.map((p) => lastYear(p.name).artists.get(key)?.series ?? {});
	const owner = entries.findIndex(Boolean);
	const name = entries[owner]?.name ?? target.artist;

	return [
		toolbar(names, v.zeit),
		hero(cover(owner < 0 ? { artist: name, release: "", title: "" } : artistItem(people[owner], entries[owner]), name, "big round"),
			h("p", { className: "muted", textContent: "Artist" }),
			h("h1", { textContent: name })),
		people.length > 1 ? leaderboard(people, entries) : friendsHint(),
		people.map((p, i) => {
			const entry = entries[i];
			return h("section", {},
				people.length > 1 && h("h2", {}, dot(p.color), p.name),
				entry
					? [
						numbers([
							[num(entry.count), "times streamed"],
							[num(minutes(entry.ms)), `minutes streamed (${quality(entry.guessed, entry.count)})`],
							[date(entry.first), "first streamed"],
							[date(entry.last), "last streamed"],
							[`#${num(rank(p.topArtists, entry.count))}`, "rank among artists"],
						]),
						trackRanking(p, names, p.topSongs.filter((s) => s.artists.has(key)), "artist-songs"),
						albumRanking(names, p.topAlbums.filter((a) => a.artists.has(key)), "artist-albums"),
						dayCharts(recent[i], p.color, recent),
					]
					: h("p", { textContent: v.zeit ? "Not streamed in this time range." : "Not streamed yet." }),
			);
		}),
	];
}

// --- Vergleich ---------------------------------------------------------------

function compare(people, names, v) {
	const artists = commonArtists(people);
	const songs = commonSongs(people);
	const albums = commonAlbums(people);
	const winner = (firsts) => firsts.indexOf(Math.min(...firsts));
	const firstCounts = people.map((_, i) => songs.filter((s) => winner(s.firsts) === i).length);

	const values = (list) => h("span", { className: "values" }, list.map((n, i) =>
		h("span", {}, dot(people[i].color), `${people[i].name}: ${num(n)}`)));

	const match = [
		[percent(overlap(artists, people.map((p) => p.topArtists))), "match in artists"],
		[percent(overlap(songs, people.map((p) => p.topSongs))), "match in tracks"],
	];
	const only = (p) => {
		const others = people.filter((o) => o !== p);
		const part = (title, items, url, text) => h("div", {},
			h("h3", { textContent: `${title} (${num(items.length)})` }),
			list(items, (item) => h("li", {}, navLink(url(item), { className: "row" },
				h("span", { className: "name" }, text(item)),
				h("span", { className: "n", textContent: num(item.count) }))), 5));
		return h("section", {},
			h("h2", {}, dot(p.color), `Only ${p.name}`),
			h("small", { textContent: `Not streamed by anyone else here${v.zeit ? " in this time range" : ""}.` }),
			h("div", { className: "columns" },
				part("Artists", onlyArtists(p, others), (a) => href(names, { artist: a.name }), (a) => a.name),
				part("Tracks", onlySongs(p, others), (s) => href(names, { title: s.title, artist: s.artist }),
					(s) => [s.title, h("small", { textContent: s.artist })])));
	};

	return [
		h("h1", { textContent: "Comparison" }),
		h("div", { className: "summary" }, periodPicker(names, v.zeit)),
		leaderboard(people, people.map((p) => ({ ms: p.ms, count: p.total, guessed: p.guessed }))),
		section("Match", numbers(match),
			h("small", { className: "note", textContent: "The share of streams that goes to the same artists or tracks. 100% means everyone plays the same things equally often." })),
		h("div", { className: "cards" }, people.map((p) => h("section", {},
			h("h2", {}, dot(p.color), navLink(href([p.name]), {}, p.name)),
			numbers([
				...totals(p),
				[p.topArtists[0]?.name ?? "–", "top artist"],
				[p.topSongs[0]?.title ?? "–", "top track"],
			]),
		))),
		section(v.bucket === day ? "Streams per day" : "Streams per month",
			lineChart(people, v.range)),
		clocks(people),
		weekdays(people),
		h("div", { className: "columns" },
			section(`Artists in common (${num(artists.length)})`,
				list(artists, (a) => h("li", {}, navLink(href(names, { artist: a.name }), { className: "row" },
					h("span", { className: "name" }, h("span", { textContent: a.name }), values(a.counts)))))),
			section(`Tracks in common (${num(songs.length)})`,
				songs.length > 0 && h("p", { className: "muted" }, "Heard it first: ", values(firstCounts)),
				list(songs, (s) => h("li", {}, navLink(href(names, { title: s.title, artist: s.artist }), { className: "row" },
					cover(s, s.title, "small"),
					h("span", { className: "name" },
						h("span", {}, s.title, h("small", { textContent: s.artist })),
						values(s.counts),
						h("small", {}, dot(people[winner(s.firsts)].color), `first: ${people[winner(s.firsts)].name} on ${date(s.firsts[winner(s.firsts)])}`),
					))))),
			section(`Albums in common (${num(albums.length)})`,
				list(albums, (a) => h("li", {}, navLink(href(names, { album: a.title, artist: a.artist }), { className: "row" },
					cover({ ...a, release: a.title, title: "" }, a.title, "small"),
					h("span", { className: "name" }, h("span", {}, a.title, h("small", { textContent: a.artist })), values(a.counts)))))),
		),
		people.map(only),
	];
}

// --- Ablauf ------------------------------------------------------------------

const main = document.getElementById("main");
let run = 0;

function chips(names, target) {
	document.getElementById("people").replaceChildren(...names.map((name, i) => h("span", { className: "chip" },
		star(name),
		dot(color(i)),
		navLink(href([name]), {}, name),
		navLink(href(names.filter((n) => n !== name), target), { ariaLabel: `Remove ${name}`, title: "Remove" }, "✕"),
	)));
	// Ein Klick auf einen Favoriten nimmt die Person dazu; wer schon ausgewählt ist, steht oben
	const others = favorites().filter((n) => !names.some(same(n)));
	const box = document.getElementById("favorites");
	box.hidden = !others.length;
	box.replaceChildren(h("small", { textContent: "Favorites" }), ...others.map((name) => h("span", { className: "chip" },
		star(name),
		h("button", { className: "pick", textContent: name, title: `Add ${name}`, onclick: () => addPerson(name) }))));
}

async function show(full = false) {
	const current = ++run;
	const { names, target, zeit } = route();
	chips(names, target);
	document.querySelector(".brand").href = href(names); // zur Übersicht, die Personen bleiben ausgewählt
	tip.hidden = true;
	dropWaiting();
	document.getElementById("reload").hidden = !names.length;
	document.getElementById("covers-off").hidden = !external;
	const subject = target ? `${target.title ?? target.album ?? target.artist} · ` : "";
	document.title = names.length ? `${subject}${names.join(" & ")} – Listening stats` : "Listening stats";

	if (!names.length) {
		main.replaceChildren(
			h("h1", { textContent: "Whose music?" }),
			h("p", { textContent: "Enter a ListenBrainz username at the top. Add two or more to compare them." }),
			h("p", { className: "muted", textContent: "Tap the star next to a name to keep that person as a favorite. Next time one tap is enough." }),
		);
		return;
	}

	const bar = h("progress", { max: 1, value: 0 });
	const text = h("p", { textContent: "Loading …" });
	const previews = h("div");
	const shown = new Set();
	report = (name, n, total, waiting) => {
		bar.value = total ? Math.min(1, n / total) : 0;
		text.textContent = `${name}: ${num(n)} of ${num(total ?? 0)} streams loaded${waiting ? " (short pause, ListenBrainz limit)" : ""}`;
		// Bei wenig Rest würde die Vorschau nur kurz aufblitzen
		if (target || zeit || total - n < 5000 || !names.includes(name) || shown.has(name)) return;
		shown.add(name);
		preview(name, total, color(names.indexOf(name)))
			.then((part) => part && previews.append(part))
			.catch((err) => console.warn("No preview:", err));
	};
	const key = (n) => n.toLowerCase();
	if (full || pending || names.some((n) => !loaded.has(key(n)))) main.replaceChildren(h("div", { className: "loading" }, text, bar), previews);

	const errors = [];
	for (const name of names) {
		try {
			await fetchPerson(name, full);
		} catch (err) {
			errors.push([name, err.message]);
		}
		if (current !== run) return;
	}

	const found = names.filter((n) => loaded.has(key(n)));
	const v = view(found, zeit);
	const people = found.map((n) => person(n, names.indexOf(n), v));
	const offline = people.filter((p) => p.offline);
	let page = [];
	if (people.length) {
		if (target?.title) page = songPage(people, target, found, v);
		else if (target?.album) page = albumPage(people, target, found, v);
		else if (target) page = artistPage(people, target, found, v);
		else page = people.length > 1 ? compare(people, found, v) : profile(people[0], v);
	}
	main.replaceChildren(...[
		errors.map(([name, message]) => h("p", { className: "error", textContent: `${name}: ${message}` })),
		offline.map((p) => h("p", { className: "error", textContent: `${p.name}: showing saved data. ${p.offline}` })),
		people.length > 0 && !external && askExternal(),
		page,
	].flat(Infinity).filter(Boolean));
}

document.getElementById("add").addEventListener("submit", (e) => {
	e.preventDefault();
	const input = e.target.elements.name;
	const name = input.value.trim();
	input.value = "";
	addPerson(name);
});

document.getElementById("reload").addEventListener("click", () => show(true));
document.getElementById("covers-off").addEventListener("click", () => setExternal(false));
document.getElementById("forget").addEventListener("click", async () => {
	if (!confirm("Delete everything this site saved in this browser? This includes your favorites and the tracks you chose not to count.")) return;
	await clearCache();
	try {
		// nur eigene Einträge: andere Seiten unter derselben Domain teilen sich den Speicher
		for (const key of Object.keys(localStorage)) if (/^(ohne:|liste:|bilder$|favoriten$)/.test(key)) localStorage.removeItem(key);
	} catch {}
	location.replace(location.pathname); // lädt neu, damit auch nichts im Arbeitsspeicher bleibt
});

show();
