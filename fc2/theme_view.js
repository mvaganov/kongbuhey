/**
 * fc2/theme_view.js - screens for themes and particle styles (browser global FC2ThemeView): the Shop's Themes and Particles sections, the
 * try-before-you-buy preview, and the picker that gives a card or a chapter its own theme. Data: fc2/themes.js; rules: FC2Core
 * (cosmetic, buyCosmetic, cardTheme, setCardTheme, setGroupTheme). Every function takes the app; app.act() hands "theme-*" taps to act().
 */
(function() {
'use strict';

const Themes = window.FC2Themes, G = window.FC2Game, FX = window.FC2Fx;
const { escapeHtml } = window.FlashcardRender;
const C = window.DATA_SCHEMA;
const { THEMES, PARTICLES, GROUPS } = Themes;
const fmt = n => Math.round(n).toLocaleString();
const FILTERS = { all: 'All', owned: 'Owned', locked: 'Not owned', dark: 'Dark', light: 'Light' };

/** Theme of a unit's card as shown now: null when it has none or "Show card and chapter themes" is off. */
const shownTheme = (app, id) => (app.opts.cardThemes === false ? null : app.core.cardTheme(id).theme);
/** Attribute for an element that is the card. */
const cardAttr = (app, id) => { const t = shownTheme(app, id); return t ? ` data-theme="${t}"` : ''; };
/** Attribute for a Map tile or a Study row: a corner mark in the theme's colour (cheaper than a whole theme on every tile). */
const markAttr = (app, id) => { const t = shownTheme(app, id); return t ? ` style="--mk:${THEMES[t].accent}"` : ''; };

/** One theme as a small working sample of itself. tag: the line under it. */
function tile(key, attrs, tag, on) {
	return `<button type="button" class="th${on ? ' on' : ''}" data-theme="${key}" ${attrs}><span class="th-box"><b>${THEMES[key].name}</b><span class="th-row"><span class="th-btn">공부</span><span class="th-btn hot">해</span></span></span>${tag}</button>`;
}

// ---------- Shop > Themes ----------
const groupButton = (app, gid) => {
	const key = (app.g.groupThemes || {})[gid], t = key && app.g.cos.owned.includes(key) ? THEMES[key] : null;
	return `<button type="button" class="btn gt" data-act="theme-pick" data-kind="group" data-id="${escapeHtml(gid)}" title="Theme for this chapter's cards">${t ? `<i class="sw" data-theme="${key}"></i> ${t.name}` : '🎨 Theme'}</button>`;
};

/** Where themes show: the app, chapters, single cards. */
function useHtml(app) {
	const g = app.g, groups = app.core.studyGroups(), set = groups.filter(x => (g.groupThemes || {})[x.id]).length, marks = Object.keys(g.marks || {}).length;
	return `<section class="panel"><h2>Where themes show</h2>
		<div class="row">The app: <i class="sw" data-theme="${g.cos.theme}"></i> <b>${(THEMES[g.cos.theme] || THEMES.midnight).name}</b></div>
		<label class="row"><input type="checkbox" data-opt="cardThemes" ${app.opts.cardThemes === false ? '' : 'checked'}> Show card and chapter themes</label>
		${groups.length ? `<button type="button" class="btn wide" data-act="theme-chapters" aria-expanded="${Boolean(app.chaptersOpen)}">📖 Chapter themes · ${set} of ${groups.length} set ${app.chaptersOpen ? '▴' : '▾'}</button>
		${app.chaptersOpen ? `<ul class="gt-list">${groups.map(x => `<li><span>${escapeHtml(x.title)}</span>${groupButton(app, x.id)}</li>`).join('')}</ul><p class="muted">A card in several chapters takes the theme of the earliest one.</p>` : ''}` : ''}
		<div class="row"><span style="flex:1">Marked cards: <b>${fmt(marks)}</b> <small class="muted">tap 🎨 on a card to mark it</small></span>${marks ? '<button type="button" class="btn small" data-act="theme-unmark">Clear marks</button>' : ''}</div></section>`;
}

function themesHtml(app) {
	const g = app.g, f = FILTERS[app.themeFilter] ? app.themeFilter : 'all', has = k => g.cos.owned.includes(k);
	const pass = { all: () => true, owned: has, locked: k => !has(k), dark: k => !THEMES[k].light, light: k => Boolean(THEMES[k].light) };
	const keys = Object.keys(THEMES), shown = keys.filter(pass[f]);
	const one = key => {
		const on = g.cos.theme === key, price = THEMES[key].price;
		const tag = on ? '<span class="th-tag on">✓ In use</span>' : has(key) ? '<span class="th-tag">Owned · tap to use</span>' : `<span class="th-tag price">${fmt(price)} 냥</span>`;
		return tile(key, has(key) ? `data-act="cosmetic" data-kind="theme" data-key="${key}"` : `data-act="theme-preview" data-key="${key}"`, tag, on);
	};
	const chips = Object.entries(FILTERS).map(([k, label]) => `<button type="button" class="btn${k === f ? ' primary' : ''}" data-act="theme-filter" data-f="${k}" aria-pressed="${k === f}">${label} ${keys.filter(pass[k]).length}</button>`).join('');
	const list = Object.entries(GROUPS).map(([gid, label]) => { const ks = shown.filter(k => THEMES[k].group === gid); return ks.length ? `<h2 class="th-group">${label}</h2><div class="th-grid">${ks.map(one).join('')}</div>` : ''; }).join('');
	return `${useHtml(app)}<section class="panel"><div class="chips">${chips}</div>${list || '<p class="muted">You own every theme.</p>'}</section>`;
}

/** Try before buying: a sample card in the theme, then Buy and use, or Buy only (for marking cards and chapters). */
function preview(app, key) {
	const t = THEMES[key], short = t.price - app.g.coins, p = PARTICLES[t.match];
	app.openModal(t.name, `<div class="th-sample" data-theme="${key}"><article class="card"><div class="card-tags"><span class="pill r1">R</span><span class="pill">★★</span></div>
			<h1 class="unit-main">공부하다</h1><div class="unit-en">to study</div><ul class="sentences"><li class="sentence"><div class="s-ko">매일 한국어를 <mark class="hl">공부해요</mark>.</div><div class="s-en muted">I study Korean every day.</div></li></ul>
			<div class="btn-row"><span class="btn">Button</span><span class="btn primary">Main button</span></div></article></div>
		<div class="row"><span style="flex:1">Goes with <b>${p.name}</b> particles</span><button type="button" class="btn small" data-act="theme-try" data-key="${t.match}">${p.icon} Try</button></div>
		${short > 0 ? `<button type="button" class="btn wide" disabled>${fmt(t.price)} 냥 · need ${fmt(short)} more</button>`
			: `<div class="btn-col"><button type="button" class="btn primary wide" data-act="cosmetic" data-kind="theme" data-key="${key}">Buy and use · ${fmt(t.price)} 냥</button>
				<button type="button" class="btn wide" data-act="theme-buy" data-key="${key}">Buy for cards and chapters only · ${fmt(t.price)} 냥</button></div>`}`);
}

// ---------- Shop > Particles ----------
function particlesHtml(app) {
	const g = app.g;
	const row = ([key, p]) => {
		const has = g.cos.owned.includes(key), on = g.cos.particle === key, suits = Object.values(THEMES).filter(t => t.match === key).map(t => t.name).join(', ');
		return `<li><button type="button" class="btn pt-try" data-act="theme-try" data-key="${key}" style="color:${(p.colors || ['#ffd166'])[0]}" aria-label="Try ${p.name}">${p.icon}</button><div>${p.name}${suits ? `<small>Goes with ${suits}</small>` : ''}</div>
			<button type="button" class="btn small${on ? ' primary' : has ? '' : ' gold'}" data-act="cosmetic" data-kind="particle" data-key="${key}" ${on || (!has && p.price > g.coins) ? 'disabled' : ''}>${on ? 'In use' : has ? 'Use' : `${fmt(p.price)} 냥`}</button></li>`;
	};
	return `<section class="panel"><h2>Particles</h2><p class="muted">They burst from right answers and rewards. Tap a symbol to try one before buying.</p><ul class="pt-list">${Object.entries(PARTICLES).map(row).join('')}</ul></section>`;
}

// ---------- picker: a theme for one card or one chapter ----------
/** kind: 'card' (id = unit id) or 'group' (id = study group id). Only owned themes can be chosen. */
function pick(app, kind, id) {
	const card = kind === 'card', info = card ? app.core.cardTheme(id) : null, cur = card ? (info.from === 'card' ? info.theme : null) : (app.g.groupThemes || {})[id] || null;
	const group = card ? info.group : app.core.studyGroups().find(x => x.id === id);
	const chapter = card && group && (app.g.groupThemes || {})[group.id], chapterOk = chapter && app.g.cos.owned.includes(chapter);
	const attrs = key => `data-act="theme-set" data-kind="${kind}" data-id="${escapeHtml(String(id))}" data-key="${key}"`;
	const none = `<button type="button" class="btn wide${cur ? '' : ' primary'}" ${attrs('')}>${card ? (chapterOk ? `No mark: use the chapter's theme (${THEMES[chapter].name})` : 'No mark') : 'No chapter theme'}</button>`;
	const name = card ? G.shownKo(app.units.get(id)[C.Korean]) : group ? group.title : id;
	app.openModal(`🎨 ${name}`, `<p class="muted">${card ? `Marks this one card.${group ? ` Its earliest chapter: ${escapeHtml(group.title)}.` : ' It is in no chapter.'}` : 'For every card whose earliest chapter is this one. A card you marked yourself keeps its mark.'}</p>
		${app.opts.cardThemes === false ? '<p class="muted"><b>Card and chapter themes are hidden now</b> (Shop, Themes).</p>' : ''}
		${none}<div class="th-grid" style="margin:12px 0">${app.core.ownedThemes().map(k => tile(k, attrs(k), k === cur ? '<span class="th-tag on">✓ Chosen</span>' : '', k === cur)).join('')}</div>
		<button type="button" class="btn wide" data-act="theme-shop">🛒 More themes in the Shop</button>`);
}

function set(app, kind, id, key) {
	const ok = kind === 'card' ? app.core.setCardTheme(Number(id), key || null) : app.core.setGroupTheme(id, key || null);
	if (!ok) { FX.sfx('deny'); return; }
	FX.sfx('tap');
	app.closeModal();
	app.renderScreen(false);
	app.toast(key ? `🎨 ${THEMES[key].name}` : kind === 'card' ? 'Mark removed' : 'Chapter theme removed');
}

/** Handles the "theme-*" actions of the page. */
function act(app, name, el) {
	const { key, kind, id } = el.dataset;
	switch (name) {
		case 'theme-filter': app.themeFilter = el.dataset.f; app.renderScreen(false); break;
		case 'theme-chapters': app.chaptersOpen = !app.chaptersOpen; app.renderScreen(false); break;
		case 'theme-preview': FX.sfx('tap'); preview(app, key); break;
		case 'theme-buy':
			if (!app.core.buyCosmetic(key, THEMES[key].price)) { FX.sfx('deny'); break; }
			FX.sfx('buy'); FX.burstAt(el, { count: 30 });
			app.closeModal(); app.updateHud(); app.renderScreen(false);
			app.toast(`${THEMES[key].name} is yours: use it with 🎨 on a card or chapter`);
			break;
		case 'theme-try': FX.sfx('answer'); FX.burstAt(el, { count: 34, power: 8, style: key, glyphs: key === 'hangul' ? ['공', '부', '해'] : undefined }); break;
		case 'theme-pick': FX.sfx('tap'); pick(app, kind, kind === 'card' ? Number(id) : id); break;
		case 'theme-set': set(app, kind, id, key); break;
		case 'theme-shop': app.shopTab = 'themes'; app.closeModal(); app.go('shop'); break;
		case 'theme-unmark': if (window.confirm('Remove the mark from every marked card? Chapter themes stay.')) { const n = app.core.clearMarks(); app.renderScreen(false); app.toast(`${n} marks removed`); } break;
		default: break;
	}
}

window.FC2ThemeView = { cardAttr, markAttr, groupButton, themesHtml, particlesHtml, preview, pick, act };
})();
