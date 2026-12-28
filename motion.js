// Alles besteht aus Punkten: Diagramme, Uhr, Kalender und Kopf füllen sich mit Punkten, und jeder steht überall für gleich viele Streams, siehe measure().
// app.js hängt mit dots(el, spec) an, was ein Element zeigt. Jede Form hat ihre eigenen Punkte, und die gehören zur Seite: Sie scrollen mit
// ihrem Element weg und wieder her. Kommt etwas zum ersten Mal ins Bild, fliegen kleine Schwärme herein und füllen es der Reihe nach,
// unterwegs lösen sich immer neue Punkte aus ihnen. Danach liegt alles still, bis der Zeiger hineinfährt und Punkte wegstößt: Sie segeln
// schwerelos davon und kehren im Bogen heim. Den Weg rechnet die Grafikkarte aus Start, Ziel, Anfangstempo und Zeit. Lebendig bleiben ein
// Begleitschwarm (buddies.js) und der Sand ganz unten (sand.js). Das HTML bleibt fertig stehen: Ohne Schwarm (reduced motion, Fehler)
// fehlt nichts. spec = {kind, n (Streams), …}, siehe `forms`.

import { mass } from "./buddies.js?v=40";
import { heap, reachOf } from "./sand.js?v=40";
import { write } from "./waves.js?v=40";
import { SCALE, chime, cue, ready, tap, wind } from "./sound.js?v=40";

const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const small = innerWidth < 700;
const root = document.documentElement;
const FONT = 'Gabarito, "Segoe UI", system-ui, sans-serif';

const canvas = Object.assign(document.createElement("canvas"), { ariaHidden: "true" });
const gl = still ? null : canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, powerPreference: "low-power" });
const flat = still || gl ? null : canvas.getContext("2d");
let on = Boolean(gl || flat);
const lite = small || !gl;
const MOST = lite ? 4000 : 8000; // so viele Punkte sind alle Streams des Zeitraums höchstens
const REST = 0.72; // so deckend liegt ein Punkt, unterwegs ist er durchsichtiger, siehe veil()

// Gleichmäßig verteilte, immer gleiche Zahlen: so liegen Punkte dicht, aber nie in Reihen, und bleiben beim Umfärben an ihrem Platz
const u = (i) => (0.5 + i * 0.7548776662) % 1;
const v = (i) => (0.5 + i * 0.569840291) % 1;
const dice = Array.from({ length: 4096 }, () => Math.random());
const roll = (i) => dice[i & 4095];
const bell = (i) => roll(i) + roll(i + 901) + roll(i + 1777) - 1.5; // um 0, höchstens ±1,5
const mix = (a, b, t) => a + (b - a) * t;
const blend = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const smooth = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
const WHITE = [1, 1, 1];

// Verteilt count Punkte im Verhältnis der Gewichte, die Summe stimmt genau
function split(weights, count) {
	const total = weights.reduce((a, b) => a + b, 0) || 1;
	let [sum, given] = [0, 0];
	return weights.map((w) => {
		sum += w;
		const n = Math.round((sum / total) * count) - given;
		given += n;
		return n;
	});
}

// CSS-Farbe -> [r, g, b], auch var() und color-mix(). Ein Bildpunkt rechnet sie um.
const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
const known = new Map();
function rgb(text) {
	if (!known.has(text)) {
		pixel.clearRect(0, 0, 1, 1);
		pixel.fillStyle = "#999";
		pixel.fillStyle = text;
		pixel.fillRect(0, 0, 1, 1);
		known.set(text, [...pixel.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n / 255));
	}
	return known.get(text);
}
const variable = (el, name) => rgb(getComputedStyle(el).getPropertyValue(name).trim());
const toneOf = (el, tone) => variable(tone?.startsWith("var(") ? root : el, tone?.startsWith("var(") ? tone.slice(4, -1) : `--${tone ?? "high"}`);

// --- Formen: legen ihre Ziele in goals, Orte zählen ab der Ecke des Elements ---

let goals = [];
// drift = so weit treibt er um seinen Platz, turn = wann er beim Füllen dran ist (0 bis 1), sonst von links nach rechts
const put = (x, y, size, color, alpha = 1, drift = 0, turn) => goals.push([x, y, size, color, alpha * REST, drift, turn]);
const inside = (el, box) => {
	const r = el.getBoundingClientRect();
	return { x: r.left - box.left, y: r.top - box.top, width: r.width, height: r.height };
};
const fit = (area, count, low = 1.5, high = 7) => clamp(Math.sqrt(area / Math.max(1, count)) * 0.84, low, high);

// Oberste und unterste Linie des Flusses und Lücken für die Namen darin
function flow({ step, layers }) {
	const upper = layers[0].upper, lower = layers.at(-1).lower;
	const taken = new Set();
	const cell = (x, y) => Math.floor(x / 4) * 1000 + Math.floor(y / 4);
	for (const { letters } of layers) for (const g of letters ?? []) {
		const r = g.size * 0.52 + 2;
		for (let x = g.x - r; x <= g.x + r; x += 4) for (let y = g.y - r; y <= g.y + r; y += 4) taken.add(cell(x, y));
	}
	return { upper, lower, at: (x) => clamp(Math.round(x / step), 0, upper.length - 1), blocked: (x, y) => taken.has(cell(x, y)) };
}

