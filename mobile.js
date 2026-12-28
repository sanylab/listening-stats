// Handy: dieselbe Seite, aufgeteilt auf vier Tabs. app.js baut alle Abschnitte wie am PC, hier wird nur bestimmt, welche davon zu sehen sind.
// Dazu oben eine Leiste (Person, Zeitraum, Unterkategorien, im Tab Search das Suchfeld), unten die Tabs. Der <header> wird zum Blatt, das von oben aufgeht.
// In Overview liegen Karten untereinander, siehe deck().
// Der Tab steht als tab=… in der Adresse. Das Aussehen steht in mobile.css, das nur für Handys gilt.
import { swap } from "./motion.js?v=35";

export const phone = matchMedia("(max-width: 700px), (max-height: 500px) and (pointer: coarse), (max-width: 900px) and (max-height: 500px)"); // genauso in index.html

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const root = document.documentElement;
const main = document.getElementById("main");
const header = document.querySelector("header");
const footer = document.querySelector("footer");
const finder = document.getElementById("search");

let t; // Helfer aus app.js
export const setup = (tools) => { t = tools; };

// --- Tabs --------------------------------------------------------------------

const HOME = "overview";
const LENS = "M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13ZM15.5 15.5 20 20";
// [Name, Symbol, Ansichten]. Eine Ansicht ist [Wert in der Adresse, Name]
const PROFILE = [
	["Overview", "M4 11.2 12 4l8 7.2V20h-5.4v-5.6H9.4V20H4Z", [[HOME]]],
	["Top", "M4 20v-7h4v7ZM10 20V4h4v16ZM16 20V9.5h4V20Z", [["tracks", "Tracks"], ["artists", "Artists"], ["albums", "Albums"], ["genres", "Genres"]]],
	["Analysis", "M3.5 17.5 8.5 11l4 3.5L20.5 5.5M15.5 5.5h5v5", [["clock", "Clock"], ["calendar", "Calendar"], ["trend", "Over time"]]],
	["Search", LENS, [["played", "Recent"], ["new", "New"], ["forgotten", "Forgotten"]]],
];
const COMPARE = [
	["Ranking", "M4 20v-7h4v7ZM10 20V4h4v16ZM16 20V9.5h4V20Z", [[HOME]]],
	["Match", "M9 6a6 6 0 1 1 0 12A6 6 0 0 1 9 6ZM15 6a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z", [["match", "Match"], ["tracks", "Tracks"], ["artists", "Artists"], ["albums", "Albums"]]],
	["Clock", "M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17ZM12 7.5V12l3 2.2", [["clock", "Clock"], ["weekdays", "Weekdays"], ["trend", "Over time"]]],
	["Discover", LENS, [["tips", "For you"], ["unshared", "Not shared"]]],
];
// Welcher Abschnitt in welchen Ansichten steht. Der letzte Treffer gilt
const PLACE = [
	[".hero, .deck, .invite, #leaderboard, #side-by-side", HOME],
	["#genres", "genres"],
	["#tracks, #in-common > :is(h3, .note, .top), .page > .note", "tracks"], // die Notiz: ausgeblendete Songs
	["#artists, .in-artists", "artists"],
	["#albums, .in-albums", "albums"],
	["#in-common, #in-common > p:not(.note)", "tracks artists albums"],
	["#in-common > .pair", "artists albums"],
	[".page > .pair", "clock weekdays"],
	["#clock", "clock"],
	["#weekdays", "weekdays"],
	["#calendar, #streaks", "calendar"],
	["#over-time, #days, #months", "trend"],
	["#recent", "played"],
	["#discoveries", "new"],
	["#forgotten", "forgotten"],
	["#match", "match"],
	["#recommendations", "tips"],
	["#not-shared", "unshared"],
];

const tabIn = (address) => new URLSearchParams(address.slice(1)).get("tab");
const bare = (address) => address.slice(1).split("&").filter((part) => !part.startsWith("tab=")).join("&");
// Links wissen nichts vom Tab: beim Öffnen kommt der jetzige dazu, damit unten der richtige leuchtet und "zurück" dorthin führt
export const keep = (url) => (phone.matches && tabIn(location.hash) && url.includes("u=") && !tabIn(url) ? `${url}&tab=${tabIn(location.hash)}` : url);

