// Das Cover im Kopf und wie es in die Seite ausläuft. melt() rechnet auf einem groben Raster und liefert ein kleines Canvas, das CSS
// groß zieht: weich ohne Filter. Gerechnet wird in linearem Licht, deshalb hält jede Mischung die Grenze LIMIT ein.
// Eingabe sind die 48 × 48 Bildpunkte eines Covers, siehe openPhoto() in app.js.

const SIDE = 48;
// Leuchtdichte, die der Hintergrund unter Text nie erreicht: --muted (0,4) hat dann noch 4,5:1. Etwas Luft für Rauschen und Rundung.
const LIMIT = 0.046;
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encoded = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const bright = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
// Kräftiger, ohne die Leuchtdichte zu ändern. Grau bleibt grau, siehe Aufruf
const vivid = (color, by) => {
	const y = bright(color);
	return color.map((v) => Math.max(0, y + (v - y) * by));
};
// Dunkler bis unter die Grenze: dunkle Farben behalten ihren Abstand, helle rücken zusammen
const under = (color, limit) => {
	const y = bright(color);
	return color.map((v) => (v * limit) / (y + limit));
};

// Für die Wolken: kräftige Farben dürfen bis knapp an die Grenze leuchten, auch wenn sie im Cover dunkel sind
// low, high = dunkelste und hellste Farbe des Covers: liegen sie auseinander, nutzt auch ein graues Cover Schwarz bis Hellgrau aus
const lit = (color, chroma, low, high) => {
	const y = bright(color) + 1e-6;
	const plain = (y * LIMIT) / (y + 0.12);
	const place = (y ** 0.4 - low) / (high - low || 1);
	const calm = plain + (0.004 + 0.036 * place ** 1.3 - plain) * smooth((high - low) / 0.3);
	const goal = calm + (LIMIT * 0.94 - calm) * smooth((chroma - 0.08) / 0.3);
	return color.map((v) => (v * goal) / y);
};

// Fünf Farben des Covers mit Ort und Gewicht, auch Grau und Schwarz. Kräftige zählen mehr als ihre Fläche.
function coverSpots(data, count = 5) {
	const points = Array.from({ length: data.length / 4 }, (_, i) => {
		const color = [data[i * 4] / 255, data[i * 4 + 1] / 255, data[i * 4 + 2] / 255];
		return { color, chroma: Math.max(...color) - Math.min(...color), x: ((i % SIDE) + 0.5) / SIDE, y: (Math.floor(i / SIDE) + 0.5) / SIDE };
	});
	// Abstand zählt vor allem den Farbton: sonst verschwindet das Rot einer dunklen Jacke im Dunkelgrau daneben
	const far = (a, b) => {
		const [r, g, b_] = [0, 1, 2].map((n) => a[n] - b[n]);
		const y = 0.3 * r + 0.6 * g + 0.1 * b_;
		return 0.4 * y * y + 6 * ((r - y) ** 2 + (b_ - y) ** 2);
	};
	const mean = (list, of) => list.reduce((sum, p) => sum + of(p), 0) / list.length;
	const middle = (list) => [0, 1, 2].map((n) => mean(list, (p) => p.color[n]));
	// Start: der Durchschnitt, dann immer die Farbe, die am weitesten von allen bisherigen weg ist, kräftige bevorzugt
	const centers = [middle(points)];
	while (centers.length < count) {
		const lone = (p) => Math.min(...centers.map((c) => far(p.color, c))) * (0.3 + p.chroma);
		centers.push(points.reduce((a, b) => (lone(b) > lone(a) ? b : a)).color);
	}
	let groups;
	for (let round = 0; round < 8; round++) {
		groups = centers.map(() => []);
		for (const p of points) {
			let best = 0;
			for (let i = 1; i < count; i++) if (far(p.color, centers[i]) < far(p.color, centers[best])) best = i;
			groups[best].push(p);
		}
		groups.forEach((group, i) => group.length && (centers[i] = middle(group)));
	}
	// unter 2 % der Fläche (etwa ein Gesicht) ist es keine Farbe des Covers
	groups = groups.filter((group) => group.length > points.length * 0.02);
	const lights = groups.map((group) => bright(middle(group).map(linear)) ** 0.4);
	const [low, high] = [Math.min(...lights), Math.max(...lights)];
	const spots = groups.map((group) => {
		const share = group.length / points.length;
		const chroma = mean(group, (p) => p.chroma);
		return {
			color: lit(vivid(middle(group).map(linear), 1 + 0.6 * smooth((chroma - 0.05) / 0.2)), chroma, low, high),
			share,
			force: Math.sqrt(share) * (0.4 + 4 * Math.max(0, chroma - 0.06)),
			x: Math.min(1, Math.max(0, 0.5 + (mean(group, (p) => p.x) - 0.5) * 1.7)),
			y: Math.min(1, Math.max(0, 0.5 + (mean(group, (p) => p.y) - 0.5) * 1.7)),
		};
	});
	// Flecken, die im Cover ineinander liegen, auseinanderschieben, sonst verdeckt einer den anderen
	for (let round = 0; round < 40; round++) for (const a of spots) for (const b of spots) {
		const [dx, dy] = [a.x - b.x || (a.share > b.share ? 0.01 : -0.01), a.y - b.y];
		const gap = Math.hypot(dx, dy);
		if (a === b || gap > 0.5) continue;
		a.x = Math.min(1, Math.max(0, a.x + (dx / gap) * 0.03));
		a.y = Math.min(1, Math.max(0, a.y + (dy / gap) * 0.03));
	}
	return spots;
}

