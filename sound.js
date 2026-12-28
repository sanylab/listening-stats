// Klänge (Entwurf C „Tiefes Holz“): kurze, tiefe Tupfer, alles im Browser erzeugt, keine Dateien.
// Ton ist an, sobald der Besucher einmal geklickt oder getippt hat (vorher erlaubt der Browser keinen), abschaltbar oben.
// Klang = [Art ('t' Ton, 's' stehender Ton, 'n' Rauschen), Frequenz von, bis, Dauer s, Pegel]. Ereignis = Gruppen [Anzahl, Start s, Zeitraum s, Klang]
export const SOUNDS = {
	// Alles mit Punkten ist leise, weil es ständig passiert, damit Klicks auffallen
	dot: [[40, 0, 2, ["t", 200, 420, 0.06, 0.09]]], // Ankunft der Punkte
	kick: [[5, 0, 0.35, ["t", 85, 120, 0.11, 0.14]]], // Punkte wegstoßen: dumpf (mit der Maus einzeln, siehe tap)
	swarm: [[1, 0, 0, ["t", 100, 150, 0.09, 0.1]]], // Maus im Begleitschwarm
	grain: [[1, 0, 0, ["n", 250, 600, 0.06, 0.3]]], // Sandkörner, die aufschlagen (siehe motion.js)
	chime: [[1, 0, 0, ["s", 440, 440, 0.4, 0.28]], [1, 0, 0, ["s", 1190, 1190, 0.14, 0.09]]], // Zeiger der Uhr: Glas, siehe chime()
	hover: [[1, 0, 0, ["t", 210, 210, 0.07, 0.14]]], // Maus über Links, Songs, Reitern
	tab: [[1, 0, 0, ["t", 165, 165, 0.12, 0.35]]], // Klick
};
export const SCALE = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2, 3, 10 / 3]; // Tonleiter beim Überfahren und für den Zeiger der Uhr
const VOLUME = 0.17; // wie in der Hörprobe
const [MAX_VOICES, GAP] = [24, 60]; // höchstens zugleich, und Mindestabstand einzelner Tupfer in ms

let on = true, ctx, out, noise, voices = 0;
const until = {}; // Ereignis -> so lange läuft es noch, damit zehn Zeilen nicht zehnmal dasselbe spielen
const last = {};

export function ready() {
	if (!on || globalThis.document?.hidden !== false || navigator.userActivation?.hasBeenActive === false) return false;
	if (!ctx) {
		ctx = new AudioContext();
		const soft = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 2200 }); // hält alles dumpf
		const limit = new DynamicsCompressorNode(ctx, { threshold: -18, ratio: 12 });
		out = new GainNode(ctx, { gain: VOLUME });
		out.connect(soft).connect(limit).connect(ctx.destination);
		noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
		const data = noise.getChannelData(0);
		for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
	}
	if (ctx.state !== "running") ctx.resume().catch(() => {});
	return true;
}

function voice([kind, lo, hi, dur, level], at, pitch = 1, strength = 1) {
	const f = (lo + Math.random() * (hi - lo)) * pitch;
	const env = new GainNode(ctx, { gain: 0 });
	env.gain.setValueAtTime(0, at);
	env.gain.linearRampToValueAtTime(level * strength, at + 0.006);
	env.gain.exponentialRampToValueAtTime(0.001, at + dur);
	let source;
	if (kind === "n") {
		const band = new BiquadFilterNode(ctx, { type: "bandpass", frequency: f, Q: 0.9 });
		source = new AudioBufferSourceNode(ctx, { buffer: noise });
		source.connect(band).connect(env);
		source.start(at, Math.random() * 0.5);
	} else {
		source = new OscillatorNode(ctx, { frequency: f });
		if (kind === "t") {
			source.frequency.setValueAtTime(f * 1.15, at);
			source.frequency.exponentialRampToValueAtTime(f, at + dur / 2);
		}
		source.connect(env);
		source.start(at);
	}
	env.connect(out);
	source.stop(at + dur + 0.02);
	return source;
}

// Ein ganzes Ereignis, in wait Sekunden
export function cue(name, wait = 0) {
	if (!ready() || ctx.currentTime + wait < (until[name] ?? 0)) return;
	const begin = ctx.currentTime + wait + 0.02;
	for (const [count, start, span, sound] of SOUNDS[name]) {
		for (let i = 0; i < count; i++) voice(sound, begin + start + span * (i / count) ** 0.8 + Math.random() * 0.04);
		until[name] = Math.max(until[name] ?? 0, begin + start + span);
	}
}

