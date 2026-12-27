// Farben und Bilder ohne fremde Dateien: Farbtöne aus einem Cover, der Cover-Kopf und das Klangbild,
// das ohne Cover an dessen Stelle steht.

// --- Farben (Werte von 0 bis 1) ----------------------------------------------

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const css = (color) => `rgb(${color.map((v) => Math.round(v * 255)).join(" ")})`;
const luminance = (color) => {
	const [r, g, b] = color.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
	const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
	return (light + 0.05) / (dark + 0.05);
};
const hsl = (hue, s, l) => [0, 8, 4].map((n) => {
	const k = (n + hue / 30) % 12;
	return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
});
// Farbton mit fester Leuchtdichte: so stimmt der Kontrast bei Gelb genauso wie bei Blau
function tone(hue, s, target) {
	let low = 0;
	let high = 1;
	for (let i = 0; i < 20; i++) {
		const middle = (low + high) / 2;
		if (luminance(hsl(hue, s, middle)) < target) low = middle;
		else high = middle;
	}
	return hsl(hue, s, low);
}
const chromaOf = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b);
const hueOf = ([r, g, b]) => {
	const max = Math.max(r, g, b);
	const chroma = chromaOf([r, g, b]);
	return chroma ? (60 * (max === r ? (g - b) / chroma : max === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma) + 360) % 360 : 0;
};

// data = Bildpunkte [r, g, b, a, …] -> zwei Farbtöne: der mit der größten Fläche und der kräftigste daneben
export function coverColors(data) {
	const buckets = Array.from({ length: 24 }, (_, i) => ({ hue: i * 15 + 7.5, area: 0, chroma: 0, force: 0, light: 0 }));
	for (let i = 0; i < data.length; i += 4) {
		const color = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
		const chroma = chromaOf(color);
		const bucket = buckets[Math.floor(hueOf(color) / 15) % 24];
		bucket.area++;
		bucket.chroma += chroma;
		bucket.force += chroma * chroma; // kräftige Punkte zählen mehr als viele blasse
		bucket.light += Math.max(...color);
	}
	const field = buckets.reduce((a, b) => (b.area > a.area ? b : a));
	const apart = (b) => Math.abs(((b.hue - field.hue + 540) % 360) - 180) >= 30;
	const strongest = Math.max(...buckets.map((b) => b.force));
	const others = buckets.filter((b) => apart(b) && b.force > 0.1 * strongest);
	const accent = (others.length ? others : buckets).reduce((a, b) => (b.force > a.force ? b : a));
	const strength = accent.chroma ? accent.force / accent.chroma : 0;
	return {
		field: { hue: field.hue, chroma: field.chroma / field.area },
		// ein graues Cover gibt keine Farbe her, Hervorgehobenes soll trotzdem auffallen: dann Bernstein
		accent: strength < 0.06 ? { hue: 40, chroma: 0.45 } : { hue: accent.hue, chroma: strength },
		light: field.light / field.area,
	};
}

export const NEUTRAL = { field: { hue: 240, chroma: 0.02 }, accent: { hue: 240, chroma: 0 } };

// Aus den zwei Farbtönen wird die ganze Seite. Die Helligkeit gibt nie das Cover vor, nur Farbton und Kraft.
export function theme({ field, accent, bar = field }) {
	const s = Math.min(0.55, field.chroma * 2);
	const strong = Math.min(0.65, bar.chroma * 2.4);
	return {
		"--page": tone(field.hue, s, 0.012),
		"--card": tone(field.hue, s, 0.028),
		"--line": tone(field.hue, s * 0.8, 0.065),
		"--muted": tone(field.hue, s * 0.4, 0.4),
		"--ink": tone(field.hue, s * 0.5, 0.88),
		"--accent": tone(accent.hue, Math.min(0.9, accent.chroma * 1.6), 0.46),
		"--bar": tone(bar.hue, strong, 0.19),
		"--high": tone(bar.hue, strong, 0.5),
	};
}
export function paint(colors) {
	for (const [name, color] of Object.entries(theme(colors))) document.documentElement.style.setProperty(name, css(color));
}

