// Außenring der gemeinsamen Uhr: Je Tageszeit prallen die Linien beider Personen zusammen. Wer vorn liegt, drückt die andere zurück,
// danach stehen die Linien still und nur an der Stoßstelle lebt es noch: Dort schmilzt das Metall, tropft und glimmt. Farben, Größen und Auftritt stehen in style.css.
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

// Vom Aufprall gestauchter Kopf, wie ein dicker Tropfen: vorn breit, hinten läuft er weich in die Linie. Er schaut nach rechts, die Stoßstelle liegt bei 0.
const DENT = [[-17, 1], [-13.8, 1.05], [-10.6, 3.2], [-7.8, 6.6], [-4.2, 7.9], [-1, 6.5], [0.9, 3.5], [1.5, 0], [1, -3.7], [-1.1, -6.9], [-4.6, -8.3], [-8.2, -6.7], [-11, -3.1], [-14, -1.05], [-17, -1]];
function dented(side, size, line, seed) {
	const points = DENT.map(([x, y], i) => {
		const neck = i < 2 || i > 12;
		const bump = neck ? 0 : Math.sin(seed * 7.3 + i * 2.1) * 0.45 * size; // jeder Kopf ist etwas anders verbeult
		return [-side * (x * size + bump * 0.6), (neck ? y * line : y * size + bump) + (x * size) ** 2 / (2 * RIM)]; // die Linie ist ein Bogen, der Kopf folgt ihm
	});
	const at = (i) => points[Math.max(0, Math.min(points.length - 1, i))];
	// weiche Kurve durch alle Punkte
	return `M${points[0]}${points.slice(1).map((end, i) => {
		const [before, start, after] = [at(i - 1), at(i), at(i + 2)];
		return `C${[...start.map((v, k) => v + (end[k] - before[k]) / 6), ...end.map((v, k) => v - (after[k] - start[k]) / 6), ...end].map((v) => v.toFixed(2)).join(" ")}`;
	}).join("")}Z`;
}

const between = (a, b) => a + Math.random() * (b - a);
// Ein Tropfen, der aus der Naht quillt: r = Radius, far = Abstand seiner Mitte, neck = wie viel Metall ihn noch hält (1 bis 0). Er hängt nach unten.
function drop(r, far, neck) {
	const from = neck > 0.02 ? -2 : far - r; // die Wurzel liegt unter den Köpfen
	const side = steps(28, (t) => {
		const y = from + (far + r - from) * t;
		const ball = Math.sqrt(Math.max(0, r * r - (y - far) ** 2));
		const thread = neck * (1.7 * Math.exp(-((y / 2.4) ** 2)) + 0.55 * (y < far ? 1 : 0));
		return [Math.cbrt(ball ** 3 + thread ** 3), y];
	});
	return `M${[...side, ...side.reverse().map(([x, y]) => [-x, y])].map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join("L")}Z`;
}
// Alles Lebendige an der Naht ist eine Funktion (now) => zeichnen. Nach jedem Ende würfelt sie Größe, Dauer und Pause neu.
const fighting = (now, impact) => now - impact < 1900; // solange beide ringen, quillt es stärker