// Raster füllen. at(x, y) -> lineare Farbe. Das Rauschen löst die Stufen auf, die in dunklen Verläufen sonst sichtbar sind.
function grid(width, height, at) {
	const el = Object.assign(document.createElement("canvas"), { width, height });
	const c = el.getContext("2d");
	const image = c.createImageData(width, height);
	for (let i = 0, y = 0; y < height; y++) for (let x = 0; x < width; x++) {
		const color = at((x + 0.5) / width, (y + 0.5) / height);
		const noise = Math.random();
		for (let n = 0; n < 3; n++) image.data[i++] = Math.floor(encoded(color[n]) * 255 + noise);
		image.data[i++] = 255;
	}
	c.putImageData(image, 0, 0);
	return el;
}
// Gewichtetes Mittel aller Punkte [x, y, Farbe, Gewicht, Weite]
function blend(points, x, y, extra = 0) {
	let [r, g, b, sum] = [0, 0, 0, 1e-30];
	for (const [px, py, color, weight, reach] of points) {
		const w = weight * Math.exp(-((x - px) ** 2 + (y - py) ** 2) / (2 * (reach + extra) ** 2));
		r += w * color[0];
		g += w * color[1];
		b += w * color[2];
		sum += w;
	}
	return [r / sum, g / sum, b / sum];
}

// Große weiche Flecken aus den Farben aller Cover, bei zweien links die eine, rechts die andere Person. (x, y) von 0 bis 1 -> Farbe
function cloudy(covers) {
	const n = covers.length;
	const points = covers.flatMap((data, i) => coverSpots(data).map(({ color, force, x, y }) =>
		[(x + i) / n, y, color, force, (0.15 + 0.11 * Math.min(1, force)) / Math.sqrt(n)]));
	// verbogene Achsen: aus Kreisen werden Wolken, und zwischen zwei Personen gibt es keine gerade Kante
	return (x, y, soft) => blend(points,
		x + 0.07 * Math.sin(5.1 * y + 0.6) + 0.03 * Math.sin(11 * y + 4 * x),
		y + 0.08 * Math.sin(4.3 * x + 1.9) + 0.03 * Math.sin(9 * x - 5 * y), soft);
}
// Das Cover läuft nach allen Seiten aus, je weiter weg, desto weicher.
// boxes = [{data, x, y, width, height}] in Pixeln: wo die Cover stehen. Außerhalb ihrer Höhe steht Text, dort gilt LIMIT.
export function melt(boxes, width, height) {
	const top = Math.min(...boxes.map((b) => b.y));
	const bottom = Math.max(...boxes.map((b) => b.y + b.height));
	const band = bottom - top;
	const CELLS = 8;
	const points = boxes.flatMap(({ data, x, y, width: w, height: h }) => {
		const cut = (1 - Math.min(1, w / h)) / 2; // schmaler als hoch: nur die Mitte ist zu sehen, siehe drawCover()
		return Array.from({ length: CELLS * CELLS }, (_, i) => {
			const [col, row] = [i % CELLS, Math.floor(i / CELLS)];
			let [r, g, b, sum] = [0, 0, 0, 0];
			for (let py = 0; py < 6; py++) for (let px = 0; px < 6; px++) {
				const u = Math.floor((cut + ((col + (px + 0.5) / 6) / CELLS) * (1 - 2 * cut)) * SIDE);
				const k = (Math.floor(((row + (py + 0.5) / 6) / CELLS) * SIDE) * SIDE + u) * 4;
				const color = [data[k], data[k + 1], data[k + 2]].map((v) => linear(v / 255));
				const weight = 0.25 + Math.max(...color) - Math.min(...color); // Kräftiges setzt sich durch
				r += weight * color[0];
				g += weight * color[1];
				b += weight * color[2];
				sum += weight;
			}
			const color = [r / sum, g / sum, b / sum];
			return [x + ((col + 0.5) / CELLS) * w, y + ((row + 0.5) / CELLS) * h, color, 0.3 + Math.max(...color) - Math.min(...color), h * 0.075];
		});
	});
	const further = cloudy(boxes.map((b) => b.data));
	const step = 12;
	return grid(Math.ceil(width / step), Math.ceil(height / step), (u, v) => {
		const [x, y] = [u * width, v * height];
		const away = Math.min(...boxes.map((b) => Math.hypot(Math.max(b.x - x, 0, x - b.x - b.width), Math.max(b.y - y, 0, y - b.y - b.height))));
		const wave = Math.min(1, away / band) * band; // verbiegen erst, wo das Cover aufhört
		const color = blend(points, x + 0.16 * wave * Math.sin(y / 170 + 1), y + 0.14 * wave * Math.sin(x / 210), away * 0.42);
		// neben dem Cover steht kein Text, da darf es fast so hell sein wie sein Rand; nach unten langsam zum ruhigen Grund der Seite
		const free = smooth((bottom - y) / (band * 0.8)) * smooth((y - top) / (band * 0.35)) * (1 - smooth(away / (band * 0.7)));
		const limit = y < bottom ? LIMIT * (0.6 / LIMIT) ** free : LIMIT - (LIMIT - 0.02) * smooth((y - bottom) / (height - bottom));
		const near = under(color, limit);
		// weiter weg übernehmen die Farbflecken, sonst bliebe vom Cover nur sein Durchschnitt; nach unten werden sie ruhiger
		const far = further(u, v, 0.07).map((value) => value * Math.min(1, limit / LIMIT));
		const mix = smooth(away / (band * 1.1));
		return near.map((value, n) => value + (far[n] - value) * mix);
	});
}

