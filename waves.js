// Bilder aus dem Hörverlauf: der Fluss (viele Songs übereinander, je breiter, desto öfter gehört) und das Ersatz-Cover
// (Name und Verlauf auf einer Farbe). colors = [dunkel, kräftig, hell]
import { contrast, css, rgb } from "./art.js?v=29";

const FONT = 'Gabarito, "Segoe UI", system-ui, sans-serif';
const sum = (list) => list.reduce((a, b) => a + b, 0);

// Streams je Eintrag von range. series darf feiner sein (Tage, range in Monaten).
export function history(series, range) {
	const length = range[0]?.length;
	const found = {};
	for (const [bucket, n] of Object.entries(series ?? {})) found[bucket.slice(0, length)] = (found[bucket.slice(0, length)] ?? 0) + n;
	return range.map((b) => found[b] ?? 0);
}

// Erste Stelle, an der nennenswert gehört wurde (2 % des Höchsten), mit einem Schritt Anlauf
export function firstOf(totals) {
	const limit = Math.max(...totals) * 0.02;
	return Math.max(0, totals.findIndex((n) => n > limit) - 1);
}

// Ab wann regelmäßig gehört wurde: der erste von drei Monaten in Folge mit je mindestens 10 % des drittstärksten
// (so verschieben ein, zwei extreme Monate nichts). Gibt es das nicht, der erste Monat mit Streams.
export function steadyFrom(totals) {
	const limit = Math.max(1, ([...totals].sort((a, b) => b - a)[2] ?? 0) * 0.1);
	const start = totals.findIndex((_, i) => i + 3 <= totals.length && totals.slice(i, i + 3).every((n) => n >= limit));
	return Math.max(0, start < 0 ? totals.findIndex(Boolean) : start);
}

// Mehrere Verläufe als Schichten, sortiert nach ihrem Höhepunkt; first = der erste der Liste
export function riverOf(items, range) {
	const layers = items.map(({ title, series }, i) => ({ title, first: !i, values: history(series, range) })).filter(({ values }) => values.some(Boolean));
	if (!layers.length) return null;
	const start = firstOf(range.map((_, i) => sum(layers.map(({ values }) => values[i]))));
	return { range: range.slice(start), layers: layers.map((l) => ({ ...l, values: l.values.slice(start) })) };
}

// n Punkte zwischen den Werten, weich. Nur gemittelt, nie überschwingend: gestapelte Schichten bleiben lückenlos und nie unter 0.
export function dense(values, n) {
	const list = values.length > 1 ? values : [values[0], values[0]];
	const steps = list.length - 1;
	let line = Array.from({ length: n }, (_, i) => {
		const t = (i / (n - 1)) * steps;
		const k = Math.min(Math.floor(t), steps - 1);
		return list[k] + (list[k + 1] - list[k]) * (t - k);
	});
	const radius = Math.min(Math.max(Math.round((0.42 * n) / steps), Math.round(n * 0.02)), n >> 3); // viele Schritte: trotzdem Wellen, keine Nadeln
	for (let pass = 0; pass < 2 && radius; pass++) {
		let total = line[0] * (radius + 1) + sum(line.slice(0, radius));
		const last = line;
		line = last.map((_, i) => {
			total += last[Math.min(n - 1, i + radius)] - last[Math.max(0, i - radius - 1)];
			return Math.max(0, total / (2 * radius + 1));
		});
	}
	return line;
}

// Weich genau durch jeden Wert, dazwischen nie höher oder tiefer als die Nachbarn: So ist der stärkste Eintrag auch der höchste Punkt.
// per = Punkte je Schritt; der Wert i liegt bei i * per
export function through(values, per) {
	const gaps = values.slice(1).map((v, i) => v - values[i]);
	const slope = values.map((_, i) => {
		const [a, b] = [gaps[i - 1] ?? 0, gaps[i] ?? 0];
		return a * b > 0 ? (2 * a * b) / (a + b) : 0;
	});
	return [...gaps.flatMap((gap, i) => Array.from({ length: per }, (_, k) => {
		const t = k / per;
		return values[i] + gap * t * t * (3 - 2 * t) + slope[i] * t * (1 - t) ** 2 - slope[i + 1] * t * t * (1 - t);
	})), values.at(-1)];
}

// Stelle des stärksten Eintrags, -1 ohne klare Spitze
export function summit(values) {
	const top = Math.max(...values);
	return values.length > 2 && top > 1.5 * (sum(values) / values.length) ? values.indexOf(top) : -1;
}

