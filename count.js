// Fließende Zahl beim Laden: ListenBrainz liefert in Stapeln, gezeigt wird ein gleichmäßiger Strom. Er läuft etwa einen Stapel hinter dem
// Geladenen her: So ist fast immer noch Vorrat da, wenn einer spät kommt, und das Tempo muss sich nur langsam ändern. Nie zurück.
export function flow() {
	let [loaded, total, waiting, shown, speed, batch, gap, at] = [0, 0, false, 0, 0, 0, 1, 0]; // gap = Sekunden zwischen zwei Stapeln
	return {
		get value() { return Math.floor(shown); },
		update(n, sum, wait, now) {
			if (n > loaded) {
				if (at && !waiting) gap += (Math.min(8, Math.max(0.15, now - at)) - gap) * 0.25;
				batch += (n - loaded - batch) * (batch ? 0.25 : 1);
				at = now;
			}
			[loaded, total, waiting] = [Math.max(loaded, n), sum, wait];
		},
		// Ein Bild weiter. ends = fertig, zügig auf den echten Wert
		step(time, ends) {
			const done = ends || (total > 0 && loaded >= total);
			const rest = loaded - shown;
			// Mehr Vorrat als ein Stapel: etwas schneller, weniger: etwas langsamer. So bleibt es beim mittleren Tempo der Stapel
			const goal = done ? rest / 0.14 : (batch / gap) * Math.min(1.8, Math.max(0, 0.25 + (0.75 * rest) / (batch || 1)));
			speed += (goal - speed) * (1 - Math.exp(-time * (done ? 12 : 1.6)));
			shown += Math.max(0, Math.min(speed, rest / (done ? 0.05 : 0.5))) * time;
			if (done && loaded - shown < Math.max(1, batch * 0.01)) shown = loaded;
		},
	};
}