// Eine Kachel in den Farben der untersten Zeilen von melt() für den Rest der Seite. Mit eigenem Rauschen je Zeile:
// Eine einzelne Zeile, nach unten gezogen, zeigte senkrechte Streifen.
export function floorOf(ground) {
	const { width, height } = ground;
	const rows = Math.min(8, height);
	const { data } = ground.getContext("2d").getImageData(0, height - rows, width, rows);
	const near = 4; // so viele Nachbarn links und rechts zählen mit, damit vom Rauschen oben nichts übrig bleibt
	const colors = Array.from({ length: width }, (_, x) => {
		const sum = [0, 0, 0];
		let n = 0;
		for (let px = Math.max(0, x - near); px <= Math.min(width - 1, x + near); px++) for (let y = 0; y < rows; y++, n++) {
			for (let k = 0; k < 3; k++) sum[k] += data[(y * width + px) * 4 + k];
		}
		return sum.map((v) => linear(v / n / 255));
	});
	return grid(width, 64, (x) => colors[Math.floor(x * width)]);
}

// wie --edge in style.css
const pageEdge = (width) => Math.max(width <= 620 ? 16 : 20, (width - 1120) / 2);
// Wo das Cover in einer Fläche steht. place: 0 = links, 0.5 = Mitte, 1 = rechts, ohne = bündig mit dem Text der Seite
export function coverBox(width, height, place) {
	const side = Math.min(height, width);
	return { x: place === undefined ? Math.min(width - side, pageEdge(width)) : (width - side) * place, width: side };
}

// Das Cover, scharf mit weichen Rändern. photo = {img, colors} aus openPhoto(), place siehe coverBox().
// melted = der Grund der Seite scheint durch, sonst bekommt die Fläche ihren eigenen.
// sleeve(c, breite, höhe) statt img: ein Ersatz-Cover scharf vor dem Grund eines anderen Covers
export function drawCover(c, { img, colors, sleeve }, width, height, place, melted) {
	const { x, width: side } = coverBox(width, height, place);
	const layer = (w, h, draw) => {
		const el = Object.assign(document.createElement("canvas"), { width: Math.ceil(w * 2), height: Math.ceil(h * 2) });
		const m = el.getContext("2d");
		m.scale(2, 2);
		m.imageSmoothingQuality = "high";
		draw(m);
		m.globalCompositeOperation = "destination-in";
		return [el, m];
	};
	// weiche Kurve statt gerader Rampe, sonst sieht man, wo sie anfängt
	const fade = (m, w, h, gradient, from, to) => {
		for (let i = 0; i <= 8; i++) {
			gradient.addColorStop(from * (i / 8), `rgb(0 0 0 / ${from ? smooth(i / 8) : 1})`);
			gradient.addColorStop(1 - to * (i / 8), `rgb(0 0 0 / ${smooth(i / 8)})`);
		}
		m.fillStyle = gradient;
		m.fillRect(0, 0, w, h);
	};
	if (!melted && colors.pixels) {
		const [el, m] = layer(width, height, (m) => m.drawImage(melt([{ data: colors.pixels, x, y: 0, width: side, height }], width, height), 0, 0, width, height));
		fade(m, width, height, m.createLinearGradient(0, 0, 0, height), 0, 0.4);
		c.drawImage(el, 0, 0, width, height);
	}
	if (sleeve) {
		const size = Math.round(Math.min(side, height) * 0.86);
		c.save();
		c.translate(x + (side - size) / 2, Math.round(height * 0.05));
		c.beginPath();
		c.roundRect?.(0, 0, size, size, 6);
		if (c.roundRect) c.clip();
		sleeve(c, size, size);
		c.restore();
		return;
	}
	const [w, h] = [img.naturalWidth, img.naturalHeight];
	const crop = w * (side / height); // schmaler als hoch: Mitte zeigen statt verzerren
	const [el, m] = layer(side, height, (m) => m.drawImage(img, (w - crop) / 2, 0, crop, h, 0, 0, side, height));
	fade(m, side, height, m.createLinearGradient(0, 0, side, 0), 0.1, 0.1);
	fade(m, side, height, m.createLinearGradient(0, 0, 0, height), 0.14, 0.34);
	c.drawImage(el, x, 0, side, height);
}
