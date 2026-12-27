// Farben und Bilder ohne fremde Dateien: Farbtöne aus einem Cover und der Cover-Kopf.
// Was ohne Cover an dessen Stelle steht, zeichnet waves.js.

// --- Farben (Werte von 0 bis 1) ----------------------------------------------

export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export const css = (color) => `rgb(${color.map((v) => Math.round(v * 255)).join(" ")})`;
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
		"--accent": accent.color ?? tone(accent.hue, Math.min(0.9, accent.chroma * 1.6), 0.46),
		"--bar": tone(bar.hue, strong, 0.19),
		"--high": tone(bar.hue, strong, 0.5),
	};
}
// Zwei Personen: der Hintergrund ist links die eine und rechts die andere Farbe, alles darauf liegt dazwischen.
// Hervorgehobenes bleibt neutral, dort haben die Personen ihre eigenen Farben.
export function both(left, right) {
	const [a, b] = [theme(left), theme(right)];
	const between = ["--page", "--card", "--line", "--muted", "--ink"].map((name) => [name, a[name].map((v, i) => (v + b[name][i]) / 2)]);
	return { ...theme(NEUTRAL), ...Object.fromEntries(between) };
}
export function paint(colors, right) {
	const { style } = document.documentElement;
	for (const [name, color] of Object.entries(right ? both(colors, right) : theme(colors))) style.setProperty(name, css(color));
	const [from, to] = [colors, right ?? colors].map((c) => css(theme(c)["--page"]));
	style.setProperty("--ground", right ? `linear-gradient(90deg, ${from} 42%, ${to} 58%)` : from);
}

// Farben ohne Cover: [dunkel, [Töne für die Kacheln], Hervorgehobenes]. Eine Palette gilt für die ganze Seite, bei jedem Besuch
// ist die nächste dran. Hervorgehobenes soll auffallen, aber nicht stechen: nur mittlere Sättigung.
export const PALETTES = [
	["#12263a", ["#7fa9c9", "#98bbd5", "#6b98ba"], "#eda48c"], // Night
	["#212226", ["#a3a5ac", "#b9bbc1", "#8f9199"], "#deb06a"], // Graphite
	["#1c2a1e", ["#93b087", "#aac29e", "#7f9d74"], "#e2cc88"], // Moss
	["#3a1a12", ["#d68d6f", "#e0a58b", "#c67c5e"], "#96cbbd"], // Clay
	["#2e1a33", ["#b48bbf", "#c5a3ce", "#a47cb0"], "#e6c67e"], // Plum
	["#1b1714", ["#d6c8b0", "#e2d7c4", "#c5b59a"], "#f27c60"], // Poster
];
let current = PALETTES[0];
export const usePalette = (i) => {
	current = PALETTES[i % PALETTES.length];
};
// Songs vom selben Album haben denselben Ton
export const palette = (text) => {
	const [dark, tones, light] = current;
	return [dark, tones[[...text].reduce((a, c) => (a * 47 + c.codePointAt(0)) % 9973, 25) % tones.length], light];
};
// Dieselbe Dreiteilung (dunkel, kräftig, hell) aus einer einzigen Farbe, für die Personen im Vergleich
export const shades = (hex) => {
	const color = rgb(hex);
	const toHex = (c) => `#${c.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
	return [toHex(color.map((v) => v * 0.28)), hex, toHex(color.map((v) => v + (1 - v) * 0.75))];
};
export const tileColors = (colors) => {
	const [field, bar] = colors.map(rgb).map((color) => ({ hue: hueOf(color), chroma: chromaOf(color) }));
	return { field, bar: { ...bar, chroma: bar.chroma * 0.55 }, accent: { color: rgb(colors[2]) } }; // Balken so ruhig wie die Kacheln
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