let [on, names, target, placed] = [false, [], null, false];
const tabs = () => (names.length > 1 ? COMPARE : PROFILE);
// Ein Tab, den es hier nicht gibt (Vergleich statt Profil, alter Link), ist der erste
function now() {
	const wanted = tabIn(location.hash);
	const tab = tabs().find(([, , views]) => views.some(([id]) => id === wanted)) ?? tabs()[0];
	return { tab, view: tab === tabs()[0] ? HOME : wanted };
}
const link = (view) => `${t.href(names)}&tab=${view}`;
const last = new Map(); // Tab -> dort zuletzt geöffnete Ansicht

// --- Leisten -----------------------------------------------------------------

const icon = (d, name = "") => t.svg("svg", { viewBox: "0 0 24 24", class: `icon ${name}`, "aria-hidden": "true" }, t.svg("path", { d }));
let top, bottom, slot, plus;
// Das Blatt mit den Personen, gleich zum Tippen
const addPerson = () => {
	header.showPopover();
	header.querySelector("#add input").focus();
};
function build() {
	const { h } = t;
	const sheet = (label, open, ...content) => h("button", { className: "sheet", ariaLabel: label, onclick: open }, content);
	plus = sheet("Add a person to compare", addPerson, icon("M9.5 4.5a3.8 3.8 0 1 1 0 7.6 3.8 3.8 0 0 1 0-7.6ZM2.8 20c.4-3.7 3-5.7 6.7-5.7s6.3 2 6.7 5.7M19 7.5v6M16 10.5h6"));
	slot = h("span", { className: "slot" });
	top = h("div", { id: "bar", ariaLabel: "This page" }, h("div", { className: "whom" }), plus, slot, h("div", { className: "views" }));
	bottom = h("div", { id: "tabs", ariaLabel: "Tabs", onclick: (e) => {
		if (target || !e.target.closest("a[aria-current]")) return;
		e.preventDefault(); // noch einmal auf den offenen Tab: nach oben
		e.stopPropagation();
		scrollTo({ top: 0, behavior: calm.matches ? "instant" : "smooth" });
		if (top.classList.contains("seeking")) finder.querySelector("input").focus();
	} });
	for (const el of [top, bottom]) el.setAttribute("role", "navigation");
	header.append(h("button", { className: "plain close", ariaLabel: "Close", textContent: "✕", onclick: () => header.hidePopover() }),
		h("button", { className: "plain settings", textContent: "Covers, saved data and privacy", onclick: () => {
			t.go(link(HOME));
			setTimeout(() => { footer.scrollIntoView(); scrollBy(0, -70); }, 80); // erst steht die Seite
		} }));
	new IntersectionObserver(([{ isIntersecting }]) => top.classList.toggle("stuck", !isIntersecting)).observe(document.body.insertBefore(h("i", { id: "edge" }), main));
}
// Neu füllen, ohne dass die Tastatur ihren Platz verliert
function refill(box, ...children) {
	const all = () => [...box.querySelectorAll("a, button, select")];
	const at = all().indexOf(document.activeElement);
	box.replaceChildren(...children.flat().filter(Boolean));
	if (at >= 0) all()[at]?.focus({ preventScroll: true });
}
// Der Zeitraum steht immer oben rechts. null = lädt noch
export function picker(select) {
	refill(slot, select ?? []);
	return null;
}

const entry = (current, url, ...content) => {
	const a = t.navLink(url, {}, ...content);
	if (current) a.setAttribute("aria-current", "page");
	return a;
};
function paint() {
	const { h, dial, color, css } = t;
	const { tab, view } = now();
	last.set(tab, view);
	refill(top.querySelector(".whom"), target && t.navLink(link(view), { className: "back", ariaLabel: names.length > 1 ? "Back to comparison" : "Back to profile" }, "←"),
		h("button", { className: "sheet", ariaLabel: `People: ${names.join(", ")}`, onclick: () => header.showPopover() },
			names.slice(0, names.length > 3 ? 2 : 3).map((name, i) => css(h("span", { className: "who" }, dial(name)), names.length > 1 ? { "--who": color(i) } : {})),
			h("span", { textContent: names.length > 3 ? `+${names.length - 2}` : names.length > 1 ? "" : names[0] }), icon("M7 10l5 5 5-5", "down")));
	refill(top.querySelector(".views"), target ? [] : tab[2].filter(([, name]) => name).map(([id, name]) => entry(id === view, link(id), name)));
	refill(bottom, tabs().map((one) => entry(one === tab, link(last.get(one) ?? one[2][0][0]), icon(one[1]), h("span", { textContent: one[0] }))));
	plus.hidden = Boolean(target) || names.length >= t.most;
	top.classList.toggle("seeking", !target && tab[1] === LENS);
}

