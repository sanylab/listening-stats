// Monats- und Jahresrückblick als Bild zum Speichern und Teilen.
import { drawCover, drawSound, palette, soundColors, theme } from "./art.js?v=12";
import { streaks } from "./insights.js?v=12";

const ADDRESS = "sanylab.github.io/listening-stats";
const FONT = '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';
const SIZES = { story: [1080, 1920], square: [1080, 1080] };

// data = count() für den Zeitraum, series = seine Tageswerte {"2026-12-01": Streams}
export function recapData(data, series, now = new Date()) {
	const [best] = Object.entries(series).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
	return {
		streams: data.total,
		ms: data.ms,
		guessed: data.guessed > 0,
		streak: streaks(series, now).longest.days,
		best: best ? { day: best[0], streams: best[1] } : null,
		songs: data.topSongs.slice(0, 5).map(({ title, artist, release, cover, count }) => ({ title, artist, release, cover, count })),
		artists: data.topArtists.slice(0, 5).map(({ name, count }) => ({ name, count })),
	};
}

const segmenter = new Intl.Segmenter();
// Mit "…" kürzen, nach sichtbaren Zeichen: Emojis und Umlaute bleiben ganz
export function fit(c, text, width) {
	if (c.measureText(text).width <= width) return text;
	const parts = Array.from(segmenter.segment(text), (s) => s.segment);
	let low = 0;
	let high = parts.length - 1;
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (c.measureText(`${parts.slice(0, middle).join("")}…`).width <= width) low = middle;
		else high = middle - 1;
	}
	return `${parts.slice(0, low).join("").trimEnd()}…`;
}

// Vorher an einem Probe-Canvas testen: ein "tainted" Canvas ließe sich nie mehr speichern
function readable(image) {
	if (!image?.naturalWidth) return false;
	try {
		const c = document.createElement("canvas").getContext("2d");
		c.drawImage(image, 0, 0, 1, 1);
		c.getImageData(0, 0, 1, 1);
		return true;
	} catch {
		return false;
	}
}

const num = (n) => n.toLocaleString("en-GB");