// Holt einen Punkt in den Balken mit seinen runden Enden: liegende sind rechts rund, stehende oben, kleine Kästchen an allen Ecken
function rounded(x, y, { width, height }, half) {
	const round = Math.min(width, height) / (Math.max(width, height) > Math.min(width, height) * 1.5 ? 2 : 4);
	const [left, right, low] = [width > height * 1.5 ? 0 : round, width - round, height > width * 1.5 ? height : height - round];
	const [cx, cy] = [clamp(x, Math.min(left, right), right), clamp(y, Math.min(round, low), low)];
	const [dx, dy] = [x - cx, y - cy];
	const pull = Math.min(1, Math.max(0, round - half) / (Math.hypot(dx, dy) || 1));
	return [clamp(cx + dx * pull, Math.min(half, width / 2), width - Math.min(half, width / 2)), clamp(cy + dy * pull, Math.min(half, height / 2), height - Math.min(half, height / 2))];
}
const forms = {
	// Elemente mit Gewichten gleichmäßig füllen: Balken, Kalendertage, Serien. cells = [[el, Streams, hervorgehoben]]
	fill({ best: loud, cells, tone }, count, box, el) {
		cells ??= [[el, 1, loud]];
		const [plain, best] = [toneOf(el, tone), toneOf(el, tone ?? "accent")];
		const counts = split(cells.map(([, n]) => n), count);
		// versetzte Reihen, aus denen jeder Punkt ein Stück heraustritt: dicht genug zum Ablesen, aber kein Raster
		const grid = (n, r) => {
			const rows = clamp(Math.round(Math.sqrt((n * r.height) / r.width)), 1, n);
			const columns = Math.ceil(n / rows);
			return { rows, columns, wide: r.width / columns, high: r.height / rows };
		};
		// eine Größe für alle: Gut besuchte Stücke sind damit gerade gefüllt
		const full = counts.indexOf([...counts].filter(Boolean).sort((a, b) => a - b)[Math.floor(counts.filter(Boolean).length * 0.85)]);
		const area = inside(cells[full][0], box);
		const { wide: a, high: b } = grid(counts[full], area);
		const beads = cells.length > 1 && area.height > area.width && Math.max(...counts) * area.width < box.height; // wenige Streams: je Balken eine Säule dicker Perlen
		const size = clamp(Math.min(a, b) * 0.95, 1.5, Math.min(beads ? 22 : 12, Math.min(area.width, area.height) * (cells.length > 1 ? 0.7 : 0.95)));
		const stray = beads ? 0 : mix(0.8, 0.25, smooth((size - 3) / 4)); // dicke Punkte liegen ordentlicher
		cells.forEach(([cell, , strong], j) => {
			if (!counts[j]) return;
			const r = inside(cell, box);
			const { rows, columns, wide, high } = grid(counts[j], r);
			for (let i = 0; i < counts[j]; i++) {
				const row = i % rows, k = i + j * 61;
				const x = (Math.floor(i / rows) + 0.5 + (columns > 1 ? (row % 2) * 0.5 - 0.25 : 0) + (roll(k + 17) - 0.5) * stray) * wide;
				const y = r.height - (row + 0.5 + (roll(k + 29) - 0.5) * stray) * high;
				const s = size * (1 + (roll(k + 43) - 0.6) * stray * 0.75);
				const [px, py] = rounded(x, y, r, s / 2);
				// an großen Balken liegen ein paar Körner daneben, damit die Kante nicht wie ausgestanzt aussieht
				const loose = Math.max(r.width, r.height) > 40 && Math.min(r.width, r.height) > 7 && roll(k + 71) > 0.93 ? bell(k + 5) * 7 : 0;
				put(r.x + px + (r.height > r.width ? loose : 0), r.y + py + (r.height > r.width ? 0 : loose), loose ? s * 0.7 : s, blend(strong ? best : plain, WHITE, roll(k) ** 2 * 0.5), loose ? 0.6 : 1, 0, cells.length > 1 ? (j + roll(k + 7)) / cells.length : undefined);
			}
		});
	},
	// Zeile einer Liste: Die Punkte liegen dicht auf ihrer Linie, viele wie Sand, wenige dick wie Perlen, in einer Liste alle gleich groß.
	// share = Länge der Linie, ohne liegt Punkt neben Punkt
	row({ n, share }, count, box, el) {
		const [plain, best] = [toneOf(el), toneOf(el, "accent")];
		const each = share ? (box.width * share * per) / n : Math.min(7, (box.width - 8) / count); // Platz je Punkt auf der Linie
		const rows = Math.max(1, Math.round(Math.sqrt(9 / each)));
		const size = clamp(each * rows * 0.92, 1.8, 12);
		for (let i = 0; i < count; i++) put(Math.min(box.width - size / 2, (Math.floor(i / rows) + 0.5 + (rows > 1 ? roll(i + 21) - 0.5 : 0)) * each * rows), box.height - 1 - size / 2 - (i % rows) * size * 0.8 - roll(i) * (rows > 1 ? 4 : 1.5), size, blend(plain, best, roll(i + 7)));
	},
	// Das große Cover von Platz 1 zerfällt an seinen Kanten zu Punkten
	aura(_, count, box, el) {
		const [plain, best] = [toneOf(el), toneOf(el, "accent")];
		const { width: w, height: h } = box;
		const size = clamp(Math.sqrt(((w + h) * 5) / count), 3.4, 7);
		for (let i = 0; i < count; i++) {
			const side = Math.floor(u(i) * 4), along = (u(i) * 4) % 1;
			const out = -Math.log(1 - roll(i) * 0.985) * (side === 2 ? 3 : 9) - 2;
			const [x, y] = [[along * w, -out], [w + out, along * h], [along * w, h + out], [-out, along * h]][side];
			put(x + bell(i + 3) * 5, y, size * (1 - Math.min(0.5, out / 48)), blend(plain, best, roll(i + 11)), clamp(1.1 - out / 45, 0.3, 1), 0, u(i));
		}
	},
	// Eine große Zahl aus Punkten, einzelne liegen daneben. Die echte Zahl steht davor.
	text({ tones }, count, box, el, shape) {
		const style = getComputedStyle(el);
		const colors = tones?.map((t) => toneOf(el, t)) ?? [rgb(style.color)];
		if (shape.spots?.for !== box.width) shape.spots = Object.assign(this.letters(el, style, box), { for: box.width });
		const { list, width } = shape.spots;
		if (!list.length) return;
		const size = fit(list.length, count * 0.8, 1.8, 6);
		const rare = Math.max(8, Math.round(count / 120));
		for (let i = 0; i < count; i++) {
			const spot = list[Math.floor(u(i) * list.length)];
			const loose = i % rare === 0;
			put((spot % width) + (loose ? bell(i) * 9 : 0), Math.floor(spot / width) + (loose ? bell(i + 5) * 7 + roll(i + 9) ** 2 * 12 : 0), loose ? 2 : size * (0.7 + roll(i + 3) * 0.5), colors[i % colors.length], loose ? 0.5 : 0.9);
		}
	},
	// Bildpunkte, die zur Zahl gehören
	letters(el, style, box) {
		const c = Object.assign(document.createElement("canvas"), { width: Math.ceil(box.width) + 4, height: Math.ceil(box.height) + 8 }).getContext("2d", { willReadFrequently: true });
		c.font = `${style.fontWeight} ${style.fontSize} ${FONT}`;
		if ("letterSpacing" in c) c.letterSpacing = style.letterSpacing;
		const m = c.measureText(el.textContent);
		const [up, down] = [m.fontBoundingBoxAscent, m.fontBoundingBoxDescent];
		c.fillText(el.textContent, 0, (box.height - up - down) / 2 + up);
		const { data, width } = c.getImageData(0, 0, c.canvas.width, c.canvas.height);
		const spots = [];
		for (let i = 3; i < data.length; i += 4) if (data[i] > 140) spots.push((i - 3) / 4);
		return { list: spots, width };
	},
	// Hör-Uhr: Punkte zwischen Innenkreis und Kurve, in ihrer Stunde. rings = [{hours, curve, tone, best, hand (Ort des Zeigers, 0 bis 1)}],
	// view = halbe viewBox. Beim ersten Mal füllt sie sich dort, wo der Zeiger gerade vorbeikommt, siehe sweep()
	ring({ rings, view, inner }, count, box, el) {
		const scale = box.width / (2 * view);
		const each = split(rings.map(({ hours }) => hours.reduce((a, b) => a + b, 0)), count);
		rings.forEach(({ hours, curve, tone, best, hand }, k) => {
			const [plain, strong] = [toneOf(el, tone), toneOf(el, tone ?? "accent")];
			const size = fit(curve.reduce((a, r) => a + (r * r - inner * inner), 0) / curve.length * Math.PI * scale * scale, each[k], 1.6, 11);
			split(hours, each[k]).forEach((n, hour) => {
				for (let i = 0; i < n; i++) {
					const part = (hour + u(i)) / hours.length;
					const far = curve[(Math.round(part * curve.length - curve.length / hours.length / 2) + curve.length) % curve.length] - 1;
					const r = Math.sqrt(mix((inner + 2) ** 2, Math.max(inner + 3, far) ** 2, clamp(v(i + k * 77) + (roll(i + hour * 41) - 0.5) * 0.07, 0, 1))) * scale;
					const angle = (part + ((roll(i + hour * 23) - 0.5) * 0.12) / hours.length) * 2 * Math.PI;
					put(view * scale + r * Math.sin(angle), view * scale - r * Math.cos(angle), size, blend(hour === best ? strong : plain, WHITE, roll(i) * 0.45), 0.95, 0, passes(part, hand));
				}
			});
		});
	},
	// Flächen unter den Linien mehrerer Personen: wo beide hören, mischen sich die Farben. areas = [{weights, heights (0 bis 1), tone}]
	area({ areas }, count, box, el) {
		const each = split(areas.map(({ weights }) => weights.reduce((a, b) => a + b, 0)), count);
		areas.forEach(({ weights, heights, tone }, k) => {
			const color = toneOf(el, tone);
			const size = fit(box.width * box.height * (heights.reduce((a, b) => a + b, 0) / heights.length), each[k], 1.6, 9);
			split(weights, each[k]).forEach((n, j) => {
				for (let i = 0; i < n; i++) {
					const x = (j + u(i)) / weights.length;
					const place = clamp(x * weights.length - 0.5, 0, weights.length - 1);
					const low = Math.floor(place);
					const high = mix(heights[low], heights[Math.min(low + 1, weights.length - 1)], place - low);
					put(x * box.width, box.height * (1 - high * roll(i * 3 + j * 131 + k * 77)), size, blend(color, WHITE, roll(i + j) * 0.35), 0.9);
				}
			});
		});
	},
	// Balken der Übereinstimmung: im gemeinsamen Stück verteilen sich beide über alle Balken und mischen sich. start, both in Teilen der Breite
	match({ bars, start, both }, count, box, el) {
		const each = split(bars.map(({ n }) => n), count);
		bars.forEach(({ el: bar, tone }, k) => {
			const r = inside(bar, box);
			const color = toneOf(el, tone);
			const size = fit(r.width * r.height * bars.length, count, 1.8, 10);
			for (let i = 0; i < each[k]; i++) {
				const x = r.x + clamp(u(i) + (roll(i + k * 9) - 0.5) * 0.02, 0, 1) * r.width;
				const common = x > start * box.width && x < (start + both) * box.width;
				put(x, common ? roll(i + k * 555) * (box.height + 12) - 6 : r.y + roll(i + 77) * r.height, common ? size * 1.2 : size, blend(color, WHITE, common ? 0.25 : roll(i) * 0.2));
			}
		});
	},
	// Kopf: jeder Stream der Top-Songs in seiner Welle, von links (früher) nach rechts (jetzt). el.shape kommt von band() in app.js
	river({ tone }, count, box, el) {
		const { shape } = el;
		if (shape.photo) return cover(shape, count, box, tone && toneOf(el, tone));
		const { upper, lower, at, blocked } = flow(shape);
		const { layers } = shape;
		const light = layers.find((l) => l.first)?.color ?? WHITE;
		const each = split(layers.map(({ values }) => values.reduce((a, b) => a + b, 0)), count);
		const size = fit(upper.reduce((a, y, i) => a + lower[i] - y, 0) * shape.step, count, 1.8, 8);
		layers.forEach((layer, k) => split(layer.values, each[k]).forEach((n, j) => {
			for (let i = 0; i < n; i++) {
				const x = clamp(layer.values.length > 1 ? (j - 1 + u(i) + roll(i + j * 53 + k * 7)) / (layer.values.length - 1) : u(i), 0.002, 0.998) * box.width;
				const spot = at(x);
				let y = mix(layer.upper[spot], layer.lower[spot], 0.06 + 0.88 * v(i + k * 31));
				let far = roll(i + k * 97) > 0.92; // Gischt über und unter dem Fluss
				for (let tries = 1; !far && blocked(x, y); tries++) {
					y = mix(layer.upper[spot], layer.lower[spot], roll(i * 7 + tries));
					far = tries > 5;
				}
				if (far) y = roll(i + 5) < 0.5 ? upper[spot] - roll(i + 2) ** 2 * 46 : lower[spot] + roll(i + 2) ** 2 * 46;
				const color = layer.first ? blend(light, roll(i) < 0.5 ? [0.1, 0.1, 0.12] : WHITE, 0.55) : blend(layer.color, light, 0.35 + roll(i) * 0.6);
				put(x, y, far ? 1.6 + roll(i) * 1.6 : size * (0.7 + roll(i + 3) * 0.6), far ? light : color, far ? 0.8 : 0.9, 1.5 + roll(i + 6) * 2);
			}
		}));
	},
	// Naht zwischen zwei Personen, die einzige Zierde ohne Streams: je mehr beide gemeinsam haben (n, 0 bis 1), desto dichter. tones, bands = die zwei Köpfe
	meet({ bands, tones }, count, box, el) {
		const [a, b] = bands.map((band) => inside(band, box));
		const beside = b.x > a.x + 4;
		const colors = tones.map((t) => toneOf(el, t));
		const [long, wide] = beside ? [box.height, box.width * 0.035] : [box.width, box.height * 0.05];
		for (let i = 0; i < count; i++) {
			const along = 0.04 + 0.92 * u(i);
			const across = bell(i) * wide * (0.35 + Math.sin(along * Math.PI)) + Math.sin(along * 9) * wide * 0.5;
			const [x, y] = beside ? [b.x + across, along * long] : [along * long, b.y + across];
			put(x, y, 2.2 + roll(i) * 2.4, blend(colors[i % 2], WHITE, 0.3 + roll(i) * 0.3));
		}
	},
	// Ladeanzeige: von links (heute) nach rechts wird der gespiegelte Fluss gefüllt. Was noch fehlt, treibt blass über seinem Platz.
	load({ name, tone }, count, box, el, shape) {
		const { upper, lower, at, blocked } = flow(el.shape);
		const { step } = el.shape;
		const color = tone ? toneOf(el, tone) : toneOf(el, "accent");
		const sums = [0];
		for (let i = 0; i < upper.length - 1; i++) sums.push(sums.at(-1) + lower[i] - upper[i]);
		const size = fit(sums.at(-1) * step, count, 1.8, 9);
		shape.home = [];
		for (let i = 0, k = 0; i < count; i++) {
			while (k < sums.length - 2 && sums[k + 1] < ((i + 0.5) / count) * sums.at(-1)) k++;
			const x = clamp((k + roll(i)) * step, 1, box.width - 1);
			const spot = at(x);
			let y = mix(upper[spot], lower[spot], roll(i + 501));
			for (let tries = 1; tries < 6 && blocked(x, y); tries++) y = mix(upper[spot], lower[spot], roll(i * 7 + tries));
			if (blocked(x, y)) y = roll(i) < 0.5 ? upper[spot] - roll(i + 1) * 20 : lower[spot] + roll(i + 1) * 20;
			shape.home.push({ x, y, size: size * (0.75 + roll(i + 3) * 0.5), color: blend(color, WHITE, roll(i) * 0.5) });
		}
		const { n = 0, total = 0 } = progress.get(name) ?? {};
		shape.landed = total ? Math.min(count, Math.round((n / total) * count)) : 0;
		for (let i = 0; i < count; i++) {
			const h = shape.home[i];
			if (i < shape.landed) put(h.x, h.y, h.size, h.color, 1, 2.5);
			else put(box.width - Math.abs(box.width - Math.abs(h.x + bell(i + 77) * 130)), v(i) * (box.height + 60) - 30, 1.7 + roll(i) * 1.9, color, 0.5, 10 + roll(i) * 16);
		}
	},
};