// --- Seite -------------------------------------------------------------------

// Bei jedem Seitenaufbau, noch bevor etwas geladen ist
export function frame(names_, target_) {
	const before = on;
	[on, names, target, placed] = [phone.matches && names_.length > 0, names_, target_, false];
	root.classList.toggle("tabbed", on);
	if (header.popover) header.hidePopover();
	if (!on) {
		if (before) {
			document.getElementById("people").before(finder);
			[top, bottom].forEach((el) => el.remove());
		}
		header.removeAttribute("popover");
		header.autofocus = false;
		header.removeAttribute("tabindex");
		root.classList.remove("glow");
		footer.hidden = false;
		return;
	}
	if (!top) build();
	if (!before) {
		header.popover = "auto";
		Object.assign(header, { tabIndex: -1, autofocus: true }); // sonst springt die Tastatur auf, sobald das Blatt aufgeht
		top.querySelector(".views").before(finder); // Suchfeld zuerst
		main.before(top);
		footer.after(bottom);
	}
	footer.hidden = Boolean(target);
	root.classList.remove("glow");
	paint();
}
// Die Seite steht: Abschnitte auf die Tabs verteilen
export function place() {
	if (!on) return;
	paint(); // jetzt ist die Uhr jeder Person bekannt
	if (target) return;
	placed = true;
	const calendar = main.querySelector("#calendar");
	if (calendar) main.querySelector("#streaks")?.before(calendar); // der Tab heißt so
	for (const [selector, views] of PLACE) for (const el of main.querySelectorAll(selector)) el.dataset.view = views;
	const genres = main.querySelector("#genres");
	if (genres) genres.home = genres.nextSibling;
	turn();
}
function turn() {
	const { view } = now();
	main.querySelector(".empty")?.remove();
	for (const el of main.querySelectorAll("[data-view]")) el.hidden = !el.dataset.view.split(" ").includes(view);
	if (!main.querySelector(`[data-view~="${view}"]:not(#in-common, .pair)`)) main.append(empty(view));
	// Die Genres gibt es nur einmal: sie wandern zwischen ihrem Tab und ihrer Karte
	const [genres, card] = [main.querySelector("#genres"), main.querySelector(".genre-card")];
	if (genres && card) {
		if (view === HOME) card.append(genres);
		else main.insertBefore(genres, genres.home);
		genres.hidden = view !== HOME && view !== "genres";
	}
	footer.hidden = view !== HOME;
	root.classList.toggle("glow", view !== HOME);
	swap();
}
// Hat sich nur der Tab geändert, ist die Seite schon da
export function flip(from, to) {
	if (!on || from === undefined || from === to || bare(from) !== bare(to)) return false;
	if (header.popover) header.hidePopover();
	paint();
	if (placed) turn();
	return true;
}

function empty(view) {
	const { h } = t;
	const zeit = new URLSearchParams(location.hash.slice(1)).get("zeit");
	const covers = document.getElementById("covers");
	const needs = view === "genres" && !t.external();
	const text = needs ? "Genres load together with the covers." : view === "new" ? (zeit ? "Nothing here was streamed for the first time in this time range, or the history before it is too short to tell." : "Pick a time range at the top, for example the last 4 weeks, to see what you streamed for the first time.")
		: view === "forgotten" ? "Nothing forgotten: every track with at least 10 streams was played in the last 90 days."
		: /played|calendar/.test(view) ? "No streams yet." : names.length > 1 && /tracks|artists|albums/.test(view) ? `No ${view} in common in this time range.` : "No streams in this time range.";
	return h("section", { className: "empty" }, h("p", { textContent: text }), needs && h("button", { className: "loud", textContent: "Load covers and genres", onclick: () => covers.click() }));
}