// Farben ohne Cover hängen am Album: Songs vom selben Album gehören sichtbar zusammen.
const PALETTES = [
	["#4a1020", "#f0604a", "#f8c9b8"], ["#0c3d3b", "#4fb592", "#ecebac"], ["#2c1d55", "#a48df0", "#f8c8dc"], ["#4d2f06", "#eda625", "#fde7b8"], ["#11345a", "#5cb0ee", "#e3efc9"],
	["#441347", "#e064b4", "#fbdc88"], ["#26370f", "#a9c83c", "#f6f2d2"], ["#4f1d0b", "#f5823f", "#a9dfda"], ["#23303b", "#90b9cc", "#f8b09d"], ["#07402e", "#35c67c", "#f8bccb"],
];
export const palette = (text) => PALETTES[[...text].reduce((a, c) => (a * 47 + c.codePointAt(0)) % 9973, 25) % PALETTES.length];
// Dieselbe Dreiteilung (Grund, Band, Striche) aus einer einzigen Farbe, für die Personen im Vergleich
export const shades = (hex) => {
	const color = rgb(hex);
	return [css(color.map((v) => v * 0.28)), hex, css(color.map((v) => v + (1 - v) * 0.75))];
};
export const soundColors = (colors) => {
	const [field, bar, accent] = colors.map(rgb).map((color) => ({ hue: hueOf(color), chroma: chromaOf(color) }));
	return { field, bar, accent: { ...accent, chroma: Math.max(0.45, accent.chroma * 1.5) } };
};

// --- Cover als Kopf ----------------------------------------------------------

// Das Cover steht scharf da, seine Randpixel laufen in Streifen bis zu den Rändern weiter.
// place: 0 = links, 0.5 = Mitte, 1 = rechts, ohne = bündig mit dem Text der Seite. light = Helligkeit des Covers.
export function drawCover(c, image, width, height, light, place) {
	const side = Math.min(height, width);
	const [w, h] = [image.naturalWidth, image.naturalHeight];
	const x = place === undefined ? Math.min(width - side, pageEdge(width)) : (width - side) * place;
	c.drawImage(image, 1, 0, 1, h, 0, 0, x, height);
	c.drawImage(image, w - 2, 0, 1, h, x + side, 0, width - x - side, height);
	c.fillStyle = `rgb(0 0 0 / ${0.35 + 0.4 * light})`; // helle Cover stärker abdunkeln, sonst blendet der Streifen
	c.fillRect(0, 0, width, height);
	const crop = w * (side / height); // schmaler als hoch: Mitte zeigen statt verzerren
	c.drawImage(image, (w - crop) / 2, 0, crop, h, x, 0, side, height);
}
// wie --edge in style.css
const pageEdge = (width) => Math.max(width <= 620 ? 16 : 20, (width - 1120) / 2);

// --- Klangbild ---------------------------------------------------------------
// Wie im Spektrogramm einer Stimme: Vokale öffnen ein Band zwischen ihren zwei Klanghöhen (i weit, o und u eng und
// tief), m n l r summen unten, harte Laute (t k p) sind ein Schlag, s f h rauschen oben.

const VOWELS = { a: [0.44, 0.84], e: [0.26, 0.94], i: [0.04, 1], o: [0.16, 0.56], u: [0, 0.34], y: [0.08, 0.78], ä: [0.38, 0.95], ö: [0.2, 0.76], ü: [0.04, 0.82] };
const HISS = { s: 1, z: 1, ß: 1, x: 0.9, f: 0.7, v: 0.6, h: 0.5 };
const LONGEST = 120; // mehr Buchstaben kann niemand mehr erkennen, und jede Schleife unten hat damit ein Ende
const sum = (list) => list.reduce((a, b) => a + b, 0);