// Mit Cover: Es zerstäubt an seiner freien Seite zu Strähnen, je Top-Song eine, so dick wie seine Streams. Die Punkte tragen die Farben
// seiner Bildpunkte.
function cover({ photo, layers, x, width, height }, count, box, tint) {
	const [left, right] = [x, box.width - x - width];
	const flip = left > right ? -1 : 1; // sie fließen dorthin, wo Platz ist
	const room = Math.max(left, right);
	const thick = clamp(Math.sqrt(3500 / count), 1, 2.2); // wenige Punkte, dafür dicke
	const narrow = room < 90; // Handy: kein Platz daneben, also rieselt es nach unten
	const each = split(layers.map(({ values }) => values.reduce((a, b) => a + b, 0)), count);
	let sum = 0;
	each.forEach((n, k) => {
		const [middle, half] = [(sum + n / 2) / count - 0.5, n / count / 2];
		sum += n;
		for (let i = 0; i < n; i++) {
			const t = roll(i * 3 + k * 211) ** 1.35; // nah am Cover dicht, weiter weg lose
			const across = middle * mix(1, 0.62, smooth(t * 1.6)) + half * (roll(i + k * 57) * 2 - 1) * 0.8 + bell(i + k) * 0.05 * t;
			const wave = Math.sin(t * 6.5 + k * 0.75) * 0.13 * smooth(t * 2) + Math.sin(t * 2.4) * 0.05;
			const [px, py] = narrow ? [(0.5 + across + wave * 0.6) * box.width, height * (0.78 + 0.36 * t + bell(i + 60) * 0.06)]
				: [(flip > 0 ? x + width : x) + flip * (t * (room + 20 + width * 0.16) - width * 0.16 + bell(i + 60) * 26 * (1 - t)), height * (0.47 + across * 0.8 + wave)];
			const side = narrow ? px / box.width : flip > 0 ? 1 - t * 0.9 : t * 0.9; // gespiegelt weiter, wo das Bild aufhört
			const at = (clamp(Math.floor((narrow ? 1 - t * 0.6 : py / height) * 48), 0, 47) * 48 + clamp(Math.floor(side * 48), 0, 47)) * 4;
			let color = [photo[at] / 255, photo[at + 1] / 255, photo[at + 2] / 255];
			const grey = (color[0] + color[1] + color[2]) / 3;
			color = color.map((c) => clamp(grey + (c - grey) * 1.7, 0, 1));
			color = blend(color, WHITE, Math.max(0, 0.5 - Math.max(...color)) + roll(i) * 0.3); // dunkle Bildpunkte wären auf dunklem Grund nicht zu sehen
			put(px, py, thick * mix(3.6, 2, t) * (0.65 + roll(i + 3) * 0.7), tint ? blend(color, tint, 0.5) : color, 0.95, 1 + t * 2, t);
		}
	});
}

// --- Punkte --------------------------------------------------------------------

// Ein Bündel = die Punkte einer Form, Orte zählen ab x, y. Je Punkt: Ziel, Start, Beginn, Dauer, Treiben, Takt, Anfangstempo, Größe vorher
// und nachher, Farbe vorher und nachher. Zeiten zählen ab p.start. Ohne start wartet es unsichtbar, bis sein Element ins Bild kommt.
const WIDTH = 14;
const bundles = new Set();
const seconds = () => performance.now() / 1000;
const visible = ({ y, height }, more = 120) => y < scrollY + innerHeight + more && y + height > scrollY - more;

