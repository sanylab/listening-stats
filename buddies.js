// Begleitschwarm: eine weiche Masse aus Punkten, wie ein Starenschwarm am Abend. Kein Punkt entscheidet selbst etwas: Jeder hat seinen Platz
// in einer Wolke, die sich dreht, faltet und atmet, und läuft der gemeinsamen Mitte unterschiedlich weit hinterher. Zieht sie los, dehnt
// sich die Masse, wird sie langsam, ballt sie sich. Alles sind Federn und Wellen, es gibt keine Wand und keinen Knick.
// Sie lebt auf der Seite, nicht auf dem Bildschirm: Beim Scrollen bleibt sie, wo sie ist, und fliegt dann aus eigener Kraft hinterher.

const STEP = 1 / 60;
const LAG = 72; // so viele Schritte hängt der letzte Punkt höchstens zurück
const OUT = 420; // so weit neben dem Bild ist von ihr nichts mehr zu sehen
const between = (a, b) => a + Math.random() * (b - a);

// size = Halbmesser der ruhenden Wolke. Orte zählen in der Seite
export function mass(n, size) {
	const [x, y, vx, vy, deep] = Array.from({ length: 5 }, () => new Float32Array(n)); // deep = vorn 1, hinten -1
	const own = Array.from({ length: n }, () => {
		const [far, turn, up] = [Math.random() ** 0.6, Math.random() * 7, between(-1, 1)]; // Platz in der Kugel, innen dichter
		const flat = Math.sqrt(1 - up * up) * far;
		return { a: Math.cos(turn) * flat, b: up * far, c: Math.sin(turn) * flat, late: 2 + Math.random() ** 1.4 * (LAG - 4), beat: Math.random() * 7, dx: 0, dy: 0, wx: 0, wy: 0 };
	});
	// Zwei Federn hintereinander: Das Ziel springt, der Zug dorthin wächst trotzdem weich an. x zählt in Breiten, y in Pixeln der Seite
	const [goal, lead, middle] = [0, 1, 2].map(() => ({ x: 0, y: 0, vx: 0, vy: 0 }));
	const trail = new Float32Array(LAG * 2);
	let [head, time, rest, until, side, crossing] = [0, between(0, 60), 0, 0, Math.random() < 0.5 ? 0 : 1, false];
	let seen; // so weit war zuletzt gescrollt
	let pace = 0; // Tempo des Scrollens, geglättet
	let long = 1; // Anteil der Verspätung, der gerade gilt

	const pull = (from, to, force, haste) => {
		for (const [at, v, f] of [["x", "vx", force], ["y", "vy", force * haste]]) {
			from[v] += ((to[at] - from[at]) * f * f - from[v] * 2 * f) * STEP;
			from[at] += from[v] * STEP;
		}
	};
	const move = (by) => {
		lead.y += by;
		middle.y += by;
		for (let i = 1; i < trail.length; i += 2) trail[i] += by;
	};
	// Meist zieht sie am Rand auf und ab, ab und zu in großem Bogen über die Seite
	function choose(place) { // place = Höhe im Bild von 0 bis 1
		if (crossing) side = 1 - side;
		crossing = !crossing && Math.random() < 0.24;
		goal.x = crossing ? between(0.42, 0.58) : side ? between(0.86, 0.97) : between(0.03, 0.14);
		goal.y = crossing ? (place > 0.5 ? between(0.15, 0.3) : between(0.7, 0.85)) : between(0.18, 0.84);
		until = time + (crossing ? 1.9 : between(2.6, 6.5));
	}
	return {
		x, y, vx, vy, deep,
		shift(by) { // die Seite ist gesprungen, der Schwarm soll auf dem Bildschirm bleiben
			if (seen === undefined) return;
			seen += by;
			move(by);
			for (let i = 0; i < n; i++) y[i] += by;
		},
		// mouse zählt im Bildschirm
		step(dt, { width, height, scroll, mouse }) {
			if (seen === undefined) {
				seen = scroll;
				choose(0.5);
				for (const one of [lead, middle]) [one.x, one.y] = [side ? 1.2 : -0.2, scroll + goal.y * height];
				for (let i = 0; i < LAG; i++) trail.set([middle.x, middle.y], i * 2);
			}
			if (dt) pace += (Math.max(-2500, Math.min(2500, (scroll - seen) / dt)) - pace) * (1 - Math.exp(-dt * 5));
			seen = scroll;
			for (rest += dt; rest >= STEP; rest -= STEP) {
				time += STEP;
				if (time > until) choose((middle.y - scroll) / height);
				// Wird gescrollt, zielt sie voraus und beeilt sich, je weiter sie zurück ist, und schlängelt sich dabei
				const there = scroll + goal.y * height + pace * 0.75;
				const haste = 1 + Math.min(1, Math.abs(there - middle.y) / height);
				pull(lead, { x: goal.x + Math.sin(time * 1.7) * (haste - 1) * 0.05, y: there }, 1.5, haste);
				pull(middle, lead, 2.1, haste);
				head = (head + 1) % LAG;
				trail.set([middle.x, middle.y], head * 2);
			}
			// Weit abgehängt rückt sie ungesehen bis kurz vor den Bildrand nach und fliegt von dort herein
			const [above, below] = [scroll - OUT - middle.y, middle.y - scroll - height - OUT];
			if (above > 0) move(above);
			else if (below > 0) move(-below);
			const t = time + rest;
			const [spin, tilt, curl] = [t * 0.42 + 1.1 * Math.sin(t * 0.21), t * 0.29 + 0.9 * Math.sin(t * 0.17 + 2), 1.5 * Math.sin(t * 0.37)];
			const [wide, high] = [size * (1.15 + 0.35 * Math.sin(t * 0.47)), size * (0.8 + 0.25 * Math.sin(t * 0.61 + 1))];
			long += (1 / Math.hypot(1, middle.vy / 250) - long) * (1 - Math.exp(-dt * 3)); // in schnellem Flug zieht sie sich lang, aber nicht über das ganze Bild
			const ease = 1 - Math.exp(-dt * 30);
			for (let i = 0; i < n; i++) {
				const p = own[i];
				// Platz in der Wolke: verdreht, gekippt, gefaltet
				const angle = spin + p.b * curl;
				const [a, c] = [p.a * Math.cos(angle) - p.c * Math.sin(angle), p.a * Math.sin(angle) + p.c * Math.cos(angle)];
				const [b, z] = [p.b * Math.cos(tilt) - c * Math.sin(tilt), p.b * Math.sin(tilt) + c * Math.cos(tilt)];
				const thick = 1 + 0.22 * Math.sin(a * 2.6 + t * 1.3); // Verdichtungen laufen hindurch
				const px = a * wide * thick + Math.sin(b * 2.2 + t * 0.7) * size * 0.3 + Math.sin(t * 1.9 + p.beat) * 2;
				const py = b * high * thick + Math.sin(a * 2.4 + t * 0.9) * size * 0.45 + Math.cos(t * 1.7 + p.beat * 2) * 2;
				const back = 1 + (p.late - 1) * long - rest / STEP;
				const [k, part] = [Math.floor(back), back - Math.floor(back)];
				const [now, before] = [((head - k + LAG) % LAG) * 2, ((head - k - 1 + LAG) % LAG) * 2];
				const sx = (trail[now] + (trail[before] - trail[now]) * part) * width + px;
				const sy = trail[now + 1] + (trail[before + 1] - trail[now + 1]) * part + py - scroll;
				// Um den Zeiger fließt sie herum
				const [mx, my] = [sx - mouse.x, sy - mouse.y];
				const near = mx * mx + my * my;
				const push = near < 90000 ? (110 * Math.exp(-near / 14000)) / (Math.sqrt(near) + 25) : 0;
				p.wx += ((mx * push - p.dx) * 36 - p.wx * 12) * dt;
				p.wy += ((my * push - p.dy) * 36 - p.wy * 12) * dt;
				p.dx += p.wx * dt;
				p.dy += p.wy * dt;
				const [nx, ny] = [sx + p.dx, sy + p.dy + scroll];
				if (dt && x[i]) { // für die Streckung in Flugrichtung
					vx[i] += ((nx - x[i]) / dt - vx[i]) * ease;
					vy[i] += ((ny - y[i]) / dt - vy[i]) * ease;
				}
				[x[i], y[i], deep[i]] = [nx, ny, z];
			}
		},
	};
}