// Ist der Kopf im Tab versteckt, nimmt die Seite ihre Farben trotzdem von ihm. So steht er in Overview, siehe mobile.css
export const hiddenBand = (i, n) => {
	const [width, height] = [root.clientWidth, innerHeight > 500 ? 250 : 170];
	const beside = innerWidth > 620;
	return { left: beside ? (i * width) / n : 0, top: 52 - scrollY + (beside ? 0 : (i * height) / n), width: beside ? width / n : width, height: beside ? height : height / n };
};

// --- Overview: Karten untereinander --------------------------------------------

// list = [[Tab, zu dem die Karte führt, Name, Inhalt, Text des Links]], ohne Inhalt fällt eine weg. Ohne Tab steht der Inhalt für sich
export const deck = (list) => t.h("div", { className: "deck" }, list.filter(([, , content]) => content).map(([goal, name, content, more]) => (content.matches(".invite") ? content
	: t.h("div", { className: "card" }, name && t.h("h2", { textContent: name }), content, more && t.navLink(link(goal), { className: "on" }, more, " →")))));
// Die ersten drei: Platz 1 neben seinem Namen, die anderen zwei darunter. items = [{title, sub, url, image, count}]
export const best = (items) => t.h("ol", { className: "best3" }, items.map((d, i) => t.h("li", {}, t.navLink(d.url, {}, t.cover(d.image, d.title, "marked"),
	t.h("span", {}, !i && t.h("b", { textContent: "1" }), t.h("strong", { textContent: d.title }), d.sub && t.h("small", { textContent: d.sub }), t.h("small", { className: "count", textContent: t.streams(d.count) }))))));

export const invite = (more) => t.h("section", { className: "invite" }, t.h("h2", { textContent: more ? "Add someone else" : "Compare" }),
	t.h("p", { textContent: more ? "See who shares your taste, who listens most and when." : "See how much you have in common with someone." }),
	t.h("button", { className: "loud", onclick: addPerson }, icon("M12 5v14M5 12h14"), more ? "Add another person" : "Add a person"));

// --- Vergleich ------------------------------------------------------------------

// Die Tabelle fürs Handy. rows = [[Name, Zahl einer Person oder null, Text einer Person]]. Zu zweit stehen sich beide gegenüber
export function duel(people, rows) {
	const { h, css } = t;
	const pair = people.length === 2;
	const tone = (p, el) => css(el, { "--who": p.color });
	return h("div", { className: pair ? "duel pair2" : "duel" }, pair && h("div", { className: "sides" }, people.map((p) => tone(p, t.who(p.name)))),
		rows.map(([name, value, text]) => {
			const values = value && people.map(value);
			const most = values && Math.max(...values);
			const all = values && values.reduce((a, b) => a + b, 0);
			const cells = people.map((p, i) => [p, h("b", { className: !values || (most && values[i] === most) ? "lead1" : "" }, text ? text(p) : t.num(values[i])), values ? values[i] : 0]);
			return h("div", { className: "bout" }, h("h3", { textContent: name }), pair
				? [h("div", { className: "sides" }, cells.map(([p, el]) => tone(p, h("span", {}, h("span", { className: "hear", textContent: `${p.name}: ` }), el)))),
					all > 0 && h("div", { className: "tug", ariaHidden: "true" }, cells.map(([p, , n]) => tone(p, css(h("i"), { "flex-grow": n / all }))))]
				: cells.map(([p, el, n]) => tone(p, h("div", { className: "line" }, h("span", { textContent: p.name }), values ? h("span", { className: "rail", ariaHidden: "true" }, css(h("i"), { width: `${(n / (most || 1)) * 100}%` })) : h("span"), el))));
		}));
}
// Sprung zu jeder Person: dass weiter unten noch jemand kommt, sieht man so sofort
export const shortcuts = (people) => t.h("div", { className: "shortcuts" }, people.map((p, i) => t.css(t.h("button", { className: "who",
	onclick: () => main.querySelectorAll("#not-shared .whose")[i].scrollIntoView({ behavior: calm.matches ? "instant" : "smooth" }) }, t.dial(p.name), p.name), { "--who": p.color })));