// shortcut: andere Schriften bekommen feste, aber nicht lautgetreue Formen; bei Bedarf Umschrift ergänzen
function sound(char) {
	const c = char.toLowerCase();
	const plain = VOWELS[c] || c === "ß" ? c : c.normalize("NFD")[0];
	const key = /[a-zäöüß]/.test(plain) ? plain : "aeioumtksn"[plain.codePointAt(0) % 10];
	if (VOWELS[key]) return { char, open: VOWELS[key], width: key === "i" ? 2 : 2.6 };
	if (HISS[key]) return { char, hiss: HISS[key], width: 1.5 };
	if ("mnlrjw".includes(key)) return { char, open: [0.02, 0.17], width: 1.7 };
	return { char, hit: true, width: 1 };
}
const words = (text) => {
	const list = [...text].slice(0, LONGEST).join("").split(/\s+/).map((w) => (w.match(/[\p{L}\p{N}]/gu) ?? []).join("")).filter(Boolean);
	return list.length ? list : ["o"]; // nur Zeichen oder Emojis
};

// Verteilt die Wörter auf so viele Zeilen, dass ein Buchstabe ungefähr so breit wie hoch ist. ratio = Breite / Höhe
export function breakLines(text, ratio) {
	let list = words(text);
	const all = list.join("").length;
	// beim Umbauen der Seite ist das Bild kurz 0 Pixel groß (ratio 0 oder NaN)
	const count = Math.max(1, Math.round(Math.sqrt((0.8 * all) / Math.max(0.1, ratio || 0))));
	if (list.length === 1 && count > 1 && all > 7) { // ein langes Wort: vor einem Mitlaut nahe der Mitte trennen
		const w = list[0];
		const isVowel = (c) => VOWELS[c?.toLowerCase()];
		const cuts = [...w].map((_, i) => i).filter((i) => i > 1 && i < w.length - 2 && !isVowel(w[i]) && isVowel(w[i + 1]));
		const cut = cuts.sort((a, b) => Math.abs(a - w.length / 2) - Math.abs(b - w.length / 2))[0];
		if (cut) list = [w.slice(0, cut), w.slice(cut)];
	}
	let lines = [];
	for (let limit = Math.ceil(all / count); limit <= all; limit++) {
		lines = [];
		for (const w of list) {
			const last = lines.at(-1);
			if (last && last.join("").length + w.length <= limit) last.push(w);
			else lines.push([w]);
		}
		if (lines.length <= count) break;
	}
	return lines;
}

function drawLine(c, line, [x, y, width, height], [ground, main, light], letters) {
	const sounds = line.map((w) => [...w].map(sound));
	const unit = width / (sum(sounds.flat().map((s) => s.width)) + (line.length - 1) * 0.9);
	const text = letters && unit > 9 ? Math.max(12, Math.min(17, height * 0.13)) : 0; // enger stünden die Buchstaben übereinander
	const full = Math.max(4, height - text * 1.7);
	const up = (v) => y + full * (1 - v);
	let left = x;
	for (const word of sounds) {
		const middle = (s) => (s?.open ? (s.open[0] + s.open[1]) / 2 : null);
		const first = middle(word.find((s) => s.open)) ?? 0.3;
		const points = [[left, first, first]];
		let at = left;
		let last = first;
		word.forEach((s, i) => {
			const w = s.width * unit;
			if (s.open) {
				points.push([at + w * 0.3, ...s.open], [at + w * 0.7, ...s.open]);
				last = middle(s);
			} else {
				const next = middle(word.slice(i + 1).find((o) => o.open)) ?? last;
				points.push([at + w * 0.5, (last + next) / 2, (last + next) / 2]);
			}
			at += w;
		});
		points.push([at, last, last]);
		c.fillStyle = main;
		c.beginPath();
		c.moveTo(points[0][0], up(points[0][1]));
		const curve = (list, k) => list.reduce((a, b) => {
			const half = (a[0] + b[0]) / 2;
			c.bezierCurveTo(half, up(a[k]), half, up(b[k]), b[0], up(b[k]));
			return b;
		});
		curve(points, 2);
		curve([...points].reverse(), 1);
		c.fill();
		if (full > 38 && width > 120) { // Obertöne: feine Linien, die mit dem Band auseinander- und zusammenlaufen
			c.strokeStyle = ground;
			c.lineWidth = Math.max(1, full * 0.009);
			for (let k = 1; k < 7; k++) {
				const line = points.map(([px, low, high]) => [px, low + ((high - low) * k) / 7]);
				c.beginPath();
				c.moveTo(line[0][0], up(line[0][1]));
				curve(line, 1);
				c.stroke();
			}
		}
		c.fillStyle = light;
		at = left;
		for (const s of word) {
			const w = s.width * unit;
			if (s.hit) {
				const thick = Math.max(1.5, Math.min(w * 0.4, full * 0.045));
				c.fillRect(at + (w - thick) / 2, y, thick, full);
			}
			if (s.hiss) {
				const step = Math.max(3, full * 0.05);
				const thick = Math.max(1, step * 0.3);
				const n = Math.max(2, Math.min(60, Math.floor((w * 0.9) / step)));
				for (let i = 0; i < n; i++) c.fillRect(at + (w - (n - 1) * step - thick) / 2 + i * step, y, thick, full * s.hiss * (i % 2 ? 0.62 : 0.8));
			}
			if (text) {
				c.font = `600 ${text}px ${getComputedStyle(document.body).fontFamily}`;
				c.textAlign = "center";
				c.fillText(s.char, at + w / 2, y + height - text * 0.25);
			}
			at += w;
		}
		left = at + unit * 0.9;
	}
}

