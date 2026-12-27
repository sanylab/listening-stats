// Weiches Scrollen mit dem Mausrad: Jede Raste verschiebt nur das Ziel, die Seite gleitet hinterher, sanft an und sanft aus.
// Touchpad, Finger, Tastatur, Bildlaufleiste, Sprungmarken und Zoom bleiben, wie der Browser sie macht.
const PULL = 7.5; // Zug zum Ziel, kleiner = weicher und träger
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let goal = 0, place = 0, speed = 0, last = 0, frame = 0;

const stop = () => {
	cancelAnimationFrame(frame);
	frame = speed = 0;
};
const end = () => document.documentElement.scrollHeight - innerHeight;
const scrolls = (el) => el instanceof Element && el !== document.body && el !== document.documentElement
	&& el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY);

function step(now) {
	if (Math.abs(scrollY - place) > 2) return stop(); // etwas anderes hat gescrollt (Sprungmarke, neue Seite): das geht vor
	goal = Math.min(goal, end());
	// kritisch gedämpfte Feder: kein Ruck beim Anlaufen, kein Überschwingen
	const t = Math.min(50, Math.max(0, now - last)) / 1000, off = place - goal;
	const push = (speed + PULL * off) * t, fade = Math.exp(-PULL * t);
	place = goal + (off + push) * fade;
	speed = (speed - PULL * push) * fade;
	last = now;
	const there = Math.abs(goal - place) < 0.5 && Math.abs(speed) < 8;
	if (there) place = goal;
	scrollTo({ top: place, behavior: "instant" });
	if (there) stop();
	else frame = requestAnimationFrame(step);
}

addEventListener("wheel", (e) => {
	// Eine Raste am Mausrad zählt 120. Touchpads melden kleinere, krumme Werte und sind schon weich.
	const mouse = e.wheelDeltaY && e.wheelDeltaY % 120 === 0 && !e.deltaX;
	if (!mouse || calm.matches || !e.cancelable || e.defaultPrevented || e.ctrlKey || e.shiftKey || document.querySelector("dialog:modal") || e.composedPath().some(scrolls)) return stop();
	e.preventDefault();
	if (!frame) {
		goal = place = scrollY;
		last = performance.now();
		frame = requestAnimationFrame(step);
	}
	goal = Math.max(0, Math.min(end(), goal + e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1)));
}, { passive: false });
for (const type of ["keydown", "pointerdown", "touchstart"]) addEventListener(type, stop, { passive: true });