function tint(p, i, last, color, alpha) {
	const at = (i * WIDTH + 12 + last) * 4;
	for (let k = 0; k < 3; k++) p.b[at + k] = clamp(color[k], 0, 1) * 255;
	p.b[at + 3] = clamp(alpha, 0, 1) * 255;
}
// Punkt i macht sich auf den Weg. a und b = [x, y, Größe, Farbe, Deckkraft, …], a danach mit Tempo, b mit Treiben
function send(p, i, a, b, begin, time) {
	p.d.set([b[0], b[1], a[0], a[1], begin, time, b[5] ?? 0, roll(i + 5 + Math.round(p.y) * 7) * 6.3, a[5] ?? 0, a[6] ?? 0, a[2], b[2]], i * WIDTH);
	tint(p, i, 0, a[3], a[4]);
	tint(p, i, 1, b[3], b[4]);
	p.ends = Math.max(p.ends, begin + time);
}
// Der Weg: läuft mit seinem Anfangstempo los, gleitet lange aus und kommt ohne Ruck zur Ruhe. Aus dem Anfangstempo wird ein Bogen, Punkte
// aus derselben Gegend biegen gleich ab. Wo ein Punkt gerade ist, in der Form für a. Dieselbe Rechnung wie im Shader
function spot(p, i, clock) {
	const { d, b } = p;
	const o = i * WIDTH, at = (o + 12) * 4;
	const time = d[o + 5], t = clamp((clock - d[o + 4]) / time, 0, 1), u = 1 - t;
	const [fx, fy, vx, vy] = [d[o + 2], d[o + 3], d[o + 8], d[o + 9]];
	const [wx, wy] = [d[o] - fx, d[o + 1] - fy];
	const q = 1 - u * u * u * (1 + 3 * t), glow = smooth(t * 1.7);
	const turn = 2.2 * Math.sin(fx * 0.005 + fy * 0.007);
	const [go, bow] = [time * t * u * u * u, time * t * t * u * u * u * turn];
	const [run, veer, near] = [u * u * (1 - 4 * t), t * u * u * (2 - 5 * t) * turn, (12 * t * u * u) / time];
	const [drift, beat] = [d[o + 6] * q, d[o + 7]];
	return [
		fx + wx * q + vx * go - vy * bow + (Math.sin(clock * 0.5 + beat) + 0.6 * Math.sin(clock * 0.31 + beat * 2.3)) * drift * 0.75,
		fy + wy * q + vy * go + vx * bow + (Math.sin(clock * 0.7 + beat * 1.7) + 0.5 * Math.sin(clock * 0.23 + beat * 3.1)) * drift * 0.6,
		mix(d[o + 10], d[o + 11], q),
		[0, 1, 2].map((k) => mix(b[at + k], b[at + 4 + k], glow) / 255),
		mix(b[at + 3], b[at + 7], glow) / 255,
		wx * near + vx * run - vy * veer, wy * near + vy * run + vx * veer,
	];
}
const veil = (speed) => 1 - 0.4 * smooth(speed / 160); // je schneller, desto durchsichtiger
function drop(p) {
	bundles.delete(p);
	quiet(p);
	if (!p.vao) return;
	gl.deleteVertexArray(p.vao);
	gl.deleteBuffer(p.buffer);
	p.vao = null;
}
const away = { x: 0, y: 0, at: -9 }; // wo zuletzt ein Seitenwechsel ausgelöst wurde
// Nicht mehr gebraucht: verblasst an Ort und Stelle. Bei einem Seitenwechsel läuft das als Welle vom Klick nach außen.
function fade(p) {
	const now = seconds();
	p.sand = null; // Sand liegt ab jetzt still
	if (p.start === undefined || !visible(p)) return drop(p);
	const [clock, wave] = [now - p.start, now - away.at < 1.5];
	p.fading = now;
	quiet(p);
	p.ends = 0;
	for (let i = 0; i < p.n; i++) {
		const a = spot(p, i, clock);
		const [dx, dy] = wave ? [a[0] + p.x - away.x, a[1] + p.y - away.y] : [0, 1];
		const far = Math.hypot(dx, dy) || 1;
		const reach = wave ? 14 + roll(i + 9) * 40 : 14;
		// alte Zahlen verschwinden schneller, sonst stünden sie einen Moment lang über den neuen
		send(p, i, a, [a[0] + (dx / far) * reach, a[1] + (dy / far) * reach + 6, a[2] * 0.7, a[3], 0], clock + (wave ? Math.min(0.15, far / 4000) : roll(i) * 0.2), (p.family === "text" ? 0.4 : 0.65) + roll(i + 3) * 0.25);
	}
	load(p);
}

// --- Verteilen -----------------------------------------------------------------

const all = new Map(); // el -> Form
const done = new Set(); // was schon einmal eingeflogen ist, liegt danach gleich an seinem Platz, auch wenn die Seite neu gebaut wird
const unheard = new Set(); // Uhren, deren Zeiger stumm lief, weil der Ton noch nicht an war: sie drehen beim nächsten Mal noch einmal
const near = new Set(); // Formen im Bild oder kurz davor
let per = 1; // so viele Streams ist ein Punkt, überall auf der Seite
// Rund und so klein, dass der Zeitraum nicht mehr als MOST Punkte ergibt. Kalender und Serien reichen über ihn hinaus und dürfen doppelt so voll sein
function measure() {
	const specs = [...document.querySelectorAll(".dots")].map((el) => el.dots);
	const total = (list) => list.reduce((sum, d) => sum + d.n, 0);
	const loads = specs.filter((d) => d.kind === "load").map((d) => ({ n: progress.get(d.name)?.total || 5000 }));
	const need = loads.length ? total(loads) / MOST : Math.max(total(specs.filter((d) => d.kind === "dune")) / MOST, ...specs.map((d) => d.n / MOST / 2));
	const before = per;
	for (per = 1; per < need;) per *= String(per)[0] === "2" ? 2.5 : 2; // 1, 2, 5, 10, 20, 50 …
	const text = `1 dot = ${per === 1 ? "1 stream" : `${per.toLocaleString("en")} streams`}`;
	for (const el of document.querySelectorAll(".per")) if (el.textContent !== text) el.textContent = text;
	return per !== before;
}

// Die Punkte sind Schmuck: Geht darin etwas schief, hören sie auf, und die Seite läuft ohne sie weiter
function safe(work) {
	return (...values) => {
		if (on) try {
			work(...values);
		} catch (err) {
			console.warn("No swarm:", err);
			stop();
		}
	};
}

export function dots(el, spec) {
	if (el && on && spec) {
		el.dots = spec;
		el.classList.add("dots");
	}
	return el;
}

const watch = (margin, seen, threshold) => on && new IntersectionObserver((entries) => {
	for (const entry of entries) if (all.has(entry.target)) seen(all.get(entry.target), entry.isIntersecting, entry);
}, { rootMargin: margin, threshold });
// Schon vor dem Bild werden die Ziele gelegt
const ahead = watch("60% 0px", (shape, yes) => {
	near[yes ? "add" : "delete"](shape);
	if (yes) settle(shape);
});
const enter = watch("0px 0px -12% 0px", (shape, yes, { intersectionRatio, intersectionRect }) => {
	shape.seen = yes && (intersectionRatio >= 0.35 || intersectionRect.height > innerHeight * 0.3);
	const p = shape.points;
	const left = p?.fresh ? p.ends - (seconds() - p.start) : 0;
	if (left > 0 && !visible(p, 0)) p.start -= left; // ungesehen fertig
	if (shape.seen && p?.start && !p.hands && unheard.has(shape.key) && ready()) { // nur der Zeiger noch einmal, die Punkte liegen schon
		p.hands = sweep(shape.el);
		[p.turn, p.rung, p.key] = [seconds(), 0, shape.key];
	}
	if (shape.seen) launch();
}, [0, 0.1, 0.2, 0.35, 0.5]);
const waits = ({ points: p }) => p && p.start === undefined;
let [pace, passed, passedAt, rest] = [0, 0, 0, 0]; // Tempo beim Scrollen in Pixeln je ms
// Einfliegen lassen, was gut zu sehen ist, von oben nach unten versetzt. Wer schnell vorbeiscrollt, löst nichts aus; steht die Seite,
// kommt auch dran, was am unteren Rand nie weit genug ins Bild rückt
function launch(calm) {
	clearTimeout(rest);
	rest = setTimeout(launch, 350, true);
	if (!calm && pace > 1.5) return;
	const list = [...near].filter((s) => waits(s) && (s.points.sand ? visible(s.points, 0) && s.points.y + HIGH - 110 < scrollY + innerHeight : s.seen || (calm === true && visible(s.points, -8))))
		.sort((a, b) => (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1));
	for (const shape of list) { // in einem Abschnitt eins nach dem anderen: Songs von 1 bis 10, Wochentage von Mo bis So
		const group = shape.el.closest("section, .hero") ?? shape.el;
		const wait = clamp((group.next ?? 0) - seconds(), 0, 1);
		begin(shape, wait);
		group.next = seconds() + wait + (shape.points.sand ? 0 : shape.points.height < 90 ? 0.12 : 0.33);
	}
	if (calm === true && !list.length) clearTimeout(rest);
}

function scan() {
	const changed = measure();
	for (const [el, shape] of all) if (!el.isConnected || !el.dots) {
		ahead.unobserve(el);
		enter.unobserve(el);
		all.delete(el);
		near.delete(shape);
		if (!shape.points) continue;
		fade(shape.points);
		const band = shape.points.kind === "load" && document.querySelector(".hero .band"); // beim Wechsel zur Seite rückt der Fluss hoch, die Punkte gleich mit
		if (band) shape.points.y = band.getBoundingClientRect().top + scrollY;
	}
	for (const el of document.querySelectorAll(".dots")) {
		const shape = all.get(el);
		if (shape && (changed || shape.spec !== el.dots)) renew(shape);
		if (shape) continue;
		all.set(el, { el, sticks: Boolean(el.closest(".first")) }); // Platz 1 bleibt beim Scrollen neben seiner Liste stehen
		ahead.observe(el);
		enter.observe(el);
	}
	dress(); // jetzt steht fest, wer hier verglichen wird
}
// Element gewandert: seine Punkte wandern ohne Animation mit. Größe geändert: neu legen
function settle(shape) {
	const p = shape.points;
	const { left, top, bottom, width, height } = shape.el.getBoundingClientRect();
	if (!width) return; // in einem anderen Tab
	if (p) bundles.add(p); // swap() hatte es weggelegt
	if (p?.sand && p.width === width) return void (p.y = bottom + scrollY - HIGH);
	if (!p || Math.abs(width - p.width) > 1 || Math.abs(height - p.height) > 1) return lay(shape);
	[p.x, p.y] = [left, top + scrollY];
}
// Handy: was der Wechsel des Tabs versteckt hat, wird nicht mehr gezeichnet. settle() holt es wieder, wenn es ins Bild kommt
export const swap = safe(() => {
	for (const { el, points } of all.values()) if (points && !el.getClientRects().length) bundles.delete(points);
});
// Neue Farben oder Zahlen
function renew(shape) {
	if ((near.has(shape) || shape.points?.sand) && shape.el.getClientRects().length) return lay(shape);
	if (shape.points) drop(shape.points);
	shape.points = null;
}