// name in Zeilen, upright = hochkant (Artists). tracks (Album): jede Zeile ein Song davon, Höhe nach Streams.
// band = Kopf der Seite: hält den Seitenrand ein und schreibt die Buchstaben darunter
export function drawSound(c, { name, colors, upright, tracks }, width, height, band) {
	c.fillStyle = colors[0];
	c.fillRect(0, 0, width, height);
	const size = Math.min(width, height);
	const small = size < 100;
	const letters = band && !/[^\p{Script=Latin}]/u.test((name.match(/\p{L}/gu) ?? []).join(""));
	const edge = band ? pageEdge(width) : size * 0.09;
	const gap = small ? 3 : size * 0.06;
	let box = band && !small ? [edge, 24, width - 2 * edge, height - 36] : [edge, edge, width - 2 * edge, height - 2 * edge];
	let lines;
	let share;
	if (tracks?.length) {
		const shown = tracks.slice(0, small ? 2 : 4);
		lines = shown.map((t) => words(t.title).slice(0, small ? 2 : 5));
		share = shown.map((t) => Math.max(t.count, shown[0].count * 0.35));
	} else {
		if (upright) {
			c.translate(0, height);
			c.rotate(-Math.PI / 2);
			box = [edge, edge, height - 2 * edge, width - 2 * edge];
		}
		lines = breakLines(small && !band ? words(name).slice(0, 3).join(" ") : name, box[2] / box[3]);
		share = lines.map(() => 1);
	}
	const usable = box[3] - gap * (lines.length - 1);
	let y = box[1];
	lines.forEach((line, i) => {
		const part = (usable * share[i]) / sum(share);
		drawLine(c, line, [box[0], y, box[2], part], colors, letters && part > 40);
		y += part + gap;
	});
}

// --- Kurve einer Uhr ---------------------------------------------------------

export const FINE = 16; // Punkte je Wert
// Geschlossene Kurve durch alle Werte: trifft jeden genau und schwingt nie darüber hinaus. Halb fließend (monotone Kurve
// nach Fritsch und Carlson, Spitzen und Täler sind runde Kuppen), halb mit flachem Stück um jeden Wert.
export function ringCurve(values) {
	const n = values.length;
	const slopes = values.map((v, i) => {
		const a = v - values[(i + n - 1) % n];
		const b = values[(i + 1) % n] - v;
		return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
	});
	return Array.from({ length: n * FINE }, (_, k) => {
		const i = Math.floor(k / FINE);
		const j = (i + 1) % n;
		const t = (k % FINE) / FINE;
		const u = Math.min(1, Math.max(0, (t - 0.12) / 0.76));
		const flowing = (2 * t ** 3 - 3 * t ** 2 + 1) * values[i] + (t ** 3 - 2 * t ** 2 + t) * slopes[i] + (3 * t ** 2 - 2 * t ** 3) * values[j] + (t ** 3 - t ** 2) * slopes[j];
		const flat = values[i] + (values[j] - values[i]) * u ** 3 * (u * (6 * u - 15) + 10);
		return (flowing + flat) / 2;
	});
}
