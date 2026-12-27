// Außenring der gemeinsamen Uhr: Je Tageszeit prallen die Linien beider Personen zusammen. Wer vorn liegt, drückt die andere zurück,
// danach stehen die Linien still und nur an der Stoßstelle fliegen Funken. Farben, Größen und Auftritt stehen in style.css.
// s = Weg entlang des Rings ab der Trennstelle (positiv in die Seite des Verlierers), h = Höhe über dem Ring.

export const RIM = 177; // Radius der Außenlinie
const FULL = 0.15; // ab 15 Prozentpunkten Vorsprung volle Kraft
const DEG = 180 / Math.PI;

const svg = (tag, attributes = {}, ...children) => {
	const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
	for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
	el.append(...children);
	return el;
};
const css = (el, values) => {
	for (const [name, value] of Object.entries(values)) el.style.setProperty(name, value);
	return el;
};
const point = (s, h) => [(RIM + h) * Math.sin(s / RIM), -(RIM + h) * Math.cos(s / RIM)].map((n) => n.toFixed(2)).join(" ");
const steps = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const turn = (s) => `${((s / RIM) * DEG).toFixed(3)}deg`;
const strip = (from, to, half) => `M${[...steps(60, (t) => point(from + (to - from) * t, half)), ...steps(60, (t) => point(to + (from - to) * t, -half))].join("L")}Z`;
const lighter = (color, part) => `color-mix(in srgb, ${color}, #fff ${part}%)`;

// Vom Aufprall gestauchter Kopf: vorn rund, die Ränder stülpen sich nach hinten. Er schaut nach rechts, die Stoßstelle liegt bei 0.
const DENT = [[-12.5, 0.8], [-10, 1.2], [-9, 3.4], [-11.2, 6.2], [-9.4, 8.6], [-5.6, 9], [-2, 7], [0.4, 3.8], [1.3, 0], [0.5, -3.6], [-1.6, -7.2], [-5, -9.2], [-10, -9.6], [-12.6, -7.6], [-10, -4.4], [-9.6, -1.3], [-12.5, -0.8]];
function dented(side, size, line, seed) {
	const points = DENT.map(([x, y], i) => {
		const neck = i < 2 || i > 14;
		const bump = neck ? 0 : Math.sin(seed * 7.3 + i * 2.1) * 0.8 * size; // jeder Kopf ist etwas anders verbeult
		return [-side * (x * size + bump * 0.6), neck ? y * line : y * size + bump];
	});
	const at = (i) => points[Math.max(0, Math.min(points.length - 1, i))];
	// weiche Kurve durch alle Punkte
	return `M${points[0]}${points.slice(1).map((end, i) => {
		const [before, start, after] = [at(i - 1), at(i), at(i + 2)];
		return `C${[...start.map((v, k) => v + (end[k] - before[k]) / 6), ...end.map((v, k) => v - (after[k] - start[k]) / 6), ...end].map((v) => v.toFixed(2)).join(" ")}`;
	}).join("")}Z`;
}

const between = (a, b) => a + Math.random() * (b - a);
const pair = (x, y) => `${x.toFixed(1)} ${y.toFixed(1)}`;
// Gebogener Funke, der wegfliegt. side = -1 Gewinner, 1 Verlierer. Nach außen bleibt er steil, dort stehen die Prozentzahlen.
function flight(side, size) {
	const up = Math.random() < 0.42;
	const angle = (up ? between(58, 125) : between(25, 150)) / DEG;
	const far = size * (up ? between(15, 23) : between(16, 30));
	const [x, y] = [side * Math.cos(angle), (up ? -1 : 1) * Math.sin(angle)];
	const [start, bend] = [size * between(5, 10), far * between(-0.35, 0.35)];
	return `M${pair(x * start, y * start)}Q${pair(x * far * 0.6 - y * bend, y * far * 0.6 + x * bend)} ${pair(x * far, y * far)}`;
}
// Kleiner gezackter Blitz
function bolt(side, size) {
	const up = Math.random() < 0.45 ? -1 : 1;
	const angle = between(50, 135) / DEG;
	const far = size * between(14, 22);
	const [x, y] = [side * Math.cos(angle), up * Math.sin(angle)];
	const count = Math.round(between(3, 5));
	return `M${pair(0, up * 3)}${Array.from({ length: count }, (_, i) => {
		const r = 5 + ((far - 5) * (i + 1)) / count;
		const off = i === count - 1 ? 0 : between(1.4, 3.4) * (i % 2 ? 1 : -1);
		return `L${pair(x * r - y * off, y * r + x * off)}`;
	}).join("")}`;
}