const family = (kind) => (/river|load|meet/.test(kind) ? "head" : kind);
// Nachbarn bleiben Nachbarn: beide Seiten spaltenweise geordnet
const order = (list) => list.map((g, i) => [Math.floor(g[0] / 24) * 1e5 + g[1], i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
function lay(shape) {
	const { el, points: own } = shape;
	const { kind } = shape.spec = el.dots;
	if (kind === "load") el.dots.n = progress.get(el.dots.name)?.total || 5000; // bis die Anzahl bekannt ist
	const box = el.getBoundingClientRect();
	if (kind === "dune") return pour(shape, box);
	if (kind !== "load") {
		const part = el.closest("section, .hero");
		shape.key = `${location.hash} ${kind} ${part?.id} ${part && [...part.querySelectorAll(".dots")].indexOf(el)}`;
		shape.begun ||= done.has(shape.key);
	}
	if (!(el.dots.n > 0) || !box.width || (/river|load/.test(kind) && !el.shape)) return;
	goals = [];
	forms[kind](el.dots, kind === "meet" ? el.dots.n * (lite ? 300 : 700) : Math.max(1, Math.round(el.dots.n / per)), box, el, shape);
	const n = goals.length;
	const d = new Float32Array(n * WIDTH);
	const p = shape.points = { n, d, b: new Uint8Array(d.buffer), x: box.left, y: box.top + scrollY, width: box.width, height: box.height, ends: 0, kind, family: family(kind) };
	bundles.add(p);

	// Was hier eben noch lag, wandert zu den neuen Zielen: eigene Punkte oder die eines Vorgängers an derselben Stelle
	const now = seconds();
	if (own) fade(own);
	let old = bundles.has(own) ? own : null;
	const way = (o) => Math.hypot(o.x - p.x, o.y - p.y);
	if (!own && visible(p, 0)) {
		const near = [...bundles].filter((o) => now - o.fading < 0.7 && o.family === p.family && way(o) < 500).sort((a, b) => way(a) - way(b) || b.fading - a.fading);
		old = near[0] ?? null;
		if (p.family === "head") for (const o of near) [o.x, o.y] = [p.x, p.y]; // Reste eines Kopfes nicht an der alten Stelle verblassen lassen
	}
	const same = old && old === own && old.n === n;
	if (old) {
		const clock = now - old.start;
		[old.x, old.y] = [p.x, p.y]; // rückt der Nachfolger woanders hin, rücken die Punkte mit, statt über fremden Text zu ziehen
		const from = Array.from({ length: old.n }, (_, i) => spot(old, i, clock));
		// Beim Laden läuft die Zeit von heute zurück, auf der Seite von früher bis heute: Der Fluss schwenkt einmal herum
		const turned = old.kind === "load" && kind === "river";
		const [mine, theirs] = same ? [] : [order(goals), order(turned ? from.map(([x, y]) => [old.width - x, y]) : from)];
		let used = 0;
		for (let k = 0; k < n; k++) {
			const [i, j] = same ? [k, k] : [mine[k], theirs[Math.floor((k * old.n) / n)]];
			const a = from[j];
			const far = Math.hypot(a[0] - goals[i][0], a[1] - goals[i][1]);
			if (far > 420 && !turned) { bloom(p, i, goals[i], roll(i + 13) * 0.6); continue; }
			const time = turned ? 2.3 + roll(i + 31) * 0.6 : clamp(far / 150, 1.2, 2.8);
			// ein wenig quer los, damit niemand schnurgerade zieht: beim Schwenk oben und unten herum
			const aside = (turned ? (a[1] < p.height / 2 ? 1.6 : -1.6) : 0.5) / time;
			a[5] += (goals[i][1] - a[1]) * aside;
			a[6] -= (goals[i][0] - a[0]) * aside;
			send(p, i, a, goals[i], roll(i + 13) * (turned ? 0.45 : 0.3), time);
			used += old.d[j * WIDTH + 10] > 0;
			old.d[j * WIDTH + 10] = old.d[j * WIDTH + 11] = 0;
		}
		if (used === old.n) drop(old);
		else load(old);
		p.start = now;
	} else if (shape.begun) {
		goals.forEach((g, i) => send(p, i, g.slice(0, 5), g, -9, 1));
		p.start = now;
	} else {
		p.goals = goals;
		if (kind === "ring") p.hands = sweep(el);
	}
	if (!p.goals) load(p);
	if (old) shape.begun = true;
	else if (!p.start) launch();
}
// --- Zum ersten Mal da ----------------------------------------------------------

const LEAD = 1.2; // so lange fliegt der erste Schwarm, bis er landet
const TURN = 1.5; // Sekunden für den Umlauf des Zeigers
const CROWD = small ? 85 : 215; // so viele Punkte sind höchstens zugleich in Schwärmen unterwegs, dazu ein paar, damit kein Stück leer ausgeht
let air = []; // Schwärme unterwegs: [Abflug, Landung, Punkte, Bündel, Zeile oder Balken]
// Wie viele noch dazu dürfen. Große Formen lassen einander und den Zeilen etwas Luft übrig
const room = (from, to, p, single) => {
	const flying = (list) => list.reduce((sum, [a, b, n]) => sum + (a < to && b > from ? n : 0), 0);
	const big = air.filter((one) => !one[4]);
	return Math.floor(Math.min(CROWD - flying(air), single ? CROWD : Math.min(CROWD * 0.6 - flying(big), CROWD * 0.45 - flying(big.filter((one) => one[3] === p)))));
};

// Der Zeiger läuft schnell los und langsam aus: einmal ganz herum und weiter bis zu seinem Platz (hand, 0 bis 1).
// Liefert, wann er an der Stelle part vorbeikommt
const passes = (part, hand = 0) => 1 - (1 - part / (1 + hand)) ** (1 / 1.4);
function sweep(el) {
	return [...el.querySelectorAll(".hand")].map((hand, i) => {
		const at = el.dots.rings[i].hand;
		const run = hand.animate(Array.from({ length: 41 }, (_, k) => ({ transform: `rotate(${((1 - (1 - k / 40) ** 1.4) * (1 + at) - at) * 360}deg)` })), { duration: TURN * 1000, fill: "both" });
		run.pause(); // wartet bei 0 Uhr, das Tempo gibt draw() vor
		return run;
	});
}
function quiet(p) {
	p.hands?.forEach((run) => run.cancel());
	p.hands = null;
}
// Ein Punkt wächst an Ort und Stelle
const bloom = (p, i, goal, begin) => send(p, i, [goal[0], goal[1], 0, goal[3], 0], goal, begin, 0.83 + roll(i + 31) * 0.5);

// Wenige Schwärme gleiten der Reihe nach vom Seitenrand herein. Alle übrigen Punkte lösen sich einzeln aus ihnen: Jeder wächst aus einem
// anderen heraus, der schon unterwegs oder gelandet ist, übernimmt dessen Tempo und zieht zu seinem eigenen Platz. So wird der Schwarm
// auf dem Weg dichter, ohne dass irgendwo etwas aufspringt.
function arrive(p, wait) {
	const { goals } = p;
	p.goals = null;
	p.fresh = true;
	if (p.kind === "load") return goals.forEach((g, i) => bloom(p, i, g, roll(i + 13) * 0.8));
	const now = seconds() + wait;
	air = air.filter(([, end]) => end > seconds());
	const view = root.clientWidth;
	const single = p.kind === "row" || p.height < 40; // Zeile oder Balken: ein kleiner Schwarm von der näheren Seite
	const turn = goals.map((g) => g[6] ?? clamp(g[0] / p.width, 0, 1));
	const list = [...goals.keys()].sort((a, b) => turn[a] - turn[b]);
	const span = p.hands ? TURN : single ? 0.33 : clamp(list.length / 1800, 0.33, 0.92);
	const flocks = single ? 1 : clamp(Math.ceil(list.length / 110), 1, small ? 4 : 7);
	const crew = []; // woraus sich neue lösen können, dem Beginn nach
	const ready = (i) => p.d[i * WIDTH + 4] + p.d[i * WIDTH + 5] * 0.4; // vorher wäre er noch zu nah am Rand
	let [able, newest] = [0, []];
	for (let f = 0; f < flocks; f++) {
		const part = list.slice(Math.round((f * list.length) / flocks), Math.round(((f + 1) * list.length) / flocks));
		if (!part.length) continue;
		const [first, last] = [LEAD + span * turn[part[0]], LEAD + span * turn[part.at(-1)]];
		const want = Math.min(Math.ceil(part.length / 2), Math.round((small ? 10 : 17) * (single ? 0.6 : 1) * (0.8 + Math.random() * 0.6)));
		const count = clamp(room(now + first - LEAD, now + last, p, single), Math.min(want, 5), want);
		const lead = new Set(Array.from({ length: count }, (_, k) => part[Math.floor(((k + 0.5) * part.length) / count)]));
		air.push([now + first - LEAD, now + last, count, p, single]);
		const [x, y] = [0, 1].map((k) => [...lead].reduce((sum, i) => sum + goals[i][k], 0) / count);
		const middle = single ? p.x + p.width / 2 : p.x + x;
		const left = single || Math.abs(middle - view / 2) > view * 0.12 ? middle < view / 2 : Math.random() < 0.5;
		const from = [(left ? -50 : view + 50) - p.x, clamp(p.y + y + (Math.random() - 0.5) * (single ? 160 : 620), scrollY + 60, scrollY + innerHeight - 30) - p.y];
		const time = clamp(1.08 + Math.hypot(x - from[0], y - from[1]) / 3840, 1.16, 1.46);
		const bend = (Math.random() < 0.5 ? -1 : 1) * (0.15 + Math.random() * (single ? 0.2 : 0.5)); // gemeinsam etwas schräg los: ein Bogen
		const [ahead, across] = [(Math.cos(bend) * 2) / time, (Math.sin(bend) * 2) / time];
		for (const i of lead) {
			const g = goals[i];
			const start = [from[0] + bell(i + 40) * 26, from[1] + bell(i + 60) * 22];
			const [wx, wy] = [g[0] - start[0], g[1] - start[1]];
			send(p, i, [...start, Math.min(g[2], 5), g[3], g[4], wx * ahead - wy * across, wx * across + wy * ahead], g, Math.max(0, LEAD + span * turn[i] - time) + roll(i + 14) * 0.1, time);
		}
		crew.push(...lead);
		newest = [...lead];
		const rest = part.filter((i) => !lead.has(i)).map((i) => [LEAD + span * turn[i] - 0.62 + roll(i + 14) * 0.79, i]).sort((a, b) => a[0] - b[0]);
		for (const [due, i] of rest) {
			let [best, close] = [-1, Infinity];
			while (able < crew.length && ready(crew[able]) <= due) able++;
			for (const k of able ? crew.slice(Math.max(0, able - 90), able) : newest) {
				const far = (goals[k][0] - goals[i][0]) ** 2 + (goals[k][1] - goals[i][1]) ** 2;
				if (far < close) [best, close] = [k, far];
			}
			if (close > 150 ** 2) bloom(p, i, goals[i], due); // von so weit her sähe es aus wie weggewischt
			else {
				const begin = Math.max(due, ready(best));
				const [x, y, , , , vx, vy] = spot(p, best, begin);
				send(p, i, [x, y, 0, goals[i][3], 0, vx, vy], goals[i], begin, 0.83 + roll(i + 31) * 0.42);
				crew.push(i);
			}
		}
	}
}
// Der Sand am Ende der Seite. Er bleibt liegen, wie man ihn hinterlässt, bis andere Zahlen kommen
const HIGH = 900; // so hoch fliegt er höchstens sichtbar
function pour(shape, box) {
	const { el, points: own } = shape;
	const { parts } = el.dots;
	const values = parts.flatMap((part) => part.values); // jede Person hat ihren Haufen, alle nebeneinander
	const each = parts.map(({ n }) => Math.max(1, Math.round(n / per)));
	const count = each.reduce((a, b) => a + b);
	const kept = own?.sand && own.n === count && String(own.sand.weights) === String(values);
	const tones = parts.flatMap(({ tone }, k) => Array(each[k]).fill(tone ? [toneOf(el, tone), WHITE] : [toneOf(el), toneOf(el, "accent")]));
	const place = { x: box.left, y: box.bottom + scrollY - HIGH, width: box.width, height: HIGH };
	const d = kept ? own.d : new Float32Array(count * WIDTH);
	const p = shape.points = kept ? Object.assign(own, place) : { n: count, d, b: new Uint8Array(d.buffer), ...place, ends: -1, family: "dune" };
	if (!kept || own.sand.width !== box.width) p.sand = heap(box.width, HIGH, values, count, clamp(Math.sqrt((box.width * 75) / count), 3, 12), kept ? own.sand : null); // der Haufen ist immer etwa gleich groß
	if (own && !kept) fade(own);
	bundles.add(p);
	for (let i = 0; i < count; i++) {
		const size = p.sand.grain * (0.75 + roll(i) * 0.5);
		const color = blend(blend(...tones[i], roll(i + 3) * (parts[0].tone ? 0.3 : 1)), WHITE, roll(i + 5) ** 2 * 0.25);
		send(p, i, [0, 0, size, color, 0.7], [0, 0, size, color, 0.7], -9, 1);
	}
	p.ends = -1;
	p.stirred = true;
	grains(p);
	if (p.start === undefined) launch();
}
function grains(p) {
	const { x, y, state } = p.sand;
	for (let i = 0, o = 0; i < p.n; i++, o += WIDTH) {
		p.d[o] = p.d[o + 2] = x[i];
		p.d[o + 1] = p.d[o + 3] = y[i];
		const k = (o + 12) * 4 + 3; // in der Luft durchsichtiger
		p.b[k] = p.b[k + 4] += ((state[i] ? 230 : 178) - p.b[k]) * 0.15;
	}
	load(p);
}
const sandy = () => { for (const p of bundles) if (p.sand && p.start !== undefined && visible(p, 0)) return p; };
// Los, nach wait Sekunden
function begin(shape, wait) {
	const p = shape.points;
	p.start = seconds() + wait;
	if (p.goals) {
		arrive(p, wait);
		if (p.hands) [p.turn, p.rung, p.key] = [p.start + LEAD, 0, shape.key]; // klingt in draw()
		else if (p.kind !== "load") cue("dot", wait + 0.75 * LEAD); // erst, wenn die ersten ankommen
		load(p);
	}
	if (shape.key) done.add(shape.key);
	shape.begun = true;
}
// --- Bewegung ------------------------------------------------------------------

const mouse = { x: -999, y: -999, at: 0 }; // im Bildschirm

// --- Kicken: Was der Zeiger trifft, segelt schwerelos davon, fängt sich und kehrt im Bogen heim --------------

// hit(x, y) in der Seite liefert das Tempo, das ein Punkt dort bekommt, sonst nichts. box = Bereich, in dem das sein kann
function strike([left, top, right, bottom], hit) {
	const now = seconds();
	let struck = false;
	for (const p of bundles) {
		if (p.start === undefined || p.sand || p.mass || p.fading || p.x - 400 > right || p.x + p.width + 400 < left || p.y - 400 > bottom || p.y + p.height + 400 < top) continue;
		const clock = now - p.start;
		let [from, to] = [p.n, 0];
		for (let i = 0, o = 0; i < p.n; i++, o += WIDTH) {
			if (clock < p.d[o + 4]) continue; // noch nicht da
			const calm = clock > p.d[o + 4] + p.d[o + 5];
			const a = calm ? [p.d[o], p.d[o + 1]] : spot(p, i, clock);
			const speed = hit(a[0] + p.x, a[1] + p.y);
			if (!speed) continue;
			const [x, y, size, color, alpha, vx, vy] = calm ? spot(p, i, clock) : a;
			p.d.set([x, y, clock, 1.5 + Math.sin(x * 0.02 + y * 0.03) * 0.2 + Math.random() * 0.4], o + 2);
			p.d.set([vx * 0.4 + speed[0], vy * 0.4 + speed[1], size], o + 8);
			tint(p, i, 0, color, alpha);
			p.ends = Math.max(p.ends, clock + p.d[o + 5]);
			[from, to] = [Math.min(from, i), i + 1];
		}
		if (to) load(p, from, to);
		struck ||= to > 0;
	}
	if (struck) tap("kick");
}
const kick = (ax, ay, bx, by, time) => {
	const [dx, dy] = [bx - ax, by - ay];
	const long = Math.hypot(dx, dy);
	const speed = Math.min(1500, long / time);
	if (speed < 40) return;
	const reach = reachOf(speed);
	strike([Math.min(ax, bx) - reach, Math.min(ay, by) - reach, Math.max(ax, bx) + reach, Math.max(ay, by) + reach], (x, y) => {
		const part = clamp(((x - ax) * dx + (y - ay) * dy) / (long * long), 0, 1);
		const [ox, oy] = [x - ax - dx * part, y - ay - dy * part];
		const far = Math.hypot(ox, oy);
		if (far >= reach) return;
		// in die Richtung des Zeigers, am Rand der Bahn auch zur Seite weg
		const power = speed * (1 - far / reach) ** 0.7 * (0.35 + Math.random() * 0.45);
		return [(dx / long + (ox / reach) * 0.8 + (Math.random() - 0.5) * 0.35) * power, (dy / long + (oy / reach) * 0.8 + (Math.random() - 0.5) * 0.35) * power];
	});
};

// --- Begleitschwarm ---------------------------------------------------------------

const buddies = { n: small ? 170 : 460, x: 0, y: 0, width: 0, height: Infinity, ends: -1, start: 0, mass: mass(small ? 170 : 460, small ? 36 : 78) };
function gather() {
	buddies.d = new Float32Array(buddies.n * WIDTH);
	buddies.b = new Uint8Array(buddies.d.buffer);
	bundles.add(buddies);
	dress();
}
// Farben der Seite, im Vergleich die der beiden
function dress() {
	const parts = [...document.querySelectorAll("footer, #dune")].find((el) => el.dots)?.dots.parts;
	const colors = parts?.[0].tone ? parts.map(({ tone }) => toneOf(root, tone)) : [toneOf(root), toneOf(root, "accent")];
	for (let i = 0; i < buddies.n; i++) {
		const color = blend(colors[i % colors.length], WHITE, 0.1 + roll(i + 9) * 0.35);
		const alpha = 0.38 + roll(i + 4) * 0.22;
		send(buddies, i, [0, 0, 2, color, alpha, 1, 0], [0, 0, 2, color, alpha], 1e9, 1); // Beginn in ferner Zukunft: So zeigt der Shader Ort und Richtung des Starts
	}
	buddies.ends = -1;
}
function herd(dt) {
	const { d, n, mass: { x, y, vx, vy, deep } } = buddies;
	buddies.mass.step(dt, { width: root.clientWidth, height: innerHeight, scroll: scrollY, mouse });
	if (performance.now() - mouse.at < 100 && x.some((px, i) => Math.hypot(px - mouse.x, y[i] - scrollY - mouse.y) < 90)) tap("swarm"); // der Zeiger fährt in den Schwarm
	// je schneller der sichtbare Teil fliegt, desto deutlicher rauscht er
	const fast = x.reduce((sum, px, i) => sum + (px > 0 && px < root.clientWidth && y[i] > scrollY && y[i] < scrollY + innerHeight ? Math.hypot(vx[i], vy[i]) : 0), 0) / n;
	wind(clamp((fast - 150) / 900, 0, 1));
	for (let i = 0, o = 0; i < n; i++, o += WIDTH) {
		d[o + 2] = x[i];
		d[o + 3] = y[i];
		d[o + 8] = vx[i];
		d[o + 9] = vy[i];
		d[o + 10] = (small ? 1.9 : 2.3) + deep[i] * 0.8; // vorn größer als hinten
	}
	load(buddies);
}

const ring = { x: 0, y: 0, at: -9, size: 0, life: 1 }; // eine flache Welle, die durch die Punkte läuft
const ripple = (x, y, size, life) => Object.assign(ring, { x, y, at: seconds(), size, life });
let last = 0;
// Als Letztes im Bild an der Reihe: Dann hat das weiche Mausrad (glatt.js) die Seite schon verschoben, und die Punkte am mitlaufenden Cover
// hängen kein Bild hinterher
const queue = new MessageChannel();
const next = () => on && requestAnimationFrame(turn);
queue.port1.onmessage = next;
let busy = true;
const turn = safe((now) => frame(now));
function frame(now) {
	// zieht nur der Begleitschwarm, reichen weniger Bilder
	if (busy || now - passedAt < 200) queue.port2.postMessage(0);
	else setTimeout(next, small ? 26 : 14);
	let moved = false;
	for (const { el, sticks, points: p } of near) if (sticks && p) {
		const y = el.getBoundingClientRect().top + scrollY;
		moved ||= Math.abs(y - p.y) > 0.5;
		p.y = y;
	}
	if (!moved && now - last < (small ? 14 : 9)) return; // schneller kostet nur Strom
	const dt = clamp((now - last) / 1000, 0.001, 0.05);
	last = now;
	const ground = sandy();
	if (ground?.stirred) {
		ground.stirred = ground.sand.step(dt);
		grains(ground);
		const hits = ground.sand.landed(); // Klang erst beim Aufschlag, je mehr zugleich, desto kräftiger
		if (hits > 2 && Math.random() < 0.6) tap("grain", 1, Math.min(1, 0.3 + hits / 30));
	}
	herd(dt);
	busy = draw() || ground?.stirred || seconds() - ring.at < ring.life;
}

// --- Zeichnen ------------------------------------------------------------------

let [margin, wide, tall, ratio, shown] = [0, 0, 0, 1, 0];
let uniforms, corners;

function build() {
	const make = (type, text) => {
		const shader = gl.createShader(type);
		gl.shaderSource(shader, `#version 300 es\n${text}`);
		gl.compileShader(shader);
		return shader;
	};
	const program = gl.createProgram();
	gl.attachShader(program, make(gl.VERTEX_SHADER, `
		layout(location=0) in vec2 corner; layout(location=1) in vec4 path; layout(location=2) in vec4 time; layout(location=3) in vec4 lean; layout(location=4) in vec4 before; layout(location=5) in vec4 after;
		uniform vec2 view; uniform vec2 home; uniform float clock; uniform vec2 body; uniform vec4 ring;
		out vec2 q; out float h; out float r; out vec4 c;
		vec2 roam(float d, float b) {
			return vec2((sin(clock * .5 + b) + .6 * sin(clock * .31 + b * 2.3)) * .75, (sin(clock * .7 + b * 1.7) + .5 * sin(clock * .23 + b * 3.1)) * .6) * d;
		}
		void main() {
			float t = clamp((clock - time.x) / time.y, 0., 1.), u = 1. - t, p = 1. - u * u * u * (1. + 3. * t);
			vec2 way = path.xy - path.zw, side = vec2(-lean.y, lean.x) * 2.2 * sin(path.z * .005 + path.w * .007);
			vec2 at = home + path.zw + way * p + (lean.xy + side * t) * time.y * t * u * u * u + roam(time.z, time.w) * p;
			vec2 off = at - ring.xy;
			float far = length(off);
			at += off / (far + 1.) * exp(-pow((far - ring.z) / 90., 2.)) * ring.w;
			vec2 speed = way * 12. * t * u * u / time.y + lean.xy * u * u * (1. - 4. * t) + side * t * u * u * (2. - 5. * t);
			float v = length(speed);
			vec2 d = v > 1. ? speed / v : vec2(1, 0);
			h = min(v * body.x, body.y); r = mix(lean.z, lean.w, p) * .5; c = mix(before, after, smoothstep(0., 1., t * 1.7)); c.a *= 1. - .4 * smoothstep(0., 160., v);
			q = corner * vec2(h + r + 1., r + 1.);
			vec2 s = (at + d * q.x + vec2(-d.y, d.x) * q.y) / view * 2. - 1.;
			gl_Position = r < .1 ? vec4(2, 2, 0, 1) : vec4(s.x, -s.y, 0, 1);
		}`));
	gl.attachShader(program, make(gl.FRAGMENT_SHADER, `
		precision mediump float;
		uniform float ratio; in vec2 q; in float h; in float r; in vec4 c; out vec4 color;
		void main() {
			float a = clamp(.5 + (r - length(vec2(max(abs(q.x) - h, 0.), q.y))) / (1. / ratio + r * .3), 0., 1.) * c.a;
			color = vec4(c.rgb * a, a);
		}`));
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
	gl.useProgram(program);
	uniforms = Object.fromEntries(["view", "home", "clock", "body", "ring", "ratio"].map((name) => [name, gl.getUniformLocation(program, name)]));
	corners = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, corners);
	gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
	gl.enable(gl.BLEND);
	gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
}
// Bündel auf die Grafikkarte. Nur nötig, wenn sich Wege ändern
function load(p, from = 0, to = 0) {
	if (!gl) return;
	if (to) {
		gl.bindBuffer(gl.ARRAY_BUFFER, p.buffer);
		return gl.bufferSubData(gl.ARRAY_BUFFER, from * WIDTH * 4, p.d, from * WIDTH, (to - from) * WIDTH);
	}
	if (!p.vao) {
		p.vao = gl.createVertexArray();
		p.buffer = gl.createBuffer();
		gl.bindVertexArray(p.vao);
		gl.bindBuffer(gl.ARRAY_BUFFER, corners);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, p.buffer);
		for (const place of [1, 2, 3, 4, 5]) {
			gl.enableVertexAttribArray(place);
			gl.vertexAttribPointer(place, 4, place < 4 ? gl.FLOAT : gl.UNSIGNED_BYTE, place > 3, WIDTH * 4, place < 4 ? (place - 1) * 16 : 32 + place * 4);
			gl.vertexAttribDivisor(place, 1);
		}
	}
	gl.bindBuffer(gl.ARRAY_BUFFER, p.buffer);
	gl.bufferData(gl.ARRAY_BUFFER, p.d, gl.DYNAMIC_DRAW);
}
function resize() {
	const [w, h] = [root.clientWidth, innerHeight];
	if (w === wide && h * 1.8 <= tall && tall <= h * 2.6 && ratio === Math.min(2, devicePixelRatio || 1)) return; // die Adressleiste am Handy ändert nur die Höhe
	ratio = Math.min(2, devicePixelRatio || 1);
	margin = Math.round(h * 0.5);
	[wide, tall] = [w, h + 2 * margin];
	Object.assign(canvas, { width: wide * ratio, height: tall * ratio });
	canvas.style.width = `${wide}px`;
	canvas.style.height = `${tall}px`;
	if (gl) {
		gl.viewport(0, 0, canvas.width, canvas.height);
		gl.uniform2f(uniforms.view, wide, tall);
		gl.uniform1f(uniforms.ratio, ratio);
	}
	shown = -1e9;
	draw();
}
// Die Leinwand liegt in der Seite und ist höher als der Bildschirm: Beim Scrollen wandert sie von selbst mit, die Punkte kleben an ihren
// Elementen und nichts muss neu gezeichnet werden. Erst wenn der Rand naht, rückt sie nach.
function draw() {
	if (Math.abs(scrollY - margin - shown) > margin * 0.5) {
		shown = scrollY - margin;
		canvas.style.transform = `translateY(${shown}px)`;
	}
	const now = seconds();
	let flying = false;
	if (gl) {
		const age = clamp((now - ring.at) / ring.life, 0, 1);
		gl.clear(gl.COLOR_BUFFER_BIT);
		gl.uniform4f(uniforms.ring, ring.x, ring.y - shown, age * ring.life * 560, ring.size * smooth(age * 4) * (1 - age) ** 1.5);
	} else {
		flat.setTransform(ratio, 0, 0, ratio, 0, 0);
		flat.clearRect(0, 0, wide, tall);
	}
	for (const p of bundles) {
		const clock = now - p.start;
		if (p.fading && clock > p.ends) drop(p);
		if (p.hands && clock > 0) {
			const part = clamp((now - p.turn) / TURN, 0, 1);
			for (const run of p.hands) run.currentTime = part * TURN * 1000;
			const rung = Math.floor((1 - (1 - part) ** 1.4) * SCALE.length); // gleiche Winkel, also erst schnell, dann langsam
			if (rung > p.rung) {
				p.rung = rung;
				if (visible(p, 0)) unheard[chime(rung - 1) ? "delete" : "add"](p.key);
			}
			flying = true;
			if (part === 1) quiet(p);
		}
		if (p.start === undefined || p.y - shown > tall + 60 || p.y + p.height - shown < -60 || !bundles.has(p)) continue;
		flying ||= clock < p.ends;
		if (!gl) { sketch(p, clock); continue; }
		gl.uniform2f(uniforms.home, p.x, p.y - shown);
		gl.uniform1f(uniforms.clock, clock);
		gl.uniform2f(uniforms.body, ...(p.mass ? [0.008, 2.4] : [0.004, 1.8]));
		gl.bindVertexArray(p.vao);
		gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, p.n);
	}
	return flying;
}
// Ohne WebGL: dieselben Wege, ohne Welle
function sketch(p, clock) {
	for (let i = 0; i < p.n; i++) {
		const [x, y, size, color, alpha, vx, vy] = spot(p, i, clock);
		flat.fillStyle = `rgb(${color.map((c) => Math.round(c * 255)).join(" ")} / ${alpha * veil(Math.hypot(vx, vy))})`;
		flat.beginPath();
		flat.arc(p.x + x, p.y - shown + y, size / 2, 0, 7);
		flat.fill();
	}
}

