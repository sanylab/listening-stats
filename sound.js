// Klänge (Entwurf C „Tiefes Holz“): kurze, tiefe Tupfer, alles im Browser erzeugt, keine Dateien.
// Ton ist an, sobald der Besucher einmal geklickt oder getippt hat (vorher erlaubt der Browser keinen), abschaltbar oben.
// Klang = [Art ('t' Ton, 'n' Rauschen), Frequenz von, bis, Dauer s, Pegel]. Ereignis = Gruppen [Anzahl, Start s, Zeitraum s, Klang]
export const SOUNDS = {
	dot: [[70, 0, 2.6, ["t", 200, 420, 0.06, 0.22]]], // Einflug der Punkte
	kick: [[7, 0, 0.35, ["t", 130, 190, 0.1, 0.35]]], // Punkte wegstoßen (mit der Maus einzeln, siehe tap)
	grain: [[50, 0, 1.1, ["n", 350, 800, 0.05, 0.6]], [4, 0.5, 0.5, ["t", 70, 95, 0.22, 0.6]]], // Sandwurf
	tick: [[12, 0, 1.4, ["t", 240, 240, 0.045, 0.35]]], // Zeiger der Uhr
	tab: [[1, 0, 0, ["t", 165, 165, 0.12, 0.35]]], // Klick
};
const VOLUME = 0.17; // wie in der Hörprobe
const [MAX_VOICES, GAP] = [24, 60]; // höchstens zugleich, und Mindestabstand einzelner Tupfer in ms

let on = true, ctx, out, noise, voices = 0;
const until = {}; // Ereignis -> so lange läuft es noch, damit zehn Zeilen nicht zehnmal dasselbe spielen
const last = {};

function ready() {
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

function voice([kind, lo, hi, dur, level], at) {
	const f = lo + Math.random() * (hi - lo);
	const env = new GainNode(ctx, { gain: 0 });
	env.gain.setValueAtTime(0, at);
	env.gain.linearRampToValueAtTime(level, at + 0.006);
	env.gain.exponentialRampToValueAtTime(0.001, at + dur);
	let source;
	if (kind === "n") {
		const band = new BiquadFilterNode(ctx, { type: "bandpass", frequency: f, Q: 0.9 });
		source = new AudioBufferSourceNode(ctx, { buffer: noise });
		source.connect(band).connect(env);
		source.start(at, Math.random() * 0.5);
	} else {
		source = new OscillatorNode(ctx, { frequency: f });
		source.frequency.setValueAtTime(f * 1.15, at);
		source.frequency.exponentialRampToValueAtTime(f, at + dur / 2);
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
export function tap(name) {
	const now = performance.now();
	if (now - (last[name] ?? -GAP) < GAP || voices >= MAX_VOICES || !ready()) return;
	last[name] = now;
	voices++;
	voice(SOUNDS[name][0][3], ctx.currentTime + 0.01).onended = () => voices--;
}

if (globalThis.document) {
	try {
		on = localStorage.getItem("ton") !== "0";
	} catch {}
	const button = document.getElementById("sound");
	const label = () => (button.textContent = on ? "Sound on" : "Sound off");
	label();
	button.addEventListener("click", () => {
		on = !on;
		try {
			localStorage.setItem("ton", on ? "1" : "0");
		} catch {}
		label();
		if (on) tap("tab");
		else ctx?.suspend();
	});
	addEventListener("click", (e) => e.target !== button && e.target.closest?.("a, button, summary, [role=option]") && tap("tab"), true);
	addEventListener("change", () => tap("tab"), true);
	document.addEventListener("visibilitychange", () => document.hidden && ctx?.suspend());
}