// Ein einzelner Tupfer, für alles, was der Zeiger anstößt
export function tap(name, pitch, strength) {
	const now = performance.now();
	if (now - (last[name] ?? -GAP) < GAP || !ready() || voices >= MAX_VOICES) return false;
	last[name] = now;
	voices++;
	voice(SOUNDS[name][0][3], ctx.currentTime + 0.01, pitch, strength).onended = () => voices--;
	return true;
}

// Der Zeiger der Uhr läuft die Tonleiter hinauf, sein letzter Ton klingt lange aus. Hohe Töne leiser, damit es nicht schrill wird
export function chime(step) {
	if (!ready()) return false;
	const pitch = SCALE[step];
	const long = step === SCALE.length - 1 ? 3.5 : 1;
	for (const [, , , [kind, lo, hi, dur, level]] of SOUNDS.chime) voice([kind, lo, hi, dur * long, level], ctx.currentTime + 0.01, pitch, pitch ** -0.4);
	return true;
}

// Weiches Rauschen für Menü und Schwarm: dumpf gefiltert, ohne Anschlag
function hiss() {
	const source = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
	const filter = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 200 });
	const env = new GainNode(ctx, { gain: 0 });
	source.connect(filter).connect(env).connect(out);
	return { source, filter, env };
}

// Wusch: ein Menü klappt auf oder wird gewählt
export function swish() {
	if (!ready()) return;
	const { source, filter, env } = hiss();
	const at = ctx.currentTime + 0.01;
	filter.frequency.setValueAtTime(200, at);
	filter.frequency.exponentialRampToValueAtTime(800, at + 0.45);
	filter.frequency.exponentialRampToValueAtTime(220, at + 0.95);
	env.gain.setValueAtTime(0, at);
	env.gain.linearRampToValueAtTime(0.28, at + 0.38);
	env.gain.linearRampToValueAtTime(0, at + 0.95);
	source.start(at, Math.random() * 0.5);
	source.stop(at + 0.97);
}

// Dauerrauschen des Begleitschwarms, speed 0 (still) bis 1 (schnell). Ohne neue Meldung verklingt es.
let breeze, blown = 0;
export function wind(speed) {
	const now = performance.now();
	if (now - blown < 80 || (!breeze && !speed) || !ready()) return;
	blown = now;
	if (!breeze) (breeze = hiss()).source.start();
	const { filter, env } = breeze;
	const t = ctx.currentTime;
	env.gain.cancelScheduledValues(t);
	env.gain.setTargetAtTime(0.07 * speed ** 1.3, t, 0.25);
	env.gain.setTargetAtTime(0, t + 0.2, 0.3);
	filter.frequency.setTargetAtTime(150 + 400 * speed, t, 0.2);
}

if (globalThis.document) {
	try {
		on = localStorage.getItem("ton") !== "0";
	} catch {}
	const button = document.getElementById("sound");
	// Ton gibt es erst nach einem Klick oder Tipp. Bis dahin steht der Knopf auf „off“, und der erste Druck darauf schaltet ein statt aus
	let started = false;
	const label = () => (button.textContent = on && started ? "Sound on" : "Sound off");
	const start = (e) => {
		if (started || e.target === button || !ready()) return;
		started = true;
		label();
	};
	for (const type of ["pointerup", "keydown", "click"]) addEventListener(type, start, true);
	label();
	button.addEventListener("click", () => {
		if (on && !started) {
			started = true;
			label();
			return void tap("tab");
		}
		started = true;
		on = !on;
		try {
			localStorage.setItem("ton", on ? "1" : "0");
		} catch {}
		label();
		if (on) tap("tab");
		else ctx?.suspend();
	});
	addEventListener("click", (e) => {
		if (e.target.closest?.(".period :is(button, li)")) swish();
		else if (e.target !== button && e.target.closest?.("a, button, summary, [role=option]")) tap("tab");
	}, true);
	addEventListener("change", (e) => (e.target.closest?.("select") ? swish() : tap("tab")), true);
	addEventListener("pointerdown", (e) => !e.target.closest?.("option") && e.target.closest?.("select") && swish(), true); // ein Menü öffnet ohne "click"
	let [over, scrolled, step, hovered] = [null, -999, 0, 0];
	addEventListener("scroll", () => (scrolled = performance.now()), { passive: true, capture: true });
	addEventListener("pointerover", (e) => {
		const next = e.pointerType === "mouse" ? e.target.closest?.("a, button, summary, option, select, [role=option]") : null;
		const now = performance.now();
		if (next && next !== over && now - scrolled > 150) { // nicht, wenn nur die Seite unter der Maus durchläuft
			if (now - hovered > 800) step = 0; // nach einer Pause wieder von unten
			if (tap("hover", SCALE[step])) [step, hovered] = [Math.min(step + 1, SCALE.length - 1), now];
		}
		over = next;
	}, true);
	document.addEventListener("visibilitychange", () => document.hidden && ctx?.suspend());
}