// format "story" (oben und unten ~250 px bleiben für Instagram ohne Text) oder "square", name leer = nicht im Bild
export function drawRecap(canvas, { data, title, name, format, image, colors }) {
	const story = format === "story";
	const [width, height] = SIZES[story ? "story" : "square"];
	Object.assign(canvas, { width, height });
	const c = canvas.getContext("2d");
	const { songs, artists } = data;
	const sound = palette(songs[0]?.release || songs[0]?.title || title);
	const photo = readable(image) ? image : null;
	// Farben eines unlesbaren Bildes passen nicht zum Klangbild
	const tones = theme((photo || !image) && colors || soundColors(sound));
	const color = Object.fromEntries(Object.entries(tones).map(([key, value]) => [key.slice(2), `rgb(${value.map((v) => Math.round(v * 255)).join(" ")})`]));
	c.fillStyle = color.page;
	c.fillRect(0, 0, width, height);

	// Fehlende Zeilen kommen dem Bild oben zugute, so bleibt unten kein Loch
	const missing = (list) => 5 - Math.max(1, list.length);
	const head = story ? 390 + missing(songs) * 76 + missing(artists) * 52 : 300 + Math.min(missing(songs), missing(artists)) * 80;
	// nur die ersten Wörter: lange Titel würden zu Gewimmel
	const words = (songs[0]?.title || title).split(/\s+/).slice(0, 3).join(" ");
	c.save();
	if (photo) drawCover(c, photo, width, head, colors?.light ?? 0.5, 0.5);
	else drawSound(c, { name: words, colors: sound }, width, head);
	c.restore();

	const font = (size, weight) => (c.font = `${weight} ${size}px ${FONT}`);
	const measure = (value, size, weight = 600) => {
		font(size, weight);
		return c.measureText(value).width;
	};
	// max: zu Langes wird gekürzt. shrink: Zahlen werden stattdessen kleiner
	const text = (value, x, y, size, fill, { weight = 600, align = "left", max = width, shrink = false } = {}) => {
		const wide = measure(value, size, weight);
		if (shrink && wide > max) font(Math.floor((size * max) / wide), weight);
		c.fillStyle = fill;
		c.textAlign = align;
		c.fillText(shrink ? value : fit(c, value, max), x, y);
	};

	const pad = 60;
	const inner = width - 2 * pad;
	let y = head + (story ? 84 : 62);
	text(title, pad, y, 44, color.accent);
	if (name) text(name, width - pad, y, 36, color.ink, { align: "right", max: inner - measure(title, 44) - 40 });

	const total = num(data.streams);
	const label = data.streams === 1 ? "stream" : "streams";
	y = head + (story ? 232 : 182);
	if (story) {
		text(total, pad - 6, y, 160, color.ink, { max: 700, shrink: true });
		text(label, pad + Math.min(700, measure(total, 160)) + 20, y, 40, color.muted, { weight: 400 });
	} else {
		text(total, pad - 4, y, 136, color.ink, { max: 420, shrink: true });
		text(label, pad, y + 40, 32, color.muted, { weight: 400 });
	}

	const time = data.ms < 36_000_000 ? `${num(Math.round(data.ms / 60_000))} min` : `${num(Math.round(data.ms / 3_600_000))} h`;
	const best = data.best && new Date(`${data.best.day}T12:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
	const facts = [
		["Listened", `${data.guessed ? "~" : ""}${time}`, "of music"],
		["Longest streak", `${data.streak} ${data.streak === 1 ? "day" : "days"}`, data.streak === 1 ? "with music" : "in a row"],
		["Best day", best ?? "–", data.best ? `${num(data.best.streams)} ${data.best.streams === 1 ? "stream" : "streams"}` : ""],
	];
	const [left, cell, row] = story ? [pad, inner / 3, head + 298] : [500, 520 / 3, head + 112];
	facts.forEach(([heading, value, note], i) => {
		const x = left + i * cell;
		text(heading, x, row, story ? 28 : 24, color.muted, { weight: 400, max: cell - 12 });
		text(value, x, row + 54, story ? 48 : 40, color.ink, { max: cell - 20, shrink: true });
		text(note, x, row + 92, story ? 28 : 23, color.muted, { weight: 400, max: cell - 12 });
	});

	// Platz 1 größer, darunter ruhige Zeilen mit Anteilslinie wie auf der Seite
	// sizes = [Zeilenhöhe Platz 1, Zeilenhöhe, Schrift Platz 1, Schrift, Nebenzeile]
	const list = (heading, entries, x, top, wide, [first, rest, large, normal, small]) => {
		text(heading, x, top, 30, color.accent);
		let at = top + 18;
		if (!entries.length) text("Nothing played yet", x, at + 34, 30, color.muted, { weight: 400 });
		entries.forEach((entry, i) => {
			const h = i ? rest : first;
			const size = i ? normal : large;
			const base = at + (i ? Math.max(31, rest / 2 - 6) : size);
			const count = num(entry.count);
			text(String(i + 1), x, base, size, i ? color.muted : color.accent);
			text(count, x + wide, base, small, color.muted, { weight: 400, align: "right" });
			const max = wide - 46 - measure(count, small, 400) - 20;
			text(entry.title ?? entry.name, x + 46, base, size, color.ink, { weight: i ? 400 : 600, max });
			if (entry.artist) text(entry.artist, x + 46, base + small + (i ? (story ? 0 : 5) : 10), i ? small : small + 4, color.muted, { weight: 400, max: wide - 46 });
			c.fillStyle = color.line;
			c.fillRect(x, at + h - 8, wide, 3);
			c.fillStyle = i ? color.bar : color.high;
			c.fillRect(x, at + h - 8, (wide * entry.count) / entries[0].count, 3);
			at += h;
		});
		return at;
	};
	if (story) {
		const end = list("Top tracks", songs, pad, head + 454, inner, [116, 76, 44, 33, 26]);
		list("Top artists", artists, pad, end + 56, inner, [66, 52, 42, 33, 26]);
	} else {
		const wide = (inner - 48) / 2;
		list("Top tracks", songs, pad, head + 276, wide, [106, 80, 36, 30, 23]);
		list("Top artists", artists, pad + wide + 48, head + 276, wide, [106, 80, 36, 30, 23]);
	}

	text(ADDRESS, width / 2, story ? 1668 : 1052, story ? 28 : 22, color.muted, { weight: 400, align: "center" });
}

const el = (tag, props = {}, ...children) => {
	const node = Object.assign(document.createElement(tag), props);
	node.append(...children);
	return node;
};

/**
 * periods: [{id: "2026-12" oder "2026", title: "December 2026"}], neueste zuerst
 * dataFor(id) -> Ergebnis von recapData(), imageFor(data) -> {img, colors} oder nichts (darf auch scheitern)
 * name: nur gesetzt, gibt es den Haken dafür
 */
export function recapDialog({ periods, dataFor, imageFor, name }) {
	const group = (label, length) => {
		const options = periods.filter((p) => p.id.length === length).map((p) => el("option", { value: p.id }, p.title));
		return options.length ? [el("optgroup", { label }, ...options)] : [];
	};
	const select = el("select", {}, ...group("Months", 7), ...group("Years", 4));
	const radio = (value, label) => {
		const input = el("input", { type: "radio", name: "recap-format", value, checked: value === "story" });
		return el("label", {}, input, label);
	};
	const format = el("fieldset", {}, el("legend", {}, "Format"), radio("story", "Story"), radio("square", "Square"));
	const named = el("input", { type: "checkbox" });
	const canvas = el("canvas", { className: "recap-preview", role: "img" });
	const status = el("p", { className: "recap-status", role: "status" });
	const download = el("button", { type: "button", className: "loud" }, "Download");
	const share = el("button", { type: "button" }, "Share");
	const probe = () => new File([""], "recap.png", { type: "image/png" });
	share.hidden = !navigator.canShare?.({ files: [probe()] });
	const close = el("button", { type: "button", onclick: () => dialog.close() }, "Close");
	const dialog = el("dialog", { className: "recap", ariaLabel: "Your recap" },
		el("div", { className: "recap-head" }, el("h2", {}, "Your recap"), close),
		el("div", { className: "recap-options" },
			el("label", {}, "Period ", select), format, ...(name ? [el("label", {}, named, "Show my name")] : [])),
		canvas,
		el("div", { className: "recap-actions" }, download, share),
		status);

	let file = null; // schon fertig beim Klick: Teilen geht nur direkt aus dem Klick heraus
	let latest = 0;
	let painted = 0; // das Bild ohne Cover kann später fertig werden als das mit
	const render = async () => {
		const run = ++latest;
		const { id, title } = periods.find((p) => p.id === select.value);
		const chosen = format.querySelector(":checked").value;
		file = null;
		download.disabled = share.disabled = true;
		status.textContent = "";
		try {
			const data = await dataFor(id);
			if (run !== latest) return;
			const paint = (found) => {
				drawRecap(canvas, { data, title, name: named.checked ? name : "", format: chosen, image: found?.img, colors: found?.colors });
				canvas.ariaLabel = `Recap ${title}: ${num(data.streams)} ${data.streams === 1 ? "stream" : "streams"}${data.songs[0] ? `, top track ${data.songs[0].title} by ${data.songs[0].artist}` : ""}`;
				const version = ++painted;
				canvas.toBlob((blob) => {
					if (run !== latest || version !== painted || !blob) return;
					file = new File([blob], `recap-${id}-${chosen}.png`, { type: "image/png" });
					download.disabled = share.disabled = false;
				}, "image/png");
			};
			// sofort ohne Bild, das Cover ersetzt das Klangbild, sobald es da ist
			paint();
			const found = await Promise.resolve(imageFor?.(data)).catch(() => null);
			if (found && run === latest) paint(found);
		} catch (err) {
			console.warn("Recap:", err);
			status.textContent = "The recap could not be drawn.";
		}
	};

	download.onclick = () => {
		const url = URL.createObjectURL(file);
		el("a", { href: url, download: file.name }).click();
		setTimeout(() => URL.revokeObjectURL(url), 10_000);
	};
	share.onclick = () => navigator.share({ files: [file] }).catch((err) => {
		if (err.name !== "AbortError") status.textContent = "Sharing did not work. Use Download instead.";
	});
	dialog.addEventListener("change", render);
	const leave = () => dialog.close(); // Zurück-Taste: der Dialog gehört zur alten Seite
	addEventListener("hashchange", leave);
	dialog.addEventListener("close", () => {
		removeEventListener("hashchange", leave);
		latest++;
		dialog.remove();
	});
	document.body.append(dialog);
	dialog.showModal();
	render();
	return dialog;
}
