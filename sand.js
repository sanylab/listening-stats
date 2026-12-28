// Sandhaufen am Ende der Seite: Jedes Korn fliegt frei mit Schwerkraft oder liegt in einem Feld eines feinen Rasters. Liegende Körner
// rutschen nach, sobald unter ihnen Platz wird, und bleiben sonst, wie sie fallen. Orte zählen ab der linken oberen Ecke des Kastens.
const PULL = 1500; // Schwerkraft in Pixeln je s²
const DRAG = 0.5; // Luftwiderstand je s
const limit = (value, most) => Math.max(-most, Math.min(most, value));
// Tempo, das ein Punkt bekommt, wenn ihn der Zeiger trifft: in dessen Richtung, etwas gestreut und angehoben.
// (dx, dy) = Weg des Zeigers der Länge long, close = 1 mitten auf dem Weg, 0 am Rand
function knock(dx, dy, long, speed, close) {
	const power = speed * close ** 0.6;
	return [limit((dx / long) * power * (0.25 + Math.random() * 0.8) + (Math.random() - 0.5) * power * 0.4, 1700),
		limit((dy / long) * power * (0.2 + Math.random() * 0.5) - power * (0.08 + Math.random() * 0.52), 1300)];
}
// Antippen: rundherum weg und nach oben
const pop = (dx, dy, far) => [(dx / far) * (120 + Math.random() * 260), (dy / far) * 120 - (240 + Math.random() * 380) * (1 - far / 90)];
export const reachOf = (speed) => 24 + Math.min(34, speed * 0.02);
const [FLY, SLIDE, SLEEP, WAIT] = [0, 1, 2, 3];
const THROW = 3; // so viele Sekunden lang wird geworfen
const CLOD = 170; // Körner je Wurf
const BOUNCE = 0.8; // 0,5 = Körner bleiben beim Zusammenstoß aneinander, 1 = sie prallen voll ab
const ROUNDS = 2; // so oft je Schritt wird Platz geschaffen