// Quellen, dünner werden, abreißen, ein kurzes Stück fallen und dabei erkalten
function drip(el, size, hot, cold, impact) {
	let begin, swell, fall, r, hang;
	const roll = (now) => {
		const fight = fighting(now, impact);
		r = size * between(1.5, 2.5) * (fight ? 1.15 : 1);
		hang = r * between(1.5, 2.1);
		[swell, fall] = [between(1100, 2300) * (fight ? 0.45 : 1), between(420, 620)];
		begin = now + (fight ? between(0, 250) : between(150, 2600));
		el.style.opacity = 0;
	};
	roll(impact);
	return (now) => {
		if (now < begin) return;
		const t = Math.min(1, (now - begin) / swell);
		const u = Math.max(0, (now - begin - swell) / fall);
		if (u >= 1) return roll(now);
		const grown = t * t * (3 - 2 * t);
		el.setAttribute("d", drop(r * (0.35 + 0.65 * grown) * (1 - 0.3 * u), hang * grown + size * 7 * u * u, u ? Math.max(0, 0.35 - u * 3) : 1 - 0.65 * grown));
		el.style.fill = `color-mix(in oklab, ${cold} ${Math.round(100 * u)}%, ${hot})`;
		el.style.opacity = Math.min(1, t * 6, (1 - u) * 2.2);
	};
}
// Ein Glutkorn steigt aus der Naht, bleibt nah dran und verglüht
function cinder(el, side, size, impact) {
	let begin, length, x, y, bend, r;
	const roll = (now) => {
		const fight = fighting(now, impact);
		const angle = between(-1.25, 1.25) + (Math.random() < 0.5 ? 0 : Math.PI); // quer zum Ring, nie die Linien entlang
		const far = size * between(6, fight ? 13 : 10.5);
		[x, y, bend, r] = [Math.sin(angle) * far * 0.7 + side * 2, -Math.cos(angle) * far, between(-2.5, 2.5), between(0.55, 1.15)];
		[begin, length] = [now + (fight ? between(0, 300) : between(0, 2400)), between(600, 1500)];
		el.style.opacity = 0;
	};
	roll(impact);
	return (now) => {
		if (now < begin) return;
		const t = (now - begin) / length;
		if (t >= 1) return roll(now);
		const way = 1 - (1 - t) ** 3;
		el.setAttribute("transform", `translate(${(x * (0.3 + 0.7 * way) + bend * Math.sin(Math.PI * way)).toFixed(2)} ${(y * (0.4 + 0.6 * way)).toFixed(2)})`);
		el.setAttribute("r", (r * (1 - 0.6 * t)).toFixed(2));
		el.style.opacity = Math.min(1, t * 5, (1 - t) * 1.6);
	};
}
// Die Naht leuchtet heller und dunkler. Drei Schwingungen, deren Zeiten nie zusammenpassen: kein Takt
function breathe(el) {
	const [a, b, c] = [between(700, 1100), between(290, 430), between(1700, 2600)];
	return (now) => (el.style.opacity = (0.78 + 0.11 * Math.sin(now / a) + 0.06 * Math.sin(now / b) + 0.05 * Math.sin(now / c)).toFixed(2));
}