// --- Von außen -----------------------------------------------------------------

const soon = new Set();
const later = (shape) => {
	if (!soon.size) requestAnimationFrame(() => {
		const list = [...soon];
		soon.clear();
		if (on) for (const s of list) if (all.get(s.el) === s) renew(s);
	});
	soon.add(shape);
};
// Die Namen im Fluss stehen im Bild und damit unter den Punkten. Darum liegen sie noch einmal darüber
const names = new WeakMap(); // Bild -> Leinwand
function lift(el) {
	const top = names.get(el) ?? Object.assign(document.createElement("canvas"), { className: "names", ariaHidden: "true" });
	names.set(el, top);
	if (top.previousSibling !== el) el.after(top);
	Object.assign(top, { width: el.width, height: el.height });
	Object.assign(top.style, { left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.clientWidth}px`, height: `${el.clientHeight}px` });
	const c = top.getContext("2d");
	c.scale(el.width / el.clientWidth, el.width / el.clientWidth);
	if (el.shape && !el.shape.photo) write(c, el.shape);
}
// Das Bild eines Kopfes ist neu gezeichnet
export function touch(el) {
	if (on) lift(el);
	if (all.has(el)) later(all.get(el));
}
// Die Seite hat neue Farben
export function recolor() {
	for (const shape of all.values()) later(shape);
	if (on) dress();
}
// Eine kleine Welle durch das Bild
export const stir = safe((el) => {
	const { left, top, width, height } = el.getBoundingClientRect();
	ripple(left + width * (0.2 + 0.6 * Math.random()), top + scrollY + height / 2, 12, 1.4);
});
const pressed = { x: 0, y: 0, at: -9 };
// Die Seite wechselt: Vom Klick aus läuft eine weiche Welle, dahinter verblasst das Alte
export const burst = safe(() => {
	const clicked = seconds() - pressed.at < 0.9;
	Object.assign(away, { x: clicked ? pressed.x : innerWidth / 2, y: clicked ? pressed.y : scrollY + innerHeight / 2, at: seconds() });
	ripple(away.x, away.y, 16, 1.5);
});
// Nach dem Wechsel steht die Seite woanders: die Punkte bleiben, wo sie auf dem Bildschirm waren
export const carry = safe((by) => {
	if (!by) return;
	for (const p of bundles) if (!p.mass) p.y += by;
	buddies.mass.shift(by);
	away.y += by;
	ring.y += by;
});

const progress = new Map(); // Name -> {n, total}
// Fortschritt beim Laden: neu Geladenes sinkt als Punkte in den Fluss
export const loading = safe((name, n, total) => {
	const before = progress.get(name);
	progress.set(name, { n, total });
	if (before?.total !== total) { // jetzt steht fest, wie viele Punkte es werden
		measure();
		for (const shape of all.values()) if (shape.el.dots.kind === "load" && shape.points) lay(shape);
		return;
	}
	for (const [el, shape] of all) {
		const { points: p, home } = shape;
		if (el.dots.kind !== "load" || el.dots.name !== name || !p) continue;
		if (p.start === undefined) continue; // holt es nach, sobald es zu sehen ist
		const until = Math.min(home.length, Math.round((n / total) * home.length));
		const clock = seconds() - p.start;
		for (let i = shape.landed; i < until; i++) {
			const { x, y, size, color } = home[i];
			send(p, i, spot(p, i, clock), [x, y, size, color, REST, 2.5], clock + Math.random() * 0.4, 1.4 + Math.random() * 1.2);
		}
		if (until > shape.landed) load(p, shape.landed, until);
		shape.landed = Math.max(shape.landed, until);
	}
});

function stop() {
	on = false;
	root.classList.remove("swarm");
	layer?.remove();
	ahead?.disconnect();
	enter?.disconnect();
	near.clear();
	for (const p of bundles) quiet(p); // der Zeiger der Uhr steht sonst mitten in seiner Runde
}

let layer;
if (on) try {
	if (gl) build();
	layer = Object.assign(document.createElement("div"), { id: "swarm" });
	layer.append(canvas);
	document.body.prepend(layer);
	root.classList.add("swarm");
	resize();
	canvas.addEventListener("webglcontextlost", stop);
	matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", ({ matches }) => matches && stop());
	gather();
	const main = document.getElementById("main");
	const follow = () => {
		if (!on) return;
		for (const shape of near) settle(shape);
	};
	new MutationObserver(safe(() => scan())).observe(main, { childList: true, subtree: true });
	const sizes = new ResizeObserver(follow);
	sizes.observe(main);
	for (const el of document.querySelectorAll("footer, #dune")) sizes.observe(el);
	addEventListener("resize", () => { if (on) { resize(); follow(); } });
	addEventListener("scroll", () => {
		if (!on) return;
		const now = performance.now();
		pace = mix(Math.abs(scrollY - passed) / Math.max(4, now - passedAt), pace, now - passedAt > 200 ? 0 : 0.7);
		[passed, passedAt] = [scrollY, now];
		launch();
	}, { passive: true });
	const point = (x, y) => { // nur wer sich bewegt, stößt etwas an, nicht wer mit ruhender Maus scrollt
		const now = performance.now();
		const [dx, dy, time] = [x - mouse.x, y - mouse.y, Math.max(0.004, (now - mouse.at) / 1000)];
		const path = [mouse.x, mouse.y + scrollY, x, y + scrollY, time];
		Object.assign(mouse, { x, y, at: now });
		if ((!dx && !dy) || time > 0.12 || path[0] < 0) return;
		const ground = sandy();
		if (ground && y + scrollY > ground.y + HIGH - 420) {
			ground.sand.sweep(path[0] - ground.x, path[1] - ground.y, path[2] - ground.x, path[3] - ground.y, time);
			ground.stirred = true;
		}
		kick(...path);
	};
	addEventListener("pointermove", (e) => point(e.clientX, e.clientY), { passive: true });
	addEventListener("pointerdown", (e) => {
		Object.assign(pressed, { x: e.clientX, y: e.clientY + scrollY, at: seconds() });
		ripple(pressed.x, pressed.y, 7, 0.9);
		Object.assign(mouse, { x: e.clientX, y: e.clientY, at: performance.now() }); // ein Finger springt sonst vom letzten Ort herüber
		if (e.target.closest?.("a, button, summary, select, input, [role=option]")) return;
		strike([pressed.x - 62, pressed.y - 62, pressed.x + 62, pressed.y + 62], (x, y) => {
			const far = Math.hypot(x - pressed.x, y - pressed.y) || 1;
			const power = (250 + Math.random() * 450) * (1 - far / 80);
			return far < 62 && [((x - pressed.x) / far) * power, ((y - pressed.y) / far) * power];
		});
		const ground = sandy();
		if (!ground) return;
		ground.sand.tap(pressed.x - ground.x, pressed.y - ground.y);
		ground.stirred = true;
	}, { passive: true });
	addEventListener("keydown", (e) => { if (e.key === "Enter") pressed.at = -9; });
	addEventListener("pointerout", (e) => { if (!e.relatedTarget || e.pointerType === "touch") mouse.x = mouse.y = -999; }); // Fenster verlassen oder Finger weg: niemand mehr, vor dem man flieht
	document.fonts.ready.then(recolor);
	requestAnimationFrame(turn);
} catch (err) {
	console.warn("No swarm:", err);
	stop();
}