// Jeder Funke würfelt nach seinem Ende Form, Dauer und Pause neu. Ist die Uhr nicht im Bild, wartet er in `resting`.
function spray(el, side, size, impact, resting) {
	const again = () => spray(el, side, size, impact, resting);
	if (!el.isConnected) return; // die Seite wurde gewechselt
	if (!el.closest(".live")) return resting.add(again);
	const fight = performance.now() - impact < 1900; // solange beide ringen, sprüht es stärker
	const strength = size * (fight ? 1.3 : 1);
	const flash = Math.random() < 0.3;
	el.setAttribute("d", flash ? bolt(side, strength) : flight(side, strength));
	el.classList.toggle("bolt", flash);
	el.style.strokeWidth = flash ? 1.2 : between(0.9, 2.1) * (fight ? 1.2 : 1);
	const delay = fight ? between(0, 180) : between(0, 700) * Math.random();
	const length = between(0.25, 0.75);
	el.animate(flash ? [{ opacity: 0.95 }, { opacity: 0.25 }, { opacity: 0.9 }, { opacity: 0.4 }, { opacity: 0 }] : [
		{ strokeDasharray: `${length} 3`, strokeDashoffset: length, opacity: 1 },
		{ opacity: 1, offset: 0.7 },
		{ strokeDasharray: `${length} 3`, strokeDashoffset: -1, opacity: 0 },
	], { duration: flash ? between(180, 380) : between(320, 850), delay, easing: flash ? "linear" : "cubic-bezier(.15, .6, .5, 1)" }).onfinish = again;
}