let clashes = 0;
// Ein Viertel des Rings von Winkel `from` bis `to`, geteilt bei `cut`. ahead = Vorsprung der ersten Person (-1 bis 1, 0 = gleich),
// silent = zu dieser Tageszeit hört niemand, living = Menge für alles, was sich danach noch bewegt, siehe playInView().
// Es wird so gedreht und gespiegelt, dass der Gewinner von links nach rechts drückt. Beide Linien sitzen in einer gemeinsam
// gedrehten Gruppe und das Viertel schneidet sie ab: So kann beim Drücken keine Farbe stehen bleiben.
export function clash({ from, to, cut, ahead, silent, colors, order, living }) {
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
		along("won", -home, 0, [[0, won], [0.55, won], [0.86, lighter(won, 20)], [1, lighter(won, 20)]]),
		along("lost", 0, Math.max(60, away), tie ? [[0, lighter(lost, 20)], [0.14, lighter(lost, 20)], [0.45, lost], [1, lost]] : [[0, lost], [0.4, lost], [1, `color-mix(in srgb, ${lost} 50%, var(--page))`]]),
		round("won-head", 17, [[0, "#fff"], [0.16, lighter(won, 92)], [0.42, lighter(won, 48)], [0.7, lighter(won, 22)], [1, lighter(won, 20)]]),
		round("lost-head", tie ? 17 : 11, tie ? [[0, "#fff"], [0.16, lighter(lost, 92)], [0.42, lighter(lost, 48)], [0.7, lighter(lost, 22)], [1, lighter(lost, 20)]] : [[0, lighter(lost, 88)], [0.3, lighter(lost, 45)], [0.8, lost], [1, lost]]),
		round("glow", 14 + 3 * power, [[0, lighter(won, 45)], [0.45, won, 0.55], [0.72, won, 0.14], [1, won, 0]]),
		round("seam", 1, [[0, "#fff"], [0.45, lighter(won, 94)], [1, lighter(won, 60), 0]]),
		svg("clipPath", { id: `${id}quarter` }, svg("path", { d: `M${quarter.join("L")}Z` })));

	const atImpact = (...children) => svg("g", { transform: `translate(0 ${-RIM})` }, ...children);
	const moving = (...children) => css(svg("g", { class: "front" }, ...children), { "--from": turn(half - home), "--over": turn(tie ? 0 : 2 + 3 * power) });
	const arm = (side, far, size, line, name) => css(svg("g", { class: "arm" },
		filled(svg("path", { d: strip(side * far, side * 6 * size, line) }), name),
		atImpact(filled(svg("path", { class: "dent", d: dented(side, size, line, order * 2 + side) }), `${name}-head`))), { "--off": turn(side * (half + 3)) });

	// Hört die andere Person zu dieser Zeit nie, gibt es keinen Zusammenstoß und nichts schmilzt
	const meet = !silent && away >= 1;
	// Unten auf dem Bildschirm, umgerechnet in die gedrehte und gespiegelte Gruppe. Stünde die Linie senkrecht, liefe der Tropfen sonst an ihr entlang.
	const [downX, downY] = [direction * Math.sin(cut), Math.cos(cut)];
	const lean = Math.atan2(-downX, downY + Math.sign(downY || 1)) * DEG;
	const flows = meet ? [[0, 1], [between(1.4, 2.2) * (Math.random() < 0.5 ? -1 : 1), 0.7]].map(([x, part]) => [css(svg("path", { class: "drop", d: drop(1.9 * big, 3.4 * big, 0.5), transform: `translate(${x} ${Math.sign(downY || 1) * 4.6 * big}) rotate(${lean})` }), { fill: lighter(won, 78) }), part]) : [];
	const cinders = meet ? Array.from({ length: 6 }, (_, i) => [css(svg("circle", { class: "cinder", r: 0.9 }), { fill: lighter(i % 3 ? won : lost, 62) }), i % 3 ? -1 : 1]) : [];
	const seam = meet && svg("g", { class: "seam" }, filled(svg("circle", { r: 1, transform: `scale(${3 * big} ${6.4 * big})` }), "seam"));
	const glow = filled(svg("circle", { class: "glow", r: 14 + 3 * power }), "glow");
	// Der Schein leuchtet genau beim Aufprall auf, dann beginnt es zu tropfen. Ohne Animationen (reduced motion) hängt ein Tropfen still.
	glow.addEventListener("animationstart", () => {
		const now = performance.now();
		for (const [el, part] of flows) living.add(drip(el, big * part, lighter(won, 82), won, now));
		for (const [el, side] of cinders) living.add(cinder(el, side, big, now));
		if (seam) living.add(breathe(seam));
	}, { once: true });

	return css(svg("g", { class: "clash", transform: `rotate(${cut * DEG}) scale(${direction} 1)` }, defs,
		svg("path", { class: "track", d: strip(-home, away, 1.4) }),
		moving(atImpact(glow, ...flows.map(([el]) => el))),
		svg("g", { "clip-path": `url(#${id}quarter)` }, moving(
			arm(1, away + home + 30, small, tie ? 1.7 : 1.3, "lost"),
			arm(-1, home + 30, big, tie ? 1.7 : 2.1, "won"))),
		moving(atImpact(...(seam ? [seam] : []), ...cinders.map(([el]) => el)))), { "--wait": `${0.2 + order * 0.35}s` });
}

// Der Auftritt beginnt erst, wenn die Uhr gut zu sehen ist (60 % der Uhr oder des Bildschirms). Ganz aus dem Bild steht alles still.
export function playInView(clock, living) {
	let running = false;
	const tick = (now) => {
		if (!clock.isConnected || !clock.classList.contains("live")) return (running = false);
		living.forEach((step) => step(now));
		setTimeout(requestAnimationFrame, 40, tick); // Zähes braucht nicht mehr Bilder, so bleibt der Rechner kühl
	};
	new IntersectionObserver((entries) => {
		const { intersectionRatio, intersectionRect, rootBounds, isIntersecting } = entries.at(-1);
		if (intersectionRatio >= 0.6 || intersectionRect.height >= 0.6 * (rootBounds?.height ?? Infinity)) {
			clock.classList.add("live");
			if (!running) running = Boolean(requestAnimationFrame(tick));
		} else if (!isIntersecting && clock.classList.contains("live")) {
			clock.classList.remove("live");
			clock.classList.add("over"); // Auch angehaltene Animationen kosten bei jedem Bild Rechenzeit: danach gilt der fertige Zustand
		}
	}, { threshold: steps(20, (t) => t) }).observe(clock);
}