const mix = (a, b, part) => a.map((v, i) => v + (b[i] - v) * part);
const area = (c, upper, lower, at) => {
	c.beginPath();
	upper.forEach((y, i) => c.lineTo(at(i), y));
	for (let i = lower.length - 1; i >= 0; i--) c.lineTo(at(i), lower[i]);
	c.closePath();
};

// Der Name schwimmt im Band mit: jeder Buchstabe so groß, wie es dort dick ist, und so geneigt wie die Welle.
// Gesucht wird die Stelle, an der er am größten steht. Liefert nichts, wenn er nirgends lesbar hineinpasst.
function swim(c, title, upper, lower, step, width, most, steep = 0.75) {
	const short = title.split(/\s+[-–(\[]/)[0].trim() || title; // ohne "- Piano Version"
	// verbundene Schriften (Arabisch, Hindi …) dürfen nicht zerlegt werden
	const letters = /[\u0590-\u08ff\u0900-\u109f]/.test(short) ? [short] : [...short];
	c.font = `600 100px ${FONT}`;
	const ends = letters.map((_, i) => c.measureText(letters.slice(0, i + 1).join("")).width / 100); // mit den Abständen im Wort
	const at = (list, x) => {
		const t = Math.min(list.length - 1.001, Math.max(0, x / step));
		const k = Math.floor(t);
		return list[k] + (list[k + 1] - list[k]) * (t - k);
	};
	const middle = upper.map((y, i) => (y + lower[i]) / 2);
	const near = 5;
	const angles = middle.map((_, i) => {
		const [a, b] = [Math.max(0, i - near), Math.min(middle.length - 1, i + near)];
		return Math.atan((middle[b] - middle[a]) / ((b - a) * step));
	});
	// erlaubte Schriftgröße an jeder Stelle; sie wächst und schrumpft nur langsam, sonst springen die Buchstaben. Bis 13 px darf sie sofort, damit auch in schmale Wellen ein Name passt
	const sizes = upper.map((y, i) => (Math.abs(angles[i]) > steep ? 0 : Math.min(most, (lower[i] - y) * Math.cos(angles[i]) * 0.62)));
	for (let i = 1; i < sizes.length; i++) sizes[i] = Math.min(sizes[i], Math.max(13, sizes[i - 1] + step * 0.24));
	for (let i = sizes.length - 2; i >= 0; i--) sizes[i] = Math.min(sizes[i], Math.max(13, sizes[i + 1] + step * 0.24));
	let best = null;
	for (let start = 14; start < width - 30; start += 7) {
		const glyphs = [];
		let x = start;
		for (let i = 0; i < letters.length; i++) {
			const wide = ends[i] - (ends[i - 1] ?? 0);
			const size = at(sizes, x + (wide * at(sizes, x)) / 2);
			const angle = at(angles, x + (wide * size) / 2);
			if (size < 12 || Math.abs(angle - (glyphs.at(-1)?.angle ?? angle)) > 0.23) break; // zu stark geknickt: lieber kein Name
			const length = wide * size * Math.cos(angle);
			glyphs.push({ char: letters[i], x: x + length / 2, angle, size });
			x += length;
		}
		if (glyphs.length < letters.length || x > width - 14) continue;
		const used = glyphs.map((g) => g.size);
		const score = Math.min(...used) + sum(used) / used.length;
		if (score > (best?.score ?? 0)) best = { score, glyphs };
	}
	if (!best && steep < 1) return swim(c, title, upper, lower, step, width, most, 1.15); // lieber steil als gar nicht
	return best?.glyphs.map((g) => ({ ...g, y: at(middle, g.x) }));
}

// ticks = [[Stelle in range, Text]]
// loads = das leere Bett der Ladeanzeige: dunkler, damit sich Geladenes abhebt. Mit years bleibt oben Platz für Jahreszahlen
export function drawRiver(c, { layers, colors, ticks = [], loads, years }, width, height) {
	const [dark, main, light] = colors.map(rgb);
	c.fillStyle = colors[0];
	c.fillRect(0, 0, width, height);
	if (!layers?.length) return;
	const step = 3;
	const n = Math.ceil(width / step) + 1;
	const at = (i) => i * step;
	const length = layers[0].values.length;
	const head = years?.length ? 34 : 0;
	const foot = ticks.length ? 30 : head;
	const place = (i) => (length > 1 ? (i / (length - 1)) * width : 0);

	const dates = [];
	c.font = `400 13px ${FONT}`;
	for (const [i, text] of ticks) {
		const x = place(i);
		if (x + c.measureText(text).width + 12 > width) continue;
		c.fillStyle = css(mix(dark, light, 0.22));
		c.fillRect(x, 0, 1, height);
		dates.push({ text, x: x + 7, y: height - 11, color: css(mix(dark, light, 0.85)) });
	}

	const shown = layers.map((l) => ({ ...l, line: dense(l.values, n) }));
	const peak = (l) => l.line.indexOf(Math.max(...l.line));
	shown.sort((a, b) => peak(a) - peak(b));
	const totals = shown[0].line.map((_, i) => sum(shown.map((l) => l.line[i])));
	const room = height - foot;
	// Ruhige Zeiten etwas breiter als im Verhältnis, sonst besteht der Fluss nur aus wenigen Spitzen. Die Anteile der Songs stimmen.
	const most = Math.max(...totals);
	const scales = totals.map((v) => (v > 0 ? (room * 0.88 * (v / most) ** 0.6) / v : 0));
	let edge = totals.map((v, i) => head + room / 2 - (v * scales[i]) / 2);
	shown.forEach((l, k) => {
		const upper = edge;
		edge = upper.map((y, i) => y + l.line[i] * scales[i]);
		const color = l.first ? light : mix(dark, main, loads ? 0.2 : [0.55, 0.85, 0.42, 0.7][k % 4]);
		Object.assign(l, { upper, lower: edge, color });
		area(c, upper, edge, at);
		c.fillStyle = css(color);
		c.fill();
		c.strokeStyle = colors[0];
		c.lineWidth = 1.5;
		c.stroke();
		l.letters = l.title && swim(c, l.title, upper, edge, step, width, Math.min(76, room * 0.24));
		l.ink = contrast(color, dark) > contrast(color, [1, 1, 1]) ? colors[0] : "#fff";
	});
	const shape = { step, layers: shown, dates }; // auch für den Schwarm (motion.js)
	write(c, shape);
	return shape;
}
// Alles Geschriebene im Fluss
export function write(c, { layers, dates }) {
	c.font = `400 13px ${FONT}`;
	c.textAlign = "left";
	c.textBaseline = "alphabetic";
	for (const { text, x, y, color } of dates) {
		c.fillStyle = color;
		c.fillText(text, x, y);
	}
	c.textAlign = "center";
	for (const { letters, ink } of layers) for (const g of letters ?? []) {
		c.save();
		c.translate(g.x, g.y);
		c.rotate(g.angle);
		c.font = `600 ${g.size}px ${FONT}`;
		c.fillStyle = ink;
		c.fillText(g.char, 0, g.size * 0.34);
		c.restore();
	}
}

// Der Verlauf als Berg am unteren Rand, als Wurzel: sonst drückt ein starker Monat alle anderen flach. Innen feine Linien wie Höhenschichten
// when(i, width) = Zeit zu values[i], when.size = feste Schriftgröße der Schilder: beschriftet Anfang und Ende unten und die Spitze direkt darüber,
// auf kleinen Covern nur den Anfang, oben links über der Kurve.
// ink = [Schild, Schrift darauf, Schrift auf dem hellen Schild der Spitze]
function mountain(c, values, width, height, rise, color, fill, when, ink) {
	if (!values?.some(Boolean)) return;
	const roots = values.map(Math.sqrt);
	const small = width < 100 || values.length < 2; // klein: nur die Form, geglättet
	const per = Math.max(1, Math.ceil(width / 2 / (values.length - 1)));
	const line = small ? dense(roots, Math.ceil(width / 2) + 1) : through(roots, per);
	const top = Math.max(...line);
	const at = (i) => (i / (line.length - 1)) * width;
	const curve = (part) => line.map((v) => height - 2 - (v / top) * rise * part);
	area(c, curve(1), line.map(() => height + 4), at);
	c.globalAlpha = fill;
	c.fillStyle = color;
	c.fill();
	c.strokeStyle = color;
	for (const part of width < 100 ? [1] : [0.2, 0.4, 0.6, 0.8, 1]) {
		c.globalAlpha = part === 1 ? 1 : 0.45;
		c.lineWidth = part < 1 ? 1.2 : width < 100 ? 1.5 : width < 200 ? 2 : 3;
		c.beginPath();
		curve(part).forEach((y, i) => c.lineTo(at(i), y));
		c.stroke();
	}
	c.globalAlpha = 1;
	if (!when) return;
	const size = when.size ?? (small ? 9 : Math.max(12, width * 0.034));
	const margin = small ? 2 : 8;
	const high = size * 1.7;
	const foot = height - 8 - high;
	c.font = `600 ${size}px ${FONT}`;
	c.textAlign = "center";
	c.textBaseline = "alphabetic";
	// Schild mit der Mitte möglichst bei x, aber ganz im Bild
	const sign = (text, x, y, [ground, letters]) => {
		const wide = c.measureText(text).width + size * 1.1;
		const middle = Math.min(width - wide / 2 - margin, Math.max(wide / 2 + margin, x));
		c.beginPath();
		c.roundRect(middle - wide / 2, y, wide, high, high / 2);
		c.fillStyle = ground;
		c.fill();
		c.fillStyle = letters;
		c.fillText(text, middle, y + size * 1.19);
	};
	const last = values.length - 1;
	if (small) return last && sign(when(0, width), 0, margin, ink);
	const peak = summit(values);
	if (last) sign(when(0, width), 0, foot, ink);
	if (last) sign(when(last, width), width, foot, ink);
	if (peak < 0) return;
	const [x, y] = [Math.min(width - 9, Math.max(9, at(peak * per))), curve(1)[peak * per]];
	const radius = when.size ? 3.5 : Math.max(5, width * 0.014);
	c.beginPath();
	c.arc(x, y, radius, 0, 7);
	c.fillStyle = ink[1];
	c.fill();
	c.lineWidth = 2;
	c.strokeStyle = ink[0];
	c.stroke();
	sign(when(peak, width), x, y - radius - 5 - high, [ink[1], ink[2]]);
}

// Ersatz-Cover: klein nur der Verlauf, groß auch Artist und Name
export function drawSleeve(c, { name, artist, values, colors, when }, width, height) {
	c.fillStyle = colors[1];
	c.fillRect(0, 0, width, height);
	if (width < 100) return mountain(c, values, width, height, height * (when ? 0.6 : 0.72), colors[0], 0.35, when, [colors[0], colors[2]]);
	const edge = width * 0.075;
	const inner = width - 2 * edge;
	c.fillStyle = colors[0];
	c.textAlign = "left";
	c.textBaseline = "alphabetic";
	let y = edge;
	if (artist) {
		let size = Math.max(14, width * 0.045);
		c.font = `600 ${size}px ${FONT}`;
		size *= Math.min(1, inner / c.measureText(artist).width);
		c.font = `600 ${size}px ${FONT}`;
		y += size * 0.8;
		c.fillText(artist, edge, y);
		y += size * 0.7;
	}
	// so groß, dass der Name in drei Zeilen passt
	let lines;
	let size = width * 0.19;
	for (; size > 12; size *= 0.94) {
		c.font = `600 ${size}px ${FONT}`;
		lines = [];
		for (const word of name.split(/\s+(?![-–] )/)) { // ein Strich bleibt am Zeilenende
			const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
			if (lines.length && c.measureText(longer).width <= inner) lines[lines.length - 1] = longer;
			else lines.push(word);
		}
		const tight = when && width < 200 && lines.length * size > height * 0.4; // kleines Feld: die Schilder brauchen unten Platz
		if (lines.length <= 3 && !tight && lines.every((l) => c.measureText(l).width <= inner)) break;
	}
	lines.slice(0, 4).forEach((l, i) => c.fillText(l, edge, y + size * (0.85 + i * 1.02), inner));
	// Der Berg bleibt so niedrig, dass das Schild auf der Spitze unter dem Namen Platz hat
	const free = height - y - size * (0.85 + (Math.min(4, lines.length) - 1) * 1.02 + 0.25) - Math.max(width * 0.1 + 14, when ? 29 : 0);
	mountain(c, values, width, height, Math.min(height * 0.46, Math.max(height * 0.14, free)), colors[0], 0.16, when, [colors[0], colors[2], colors[0]]);
}

// Als Linie über dem Bild im Kopf von Song-, Album- und Artist-Seite, die ganze Breite
export const drawRidge = (c, values, width, height, when) => mountain(c, values, width, height, height * 0.62, "#fff", 0, when, ["rgb(0 0 0 / 0.72)", "#fff", "#111"]);

// Durchscheinend über einem echten Cover
export function drawTrace(c, values, width, height, when) {
	if (!values.some(Boolean)) return;
	const shade = c.createLinearGradient(0, height * 0.5, 0, height);
	shade.addColorStop(0, "rgb(0 0 0 / 0)");
	shade.addColorStop(1, "rgb(0 0 0 / 0.45)"); // auch auf weißen Covern bleibt die Linie zu sehen
	c.fillStyle = shade;
	c.fillRect(0, height * 0.5, width, height * 0.5);
	mountain(c, values, width, height, height * 0.36, "#fff", 0.22, when, ["rgb(0 0 0 / 0.72)", "#fff", "#111"]);
}