// weights = Höhe der Dünen über die Breite, grain = Abstand liegender Körner, old = Haufen vor einer Änderung der Breite
export function heap(width, height, weights, count, grain, old) {
	const [cols, rows] = [Math.max(1, Math.floor(width / grain)), Math.floor(height / grain)];
	const S = width / cols;
	const grid = new Int32Array(cols * rows).fill(-1);
	const [x, y, vx, vy, jx, jy] = Array.from({ length: 6 }, () => new Float32Array(count));
	const [cell, state] = [new Int32Array(count).fill(-1), new Uint8Array(count)];
	const rand = Math.random;
	const total = weights.reduce((a, b) => a + b, 0) || 1;
	const begin = new Float32Array(count);
	let hits = 0; // Körner, die seit der letzten Abfrage aufgeschlagen sind
	let [clock, calm] = [0, 0]; // calm = so lange rutschen nur noch einzelne
	// Schübe Sand, abwechselnd von links und rechts geworfen, meist auf die nähere Hälfte. Jeder landet dort, wo seine Körner hingehören
	const clods = Array.from({ length: Math.ceil(count / CLOD) }, (_, c, half = (c + 0.5) * CLOD < count / 2) => ({ left: rand() < 0.2 ? !half : half, y: height - 130 - rand() * 170, time: rand() * 0.15 }));
	clods.map((c) => [rand(), c]).sort((a, b) => a[0] - b[0]).forEach(([, c], i) => { c.at = (i / clods.length) * THROW; });
	const near = () => (rand() + rand() + rand() - 1.5) * Math.max(34, grain * 11); // ein Klumpen braucht im Flug so viel Platz wie im Haufen
	for (let i = 0, k = 0, sum = weights[0]; i < count; i++) {
		while (k < weights.length - 1 && ((i + 0.5) / count) * total > sum) sum += weights[++k];
		x[i] = old ? (old.x[i] * width) / old.width : Math.min(width - 3, Math.max(3, ((k + rand() * 1.6 - 0.3) / weights.length) * width));
		if (old) y[i] = old.y[i];
		else {
			const { left, at, time, y: high } = clods[limit(Math.floor(i / CLOD + rand() - 0.5), clods.length - 1)] ?? clods[0];
			const [aim, from] = [x[i], left ? near() - 60 : width + 60 + near()];
			const long = 0.95 + (Math.abs(aim - from) / width) * 0.4 + time + rand() * 0.05;
			[x[i], y[i]] = [from, high + near()];
			vx[i] = ((aim - from) * DRAG) / (1 - Math.exp(-DRAG * long));
			vy[i] = (height - 30 - y[i]) / long - (PULL * long) / 2;
			begin[i] = at + rand() * 0.07;
			state[i] = WAIT;
		}
		jx[i] = (rand() - 0.5) * 0.8 * grain;
		jy[i] = (rand() - 0.5) * 0.68 * grain;
	}
	const free = (c, k) => c >= 0 && c < cols && k >= 0 && k < rows && grid[c + k * cols] < 0;
	const rouse = (c, k) => {
		const i = c >= 0 && c < cols && k < rows ? grid[c + k * cols] : -1;
		if (i >= 0 && state[i] === SLEEP) state[i] = SLIDE;
	};
	function lift(i) {
		const [c, k] = [cell[i] % cols, Math.floor(cell[i] / cols)];
		grid[cell[i]] = cell[i] = -1;
		for (let d = -2; d <= 2; d++) { rouse(c + d, k + 1); rouse(c + d, k); }
	}
	// Legt ein Korn ab: von dort rollt es gleich bis dahin, wo es Halt hat, sonst wüchsen Türme
	function put(i, c, k) {
		for (let tries = 0; k && tries < 60; tries++) {
			const side = rand() < 0.5 ? -1 : 1;
			const to = [0, side, -side].find((d) => free(c + d, k - 1) && (!d || free(c + d, k)));
			if (to === undefined) break;
			c += to;
			k--;
		}
		cell[i] = c + k * cols;
		grid[cell[i]] = i;
		state[i] = SLIDE;
	}
	function fly(i, dt) {
		vy[i] += PULL * dt;
		vx[i] *= 1 - DRAG * dt;
		x[i] += vx[i] * dt;
		y[i] += vy[i] * dt;
		if (x[i] < 2 && vx[i] < 0) { x[i] = 2; vx[i] = Math.abs(vx[i]) * 0.5; }
		if (x[i] > width - 2 && vx[i] > 0) { x[i] = width - 2; vx[i] = -Math.abs(vx[i]) * 0.5; }
		if (x[i] < 0 || x[i] > width) { // noch neben dem Bild
			if (y[i] < height) return;
			x[i] = x[i] < 0 ? 2 : width - 2; // draußen zusammengestoßen und zu kurz geflogen
		}
		const c = Math.min(cols - 1, Math.floor(x[i] / S));
		let k = Math.floor((height - y[i]) / grain);
		if (k >= rows || (k >= 0 && free(c, k))) return;
		if (k >= 0 && vy[i] < 0) { // aufwärts reißt es mit, was im Weg liegt, und wird dabei langsamer
			const j = grid[c + k * cols];
			if (vy[i] > -140 || state[j] === FLY) return;
			lift(j);
			state[j] = FLY;
			[vx[j], vy[j]] = [vx[i] * 0.6 + (rand() - 0.5) * 60, vy[i] * 0.6];
			vx[i] *= 0.7;
			vy[i] *= 0.7;
			return;
		}
		k = Math.max(0, k);
		// mitten im Haufen: an die nächste freie Stelle seiner Oberfläche
		let [best, cost, top] = [c, Infinity, k];
		for (let d = -8; d <= 8; d++) {
			if (c + d < 0 || c + d >= cols) continue;
			let up = k;
			while (up < rows && !free(c + d, up)) up++;
			if (up < rows && up - k + Math.abs(d) < cost) [best, cost, top] = [c + d, up - k + Math.abs(d), up];
		}
		if (cost === Infinity) return;
		hits++;
		k = top;
		const speed = Math.abs(vx[i]) + Math.abs(vy[i]);
		if (speed < 260) return put(i, best, k);
		if (best !== c) x[i] = (best + 0.5) * S;
		y[i] = height - (k + 0.5) * grain;
		vy[i] = -Math.abs(vy[i]) * (0.1 + rand() * 0.22);
		vx[i] = vx[i] * 0.55 + (rand() - 0.5) * speed * 0.22;
	}
	// Auch in der Luft braucht jedes Korn seinen Platz: Zu nahe schieben sich auseinander, sonst schrumpfte der Sand im Flug zu Klumpen
	const [wide, high] = [Math.ceil(width / grain) + 60, Math.ceil(height / grain) + 60];
	const [first, next] = [new Int32Array(wide * high), new Int32Array(count)];
	function spread() {
		first.fill(-1);
		for (let i = 0; i < count; i++) if (state[i] === FLY) {
			const [c, k] = [Math.floor(x[i] / grain) + 30, Math.floor(y[i] / grain) + 30];
			if (c < 1 || c >= wide - 1 || k < 1 || k >= high - 1) continue;
			for (let row = -1; row <= 1; row++) for (let col = -1; col <= 1; col++) for (let j = first[c + col + (k + row) * wide]; j >= 0; j = next[j]) {
				let [dx, dy] = [x[i] - x[j], y[i] - y[j]];
				let far = Math.hypot(dx, dy);
				if (far >= grain) continue;
				if (far < 0.01) [dx, dy, far] = [rand() - 0.5, rand() - 0.5, 0.5];
				[dx, dy] = [dx / far, dy / far];
				const push = (grain - far) * 0.5;
				x[i] += dx * push;
				y[i] += dy * push;
				x[j] -= dx * push;
				y[j] -= dy * push;
				const meet = ((vx[i] - vx[j]) * dx + (vy[i] - vy[j]) * dy) * BOUNCE;
				if (meet >= 0) continue; // sie fliegen schon auseinander
				vx[i] -= dx * meet;
				vy[i] -= dy * meet;
				vx[j] += dx * meet;
				vy[j] += dy * meet;
			}
			next[i] = first[c + k * wide];
			first[c + k * wide] = i;
		}
	}
	function slide(i, dt) {
		const [c, k] = [cell[i] % cols, Math.floor(cell[i] / cols)];
		const [tx, ty] = [(c + 0.5) * S + jx[i], height - (k + 0.5) * grain + jy[i]];
		const near = 1 - Math.exp(-dt * 16);
		x[i] += (tx - x[i]) * near;
		y[i] += (ty - y[i]) * near;
		if (Math.abs(tx - x[i]) + Math.abs(ty - y[i]) > 3) return;
		if (k && free(c, k - 1)) {
			lift(i);
			state[i] = FLY;
			vx[i] = vy[i] = 0;
			return;
		}
		// steiler als etwa 30 Grad bleibt Sand nicht liegen
		const side = rand() < 0.5 ? -1 : 1;
		if (k) for (const d of [side, -side]) {
			const to = !free(c + d, k) ? 0 : free(c + d, k - 1) ? d : free(c + 2 * d, k) && free(c + 2 * d, k - 1) && rand() < 0.6 ? 2 * d : 0;
			if (!to) continue;
			lift(i);
			return put(i, c + to, k - 1);
		}
		if (Math.abs(tx - x[i]) + Math.abs(ty - y[i]) < 0.3) state[i] = SLEEP;
	}
	function toss(i, [sideways, up]) {
		if (state[i] === WAIT) return;
		if (cell[i] >= 0) lift(i);
		state[i] = FLY;
		[vx[i], vy[i]] = [sideways, up];
	}
	return {
		x, y, width, weights, grain, cell, state,
		landed() {
			const n = hits;
			hits = 0;
			return n;
		},
		// Ein Schritt. Liefert, ob sich noch etwas bewegt
		step(time) {
			let awake = 0;
			for (let left = Math.min(time, 0.05); left > 0; left -= 0.012) {
				const dt = Math.min(left, 0.012);
				awake = 0;
				clock += dt;
				for (let i = 0; i < count; i++) if (state[i] !== SLEEP) {
					awake++;
					if (state[i] === WAIT) {
						if (clock > begin[i]) state[i] = FLY;
					} else if (state[i] === FLY) fly(i, dt);
					else slide(i, dt);
				}
				if (awake) for (let round = 0; round < ROUNDS; round++) spread();
			}
			calm = awake > count / 50 ? 0 : calm + time;
			if (calm > 1.5) for (let i = 0; i < count; i++) if (state[i] === SLIDE) state[i] = SLEEP; // sonst rieseln an hohen Haufen noch lange einzelne nach
			return awake > 0;
		},
		// Der Zeiger fährt in time Sekunden von a nach b durch den Sand: je schneller, desto weiter fliegt er
		sweep(ax, ay, bx, by, time) {
			const [dx, dy] = [bx - ax, by - ay];
			const long = Math.hypot(dx, dy);
			const speed = Math.min(2600, long / time);
			if (speed < 25) return;
			const reach = reachOf(speed);
			for (let i = 0; i < count; i++) {
				const part = Math.min(1, Math.max(0, ((x[i] - ax) * dx + (y[i] - ay) * dy) / (long * long)));
				const far = Math.hypot(x[i] - ax - dx * part, y[i] - ay - dy * part);
				if (far > reach) continue;
				toss(i, knock(dx, dy, long, speed, 1 - far / reach));
			}
		},
		// Tippen: ein kleiner Krater
		tap(px, py) {
			for (let i = 0; i < count; i++) {
				const [dx, dy] = [x[i] - px, y[i] - py];
				const far = Math.hypot(dx, dy) || 1;
				if (far < 62) toss(i, pop(dx, dy, far));
			}
		},
	};
}