let clashes = 0;
// Ein Viertel des Rings von Winkel `from` bis `to`, geteilt bei `cut`. ahead = Vorsprung der ersten Person (-1 bis 1, 0 = gleich),
// silent = zu dieser Tageszeit hört niemand.
// Es wird so gedreht und gespiegelt, dass der Gewinner von links nach rechts drückt. Beide Linien sitzen in einer gemeinsam
// gedrehten Gruppe und das Viertel schneidet sie ab: So kann beim Drücken keine Farbe stehen bleiben.
export function clash({ from, to, cut, ahead, silent, colors, order, resting }) {
	const tie = !ahead;
	const direction = ahead < 0 ? -1 : 1;
	const power = Math.min(1, Math.abs(ahead) / FULL);
	const [won, lost] = direction > 0 ? colors : [...colors].reverse();
	const [home, away] = (direction > 0 ? [cut - from, to - cut] : [to - cut, cut - from]).map((angle) => angle * RIM);
	const half = ((to - from) / 2) * RIM;
	const [big, small] = tie ? [0.8, 0.8] : [0.92 + 0.14 * power, 0.66 - 0.14 * power];
	const id = `clash-${clashes++}-`;

	const stops = (list) => list.map(([offset, color, opacity = 1]) => css(svg("stop", { offset, "stop-opacity": opacity }), { "stop-color": color }));
	const along = (name, start, end, list) => {
		const [[x1, y1], [x2, y2]] = [start, end].map((s) => point(s, 0).split(" "));
		return svg("linearGradient", { id: id + name, gradientUnits: "userSpaceOnUse", x1, y1, x2, y2 }, ...stops(list));
	};
	const round = (name, r, list) => svg("radialGradient", { id: id + name, gradientUnits: "userSpaceOnUse", cx: 0, cy: 0, r }, ...stops(list));
	const filled = (el, name) => css(el, { fill: `url(#${id}${name})` });
	const quarter = [...steps(24, (t) => point(-home + (home + away) * t, 30)), ...steps(24, (t) => point(away - (home + away) * t, -30))];
	const defs = svg("defs", {},
		along("won", -home, 0, [[0, won], [0.45, won], [1, lighter(won, tie ? 25 : 42)]]),
		along("lost", 0, Math.max(60, away), tie ? [[0, lighter(lost, 25)], [1, lost]] : [[0, lighter(lost, 5)], [0.3, lighter(lost, 5)], [1, `color-mix(in srgb, ${lost} 50%, var(--page))`]]),
		round("won-head", 15, [[0, "#fff"], [0.35, lighter(won, 72)], [1, lighter(won, tie ? 25 : 38)]]),
		round("lost-head", 11, [[0, lighter(lost, 75)], [0.4, lighter(lost, 25)], [1, lighter(lost, tie ? 25 : 5)]]),
		round("glow", 18 + 6 * power, [[0, lighter(won, 30)], [0.35, won, 0.5], [0.65, won, 0.15], [1, won, 0]]),
		svg("clipPath", { id: `${id}quarter` }, svg("path", { d: `M${quarter.join("L")}Z` })));

	const atImpact = (...children) => svg("g", { transform: `translate(0 ${-RIM})` }, ...children);
	const moving = (...children) => css(svg("g", { class: "front" }, ...children), { "--from": turn(half - home), "--over": turn(tie ? 0 : 2 + 3 * power) });
	const arm = (side, far, size, line, name) => css(svg("g", { class: "arm" },
		filled(svg("path", { d: strip(side * far, side * 6 * size, line) }), name),
		atImpact(filled(svg("path", { class: "dent", d: dented(side, size, line, order * 2 + side) }), `${name}-head`))), { "--off": turn(side * (half + 3)) });

	// Hört die andere Person zu dieser Zeit nie, gibt es keinen Zusammenstoß und keine Funken
	const some = (count, side, size, color) => Array.from({ length: silent || away < 1 ? 0 : count }, () =>
		[css(svg("path", { class: "spark", d: flight(side, size), pathLength: 1 }), { stroke: lighter(color, 58) }), side, size]);
	const sparks = tie ? [...some(5, -1, 0.85, won), ...some(5, 1, 0.85, lost)] : [...some(9, -1, 0.95 + 0.15 * power, won), ...some(3, 1, 0.6, lost)];
	const glow = filled(svg("circle", { class: "glow", r: 18 + 6 * power }), "glow");
	// Der Schein leuchtet genau beim Aufprall auf, dann beginnen die Funken. Ohne Animationen (reduced motion) bleiben sie stehen.
	glow.addEventListener("animationstart", () => sparks.forEach(([el, side, size]) => spray(el, side, size, performance.now(), resting)), { once: true });

	return css(svg("g", { class: "clash", transform: `rotate(${cut * DEG}) scale(${direction} 1)` }, defs,
		svg("path", { class: "track", d: strip(-home, away, 1.4) }),
		moving(atImpact(glow, ...sparks.map(([el]) => el))),
		svg("g", { "clip-path": `url(#${id}quarter)` }, moving(
			arm(1, away + home + 30, small, tie ? 1.7 : 1.3, "lost"),
			arm(-1, home + 30, big, tie ? 1.7 : 2.1, "won")))), { "--wait": `${0.2 + order * 0.35}s` });
}

// Der Auftritt beginnt erst, wenn die Uhr gut zu sehen ist (60 % der Uhr oder des Bildschirms). Ganz aus dem Bild steht alles still.
export function playInView(clock, resting) {
	new IntersectionObserver((entries) => {
		const { intersectionRatio, intersectionRect, rootBounds, isIntersecting } = entries.at(-1);
		if (intersectionRatio >= 0.6 || intersectionRect.height >= 0.6 * (rootBounds?.height ?? Infinity)) {
			clock.classList.add("live");
			const waiting = [...resting];
			resting.clear();
			waiting.forEach((again) => again());
		} else if (!isIntersecting) clock.classList.remove("live");
	}, { threshold: steps(20, (t) => t) }).observe(clock);
}
