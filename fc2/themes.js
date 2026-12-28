/**
 * fc2/themes.js - the themes and particle styles sold in the Shop (browser global FC2Themes, or CommonJS for the controller and tests).
 *
 * A theme is a row of data. css() turns every row into one rule, [data-theme="key"] { --bg: ...; ... }, that sets EVERY variable fc2.css
 * reads, so a theme works on <body> (the whole app) and on a single element inside another theme (a card, a shop preview).
 * Textures are CSS gradients or tiny inline SVG tiles: nothing is downloaded and no bitmap is kept by the page.
 *
 * Adding one: a row in THEMES (or PARTICLES). Keys are shared by both tables in the save (g.cos.owned), so they must differ.
 * test/fc2_game_test.js checks keys, prices and text contrast.
 *
 * Theme row: name, price, group, match (particle style that suits it), light (start from the light defaults), then
 *   bg page, panel boxes, panel2 buttons, line borders, accent, accent2, and any other colour of DARK / LIGHT to override
 *   font    CSS font stack (system fonts only; Korean falls through to the Korean fonts in KO)
 *   r       corner scale (1 = the original corners), or rb / rp / rt: button / box / tile corners as CSS
 *   bb, pb  button / box border;  bs, ps  button / box shadow (bevels, frames)
 *   tex, ptex, btex  texture of the page / boxes / buttons: CSS background layers without a colour
 */
(function() {
'use strict';

const DARK = { text: '#eef1f6', muted: '#98a2b5', on: '#0b0d12', gold: '#ffd166', ongold: '#1a1300', good: '#5fd08a', bad: '#ef6a62', badt: '#ffb4ae', warn: '#ffb37a', hl: '#ffd166', r1: '#9ccfff', r2: '#d2b6ff' };
const LIGHT = { text: '#1d2330', muted: '#566072', on: '#ffffff', gold: '#865600', ongold: '#ffffff', good: '#1a7040', bad: '#b3261e', badt: '#8c1d18', warn: '#934500', hl: '#8a4300', r1: '#1f5a9e', r2: '#6838ab' };
const NONE = '0 0 #0000';   // a shadow that draws nothing and, unlike "none", may be part of a list
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto', KO = '"Noto Sans KR", "Malgun Gothic", sans-serif', KO_SERIF = '"Noto Serif KR", "Nanum Myeongjo", Batang, serif';

/** An inline SVG tile w x h as a CSS background layer. */
const svg = (w, h, body, pos = '0 0') => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${body}</svg>`).replace(/'/g, '%27')}") ${pos}/${w}px ${h}px`;
const glyphs = (w, h, list) => svg(w, h, list.map(([x, y, size, fill, t]) => `<text x='${x}' y='${y}' font-size='${size}' fill='${fill}'>${t}</text>`).join(''));
const lines = (angle, color, gap, width = 1) => `repeating-linear-gradient(${angle}deg, ${color} 0 ${width}px, #0000 ${width}px ${gap}px)`;
const grid = (color, gap) => `linear-gradient(${color} 1px, #0000 1px) 0 0/${gap}px ${gap}px, linear-gradient(90deg, ${color} 1px, #0000 1px) 0 0/${gap}px ${gap}px`;
const dots = (color, r, w, h, pos = '0 0') => `radial-gradient(${color} ${r}px, #0000 ${r + 0.7}px) ${pos}/${w}px ${h}px`;
const web = color => `repeating-radial-gradient(circle at 0 0, #0000 0 25px, ${color} 25px 26px), repeating-conic-gradient(from 90deg at 0 0, ${color} 0 .5deg, #0000 .5deg 15deg)`;
const waves = color => `radial-gradient(circle at 50% 120%, #0000 13px, ${color} 14px 15px, #0000 16px) 0 0/30px 16px`;
const rivets = color => ['7px 7px', 'calc(100% - 7px) 7px', '7px calc(100% - 7px)', 'calc(100% - 7px) calc(100% - 7px)'].map(at => `radial-gradient(circle at ${at}, ${color} 0 2px, #0000 2.6px)`).join(', ');
const bevel = (hi, lo, w = 1) => `inset ${w}px ${w}px 0 ${hi}, inset -${w}px -${w}px 0 ${lo}`;
const SPECKLE = `${dots('#ffffff12', 1, 13, 17)}, ${dots('#00000055', 1.2, 19, 23, '5px 7px')}`;
const GRAIN = 'repeating-linear-gradient(92deg, #00000030 0 1px, #0000 1px 6px, #ffffff0a 6px 7px, #0000 7px 17px)';
const BRUSHED = 'repeating-linear-gradient(90deg, #ffffff09 0 1px, #0000 1px 3px, #0000001c 3px 4px)';
const BAT = "<path fill='#ffffff0b' d='M2 14C10 6 18 8 22 12L24 6 27 10H31L34 6 36 12C40 8 48 6 56 14 48 14 44 18 42 23 38 19 33 20 29 28 25 20 20 19 16 23 14 18 10 14 2 14Z'/>";
const PETAL = "<path fill='#ffb7d51f' d='M10 4C16 8 16 16 10 20 4 16 4 8 10 4ZM40 30C48 30 52 38 48 44 40 44 37 36 40 30Z'/>";
const LEAF = "<path fill='#8fd06a17' d='M6 26C6 12 16 6 28 6 28 20 20 28 6 26ZM44 50C34 48 30 40 32 32 42 34 47 40 44 50Z'/>";

/** One flower: n round petals (the dots of a dotted circle) around a centre. */
const flower = (x, y, r, n, petal, centre) => { const c = r * 0.56, step = 2 * Math.PI * c / n; return `<g transform='translate(${x} ${y})'><circle r='${c.toFixed(1)}' fill='${petal}' stroke='${petal}' stroke-width='${(step * 0.98).toFixed(1)}' stroke-linecap='round' stroke-dasharray='0 ${step.toFixed(2)}'/><circle r='${(r * 0.27).toFixed(1)}' fill='${centre}'/></g>`; };
const SPRIG = "<path d='M58 74q8-12 20-12q-3 13-20 12zM20 104q-3-11 5-18q8 9-5 18z' fill='#5f9a4e'/>";
const BOUQUET = flower(24, 26, 19, 5, '#e87fa6', '#f7d774') + flower(84, 40, 15, 9, '#ffffff', '#f0b429') + flower(94, 96, 18, 5, '#9a86dc', '#ffe9a3') + flower(42, 84, 13, 8, '#f39a5c', '#8a4a20') + SPRIG;
/** Rice bowl with chopsticks, chilli, fried egg, spring onion rings. */
const FOOD = "<path d='M12 34h36a18 16 0 0 1-12 16v3H24v-3a18 16 0 0 1-12-16z' fill='#3f6f9f'/><path d='M14 33q2-9 9-8q3-6 9-2q7-3 9 3q5 1 5 7z' fill='#fff' stroke='#d8cdb8'/><path d='M38 27l18-17M42 29l17-14' stroke='#9a6236' stroke-width='2.4' stroke-linecap='round'/>"
	+ "<path d='M86 18q18 3 19 25q-20-3-23-19z' fill='#d1301f'/><path d='M85 21q-1-6-7-8' stroke='#3f8a35' stroke-width='3.4' fill='none' stroke-linecap='round'/>"
	+ "<path d='M22 78q10-8 20 0q12 1 9 12q3 12-10 12q-10 8-18-1q-11-2-8-12q-2-9 7-11z' fill='#fff' stroke='#e5d9bf'/><circle cx='34' cy='91' r='7.5' fill='#f6ae2d'/>"
	+ "<g fill='none' stroke='#5f9e3f' stroke-width='3'><circle cx='84' cy='80' r='6'/><circle cx='99' cy='91' r='5'/><circle cx='83' cy='99' r='4.5'/></g>";
/** Subway lines (Seoul's line colours) on a 160 x 160 tile: each leaves one edge where it enters the other, so the network goes on. */
const SUBWAY = "<g fill='none' stroke-width='6' stroke-linejoin='round'><path d='M-4 36H44L72 64H100L128 36H164' stroke='#00a84d'/><path d='M36-4V64L64 92V120L36 148V164' stroke='#ef7c1c'/><path d='M-4 120H164' stroke='#0052a4'/><path d='M128-4V164' stroke='#996cac'/></g>"
	+ "<g fill='#fff' stroke='#5b6670' stroke-width='2'><circle cx='14' cy='36' r='4'/><circle cx='86' cy='64' r='4'/><circle cx='50' cy='78' r='4'/><circle cx='14' cy='120' r='4'/><circle cx='96' cy='120' r='4'/><circle cx='128' cy='78' r='4'/></g>"
	+ "<g fill='#fff' stroke='#1f2a33' stroke-width='2.6'><circle cx='36' cy='36' r='6.5'/><circle cx='128' cy='36' r='6.5'/><circle cx='64' cy='120' r='6.5'/><circle cx='128' cy='120' r='6.5'/></g>";
const faded = (opacity, body) => `<g opacity='${opacity}'>${body}</g>`;

const GROUPS = { classic: 'Classics', nature: 'Nature and food', material: 'Materials', place: 'Places', hero: 'Heroes and stories', desk: 'Desk and screen' };

const THEMES = {
	midnight: { name: 'Midnight', price: 0, group: 'classic', match: 'sparks', bg: '#101218', panel: '#1a1d26', panel2: '#252a36', line: '#323848', accent: '#6cb6ff', accent2: '#b48cff' },
	jade: { name: 'Jade', price: 300, group: 'classic', match: 'stars', bg: '#0d1513', panel: '#14201c', panel2: '#1d2e28', line: '#2b4038', accent: '#4fd6a8', accent2: '#9be37a' },
	sunset: { name: 'Sunset', price: 800, group: 'classic', match: 'hearts', bg: '#17110f', panel: '#231916', panel2: '#32231e', line: '#47322a', accent: '#ff8f5a', accent2: '#ff5f8f' },
	neon: { name: 'Neon', price: 2000, group: 'classic', match: 'glitch', bg: '#0b0a14', panel: '#151327', panel2: '#201d3a', line: '#332e5c', accent: '#f55cff', accent2: '#4de8ff' },

	forest: { name: 'Forest', price: 300, group: 'nature', match: 'leaves', bg: '#0d160e', panel: '#16241a', panel2: '#223626', line: '#456b3c', accent: '#8fd06a', accent2: '#d9c46a', muted: '#9db39d',
		font: `Georgia, Cambria, serif, ${KO}`, rb: '4px 18px 4px 18px', rp: '6px 24px 6px 24px', rt: '3px 12px 3px 12px', bb: '1px solid #456b3c', pb: '2px solid #38592f', tex: svg(60, 60, LEAF), ptex: svg(60, 60, LEAF, '20px 10px') },
	water: { name: 'Water', price: 300, group: 'nature', match: 'bubbles', bg: '#06161f', panel: '#0b2533', panel2: '#12384b', line: '#23607c', accent: '#58cdf5', accent2: '#5fe3c0', muted: '#93b4c4',
		r: 1.7, bb: '1px solid #2b7291', bs: 'inset 0 8px 10px -8px #bff0ff66', ps: 'inset 0 12px 18px -14px #9fe8ff66', tex: waves('#58cdf51c'), ptex: waves('#58cdf512') },
	blossom: { name: 'Cherry blossom', price: 300, group: 'nature', match: 'petals', bg: '#1b1019', panel: '#2a1926', panel2: '#3d2437', line: '#6b3f5e', accent: '#ff9ec7', accent2: '#ffd0b8', muted: '#bf9fb3',
		r: 1.4, rb: '18px 4px 18px 18px', bb: '1px solid #6b3f5e', tex: svg(60, 56, PETAL), ptex: svg(60, 56, PETAL, '25px 12px') },
	flowers: { name: 'Flowers', price: 800, group: 'nature', match: 'petals', light: 1, bg: '#fdf2cf', panel: '#fffdf5', panel2: '#fbe1e6', line: '#e0a0b2', accent: '#a02666', accent2: '#5a48ae', muted: '#6b5a5e',
		font: `"Palatino Linotype", Palatino, Georgia, serif, ${KO}`, r: 1.3, rb: '20px 20px 20px 5px', bb: '1px solid #e0a0b2', pb: '2px solid #e0a0b2', ps: 'inset 0 0 0 3px #fffdf5, inset 0 0 0 4px #b7d3a0', tex: svg(116, 116, faded(0.38, BOUQUET)), ptex: svg(116, 116, faded(0.13, BOUQUET), '40px 30px') },
	food: { name: 'Food', price: 800, group: 'nature', match: 'bubbles', light: 1, bg: '#fbeee0', panel: '#fffaf0', panel2: '#f7dfc0', line: '#d9a36c', accent: '#b3281a', accent2: '#3c7029', text: '#33201a', muted: '#6f5344',
		font: `"Trebuchet MS", ${SANS}, ${KO}`, r: 1.5, bb: '1px solid #d9a36c', pb: '2px solid #c9793f', bs: 'inset 0 -3px 0 #c9793f40', ps: 'inset 0 0 0 4px #fffaf0, inset 0 0 0 5px #b3281a40',
		tex: 'linear-gradient(90deg, #d13a2826 50%, #0000 50%) 0 0/36px 36px, linear-gradient(#d13a2826 50%, #0000 50%) 0 0/36px 36px', ptex: svg(116, 116, faded(0.17, FOOD), '30px 20px') },
	solarpunk: { name: 'Solarpunk', price: 800, group: 'nature', match: 'sunbeams', light: 1, bg: '#e9f2d6', panel: '#fafdf0', panel2: '#dfecc6', line: '#94b86c', accent: '#2c7431', accent2: '#8a5a00',
		font: `"Avenir Next", "Trebuchet MS", ${SANS}, ${KO}`, rb: '18px 18px 18px 4px', rp: '24px 24px 24px 6px', bb: '1px solid #94b86c', pb: '2px solid #94b86c', ps: 'inset 0 4px 0 #f2c14e',
		tex: 'repeating-conic-gradient(from 0deg at 50% -8%, #f2c14e38 0 6deg, #0000 6deg 12deg)', ptex: svg(60, 60, LEAF.replace('#8fd06a17', '#4f9a3a14')) },
	ice: { name: 'Ice', price: 800, group: 'nature', match: 'snow', light: 1, bg: '#dceef7', panel: '#f4fbff', panel2: '#d2e9f5', line: '#86bcd6', accent: '#0a6490', accent2: '#4557b5',
		font: `Candara, Optima, ${SANS}, ${KO}`, rb: '2px 14px 2px 14px', rp: '3px 22px 3px 22px', rt: '2px 9px 2px 9px', bb: '1px solid #86bcd6', pb: '1px solid #86bcd6', bs: bevel('#ffffff', '#86bcd666'), ps: bevel('#ffffff', '#86bcd666', 2),
		tex: 'linear-gradient(118deg, #ffffff99 0 18%, #0000 18% 41%, #ffffff66 41% 47%, #0000 47%), linear-gradient(63deg, #0000 55%, #b9dff066 55% 71%, #0000 71%)', ptex: 'linear-gradient(118deg, #0000 30%, #cfeaf780 30% 44%, #0000 44% 78%, #cfeaf74d 78%)' },
	fire: { name: 'Fire', price: 2000, group: 'nature', match: 'embers', bg: '#140604', panel: '#280d07', panel2: '#43170b', line: '#8a3212', accent: '#ff8a2b', accent2: '#ffcf3a', muted: '#c79c8c',
		font: `"Trebuchet MS", ${SANS}, ${KO}`, rb: '16px 16px 5px 5px', rp: '22px 22px 6px 6px', bb: '1px solid #a13a14', bs: 'inset 0 -9px 12px -8px #ff7a1a99', pb: '1px solid #8a3212', ps: 'inset 0 -26px 30px -24px #ff6a1a99, 0 0 14px #ff5a1a33',
		tex: 'radial-gradient(60% 40% at 20% 105%, #ff6a1a66, #0000), radial-gradient(50% 55% at 60% 108%, #ff3d0055, #0000), radial-gradient(45% 35% at 95% 105%, #ffb02e55, #0000)' },

	stone: { name: 'Stone', price: 300, group: 'material', match: 'rubble', bg: '#17181a', panel: '#27292c', panel2: '#383b40', line: '#565a61', accent: '#c9cfd8', accent2: '#9fb0b8', muted: '#a5abb4',
		font: `Optima, Candara, ${SANS}, ${KO}`, r: 0.35, bb: '1px solid #101113', pb: '1px solid #101113', bs: bevel('#ffffff2e', '#00000080', 2), ps: bevel('#ffffff24', '#00000080', 2), tex: SPECKLE, ptex: SPECKLE, btex: SPECKLE },
	wood: { name: 'Wood', price: 300, group: 'material', match: 'splinters', bg: '#1c1109', panel: '#372213', panel2: '#50321b', line: '#7d5431', accent: '#eab06a', accent2: '#c9d17a', muted: '#c0a184',
		font: `Rockwell, "Roboto Slab", Georgia, serif, ${KO}`, r: 0.5, bb: '1px solid #20120a', pb: '2px solid #1f120a', bs: bevel('#ffd9a82e', '#0000006b', 2), ps: bevel('#ffd9a824', '#0000006b', 2), tex: `${lines(0, '#00000066', 64, 2)}, ${GRAIN}`, ptex: GRAIN, btex: GRAIN },
	metal: { name: 'Metal', price: 800, group: 'material', match: 'sparkler', bg: '#14171a', panel: '#282d32', panel2: '#3a4148', line: '#68727c', accent: '#8fc7e8', accent2: '#c3ced8', muted: '#a4afb9',
		font: `Bahnschrift, "DIN Alternate", sans-serif-condensed, ${KO}`, r: 0.4, bb: '1px solid #0d0f11', pb: '1px solid #68727c', bs: bevel('#ffffff3d', '#00000080'), ps: bevel('#ffffff2e', '#00000080'), tex: BRUSHED, ptex: `${rivets('#aeb8c2')}, ${BRUSHED}`, btex: `linear-gradient(#ffffff1f, #0000 45%, #00000026), ${BRUSHED}` },
	gold: { name: 'Gold', price: 2000, group: 'material', match: 'cashburst', bg: '#171002', panel: '#2a1e07', panel2: '#46340e', line: '#a57d27', accent: '#ffd75e', accent2: '#f3ad3d', muted: '#c4ac78',
		font: `Didot, "Bodoni MT", Georgia, serif, ${KO}`, r: 0.8, bb: '1px solid #c99a2e', pb: '3px double #c99a2e', bs: bevel('#fff0b84d', '#0000006b'), ps: 'inset 0 0 22px #ffd75e1f', tex: 'repeating-linear-gradient(115deg, #ffd75e14 0 2px, #0000 2px 46px)', ptex: 'linear-gradient(115deg, #0000 32%, #ffe79a1c 44%, #0000 56%)', btex: 'linear-gradient(160deg, #ffe79a3d, #0000 48%, #00000033)' },

	america: { name: 'America', price: 800, group: 'place', match: 'fireworks', bg: '#0a1330', panel: '#13224f', panel2: '#7b1a2b', line: '#4b5f9e', accent: '#ff96a0', accent2: '#a9c6ff', muted: '#b4c0de',
		font: `Rockwell, "Roboto Slab", Georgia, serif, ${KO}`, r: 0.5, bb: '1px solid #ffffff73', pb: '2px solid #d9e2f5', ps: 'inset 0 0 0 2px #b22234', tex: 'repeating-linear-gradient(180deg, #b2223440 0 22px, #ffffff14 22px 44px)', ptex: glyphs(44, 44, [[4, 16, 14, '#ffffff14', '★'], [26, 38, 14, '#ffffff14', '★']]) },
	korea: { name: 'Korea', price: 800, group: 'place', match: 'trigrams', light: 1, bg: '#efe8d8', panel: '#fffdf6', panel2: '#ece4d1', line: '#b9a77f', accent: '#b8202f', accent2: '#1c4a9c',
		font: `"Nanum Myeongjo", ${KO_SERIF}`, r: 0.3, bb: '1px solid #1c4a9c', pb: '3px double #1c4a9c', ps: 'inset 0 3px 0 #b8202f', tex: grid('#8a6a3a33', 34), ptex: glyphs(96, 96, [[6, 28, 26, '#1d23300f', '☰'], [54, 28, 26, '#1d23300f', '☵'], [6, 76, 26, '#1d23300f', '☲'], [54, 76, 26, '#1d23300f', '☷']]) },
	maps: { name: 'Maps', price: 800, group: 'place', match: 'drafting', light: 1, bg: '#eef2ee', panel: '#ffffff', panel2: '#e3ecf5', line: '#9fb2c4', accent: '#0052a4', accent2: '#0b7040',
		font: `Frutiger, "Segoe UI", Calibri, ${SANS}, ${KO}`, r: 1.4, bb: '2px solid #0052a4', pb: '2px solid #4d5a66', ps: 'inset 0 5px 0 #00a84d', tex: svg(160, 160, faded(0.3, SUBWAY)), ptex: svg(160, 160, faded(0.09, SUBWAY), '50px 70px') },
	vegas: { name: 'Las Vegas', price: 2000, group: 'place', match: 'suits', bg: '#14060f', panel: '#0b3627', panel2: '#6a1127', line: '#c99a2e', accent: '#ffcf4a', accent2: '#ff8cc0', muted: '#a9c4b5',
		font: `Rockwell, "Roboto Slab", Georgia, serif, ${KO}`, r: 1.2, bb: '2px dotted #ffcf4a', pb: '4px dotted #ffcf4a', ps: '0 0 16px #ff4fa033', tex: 'radial-gradient(70% 45% at 15% 0, #ff2d8a33, #0000), radial-gradient(70% 45% at 90% 100%, #ffb02e33, #0000)', ptex: glyphs(80, 80, [[6, 26, 22, '#ffffff0f', '♠'], [48, 26, 22, '#ff6b6b1f', '♥'], [6, 68, 22, '#ff6b6b1f', '♦'], [48, 68, 22, '#ffffff0f', '♣']]) },
	space: { name: 'Deep space', price: 2000, group: 'place', match: 'cosmos', bg: '#05060f', panel: '#10132a', panel2: '#1c2145', line: '#3b4384', accent: '#a5b8ff', accent2: '#ff9de2', muted: '#9ea6cc',
		r: 1.3, bb: '1px solid #4a54a0', pb: '1px solid #3b4384', ps: 'inset 0 0 26px #7a5cff26', tex: `${dots('#ffffffcc', 0.6, 97, 89)}, ${dots('#a5b8ff99', 0.9, 151, 131, '40px 60px')}, radial-gradient(80% 50% at 80% 10%, #7a3cff40, #0000), radial-gradient(70% 50% at 10% 90%, #ff4fb42e, #0000)`, ptex: dots('#ffffff33', 0.6, 53, 47) },

	spiderman: { name: 'Spiderman', price: 800, group: 'hero', match: 'webs', bg: '#0a1230', panel: '#5c0f18', panel2: '#1b2f78', line: '#0a0d1c', accent: '#ff8a80', accent2: '#8db8ff', text: '#ffffff', muted: '#dfb9bd', good: '#74dc9b', bad: '#ff9189',
		font: `"Franklin Gothic Medium", sans-serif-condensed, "Arial Narrow", ${KO}`, r: 0.7, bb: '2px solid #0a0d1c', pb: '2px solid #0a0d1c', tex: web('#ffffff1c'), ptex: web('#0000004d') },
	batman: { name: 'Batman', price: 2000, group: 'hero', match: 'bats', bg: '#08090b', panel: '#15171b', panel2: '#23262c', line: '#3a3f47', accent: '#ffd21f', accent2: '#d5a80a', muted: '#969ca6',
		font: `Bahnschrift, "DIN Condensed", sans-serif-condensed, ${KO}`, rb: '2px 2px 14px 14px', rp: '3px 3px 22px 22px', rt: '2px 2px 9px 9px', bb: '1px solid #ffd21f66', pb: '1px solid #3a3f47', ps: 'inset 0 3px 0 #ffd21f', tex: `${svg(76, 56, BAT)}, radial-gradient(60% 35% at 70% 0, #ffd21f1f, #0000)`, ptex: svg(76, 56, BAT, '30px 18px') },
	princess: { name: 'Magical princess', price: 2000, group: 'hero', match: 'magic', light: 1, bg: '#fff0fa', panel: '#fff8fd', panel2: '#f8d9ef', line: '#dd96c9', accent: '#a82a7f', accent2: '#6d43c2', text: '#3b1a35', muted: '#7d5273',
		font: `"Palatino Linotype", Palatino, "Book Antiqua", serif, ${KO}`, r: 1.8, bb: '2px solid #e3a4d2', pb: '2px solid #e0b455', bs: 'inset 0 6px 8px -6px #ffffff', ps: 'inset 0 0 0 3px #ffffff, inset 0 0 0 4px #e3a4d2', tex: `${glyphs(70, 70, [[6, 22, 16, '#c94fa233', '✦'], [42, 56, 18, '#8a5bd62b', '♥']])}, linear-gradient(160deg, #fff3fb, #f0eaff)`, ptex: glyphs(70, 70, [[42, 22, 12, '#c94fa21f', '✧'], [8, 58, 12, '#8a5bd61f', '✦']]) },
	cyberpunk: { name: 'Cyberpunk', price: 2000, group: 'hero', match: 'laser', bg: '#07070d', panel: '#11121d', panel2: '#1e1f33', line: '#00a5b0', accent: '#fcee0a', accent2: '#00f0ff', muted: '#93a0b8', bad: '#ff5c86', hl: '#ff6f9f',
		font: `Bahnschrift, "DIN Condensed", sans-serif-condensed, "Arial Narrow", ${KO}`, rb: '0 14px 0 14px', rp: '0 22px 0 22px', rt: '0 9px 0 9px', bb: '1px solid #00f0ff80', pb: '1px solid #00a5b0', bs: 'inset 3px 0 0 #ff2a6d', ps: 'inset 4px 0 0 #fcee0a, 0 0 14px #00f0ff26', tex: `${lines(0, '#ffffff08', 3)}, ${grid('#ff2a6d1f', 38)}`, ptex: lines(0, '#ffffff08', 3) },

	notes: { name: 'Notes', price: 300, group: 'desk', match: 'redpen', light: 1, bg: '#f1ebda', panel: '#fffef3', panel2: '#e6dec3', line: '#8b8f99', accent: '#2350a0', accent2: '#a62a24',
		font: `"Segoe Print", "Comic Sans MS", "Chalkboard SE", casual, ${KO}`, rb: '20px 6px 18px 7px/7px 18px 6px 20px', rp: '30px 8px 26px 9px/9px 26px 8px 30px', rt: '10px 4px 9px 5px/5px 9px 4px 10px', bb: '1.5px solid #3f4654', pb: '1.5px solid #3f4654', ps: '2px 3px 0 #00000026', tex: dots('#a3946b59', 0.9, 18, 18), ptex: `linear-gradient(90deg, #0000 9px, #d8555566 9px 10px, #0000 10px), repeating-linear-gradient(#0000 0 27px, #7fb0dc59 27px 28px)` },
	business: { name: 'Business presentation', price: 300, group: 'desk', match: 'confetti', light: 1, bg: '#e8ebf0', panel: '#ffffff', panel2: '#edf1f7', line: '#c3ccd9', accent: '#1f4e9c', accent2: '#0d6b63',
		font: `Calibri, Carlito, "Segoe UI", Arial, ${KO}`, r: 0.25, bb: '1px solid #c3ccd9', pb: '1px solid #c3ccd9', ps: 'inset 0 4px 0 #1f4e9c, 0 1px 5px #00000024', tex: 'linear-gradient(155deg, #1f4e9c1f 0 24%, #0000 24%), linear-gradient(335deg, #0d6b631f 0 18%, #0000 18%)' },
	blueprint: { name: 'Blueprint', price: 300, group: 'desk', match: 'drafting', bg: '#0b2a52', panel: '#0f3566', panel2: '#17457f', line: '#7fa9d9', accent: '#a9d4ff', accent2: '#ffe08a', muted: '#b3c9e6', bad: '#ff958e',
		font: `Bahnschrift, "DIN Alternate", ${SANS}, ${KO}`, r: 0, bb: '1px dashed #a9c9ee', pb: '1px solid #a9c9ee', ps: 'inset 0 0 0 3px #0f3566, inset 0 0 0 4px #a9c9ee59', tex: `${grid('#ffffff1f', 80)}, ${grid('#ffffff0d', 16)}`, ptex: grid('#ffffff0a', 16) },
	terminal: { name: 'Terminal', price: 800, group: 'desk', match: 'binary', bg: '#020a04', panel: '#06140a', panel2: '#0c2413', line: '#1f6b38', accent: '#4dff88', accent2: '#b6ff5c', text: '#c9ffd9', muted: '#74b88a', hl: '#ffd75e',
		font: `ui-monospace, Consolas, Menlo, monospace, ${KO}`, r: 0, bb: '1px solid #2a8a49', pb: '1px dashed #2a8a49', ps: 'inset 0 0 24px #1aff6a14', tex: lines(0, '#4dff880d', 3), ptex: lines(0, '#4dff880a', 3) },
	arcade: { name: 'Arcade', price: 2000, group: 'desk', match: 'pixels', bg: '#0d0820', panel: '#1a1140', panel2: '#2c1f66', line: '#6a55d6', accent: '#ffe14d', accent2: '#ff86ab', muted: '#ada2dc',
		font: `"Press Start 2P", "Lucida Console", ui-monospace, monospace, ${KO}`, r: 0, bb: '2px solid #000000', pb: '3px solid #6a55d6', bs: bevel('#ffffff40', '#00000073', 3), ps: 'inset 0 0 0 3px #000000', tex: 'repeating-conic-gradient(#ffffff0a 0 25%, #0000 0 50%) 0 0/16px 16px' }
};

/**
 * Particle styles. shape: dot | ring | box | line | shard | leaf | heart | coin (drawn by fx.js), or glyphs (text).
 * g gravity (negative rises), drag, power (speed), life, sway (side to side), size: multipliers or physics; missing = the original sparks.
 * icon: what the shop shows. colors are used where the game does not ask for its own.
 */
const V = '\uFE0E';   // text (not emoji) form, so the glyph takes the particle's colour
const PARTICLES = {
	sparks: { name: 'Sparks', price: 0, icon: '•' },
	stars: { name: 'Stars', price: 250, icon: '★', glyphs: ['★', '✦', '✧'] },
	petals: { name: 'Petals', price: 600, icon: '❀', glyphs: ['❀', '✿', '❁'] },
	hangul: { name: 'Hangul burst', price: 1200, icon: '한' },
	leaves: { name: 'Leaves', price: 250, icon: '❧', shape: 'leaf', colors: ['#8fd06a', '#d9c46a', '#c9793a'], g: 0.07, sway: 0.12, life: 1.6, size: 1.6 },
	snow: { name: 'Snow', price: 250, icon: '❄' + V, glyphs: ['❄' + V, '❅', '❆'], colors: ['#ffffff', '#bfe8ff', '#8fd0f0'], g: 0.05, sway: 0.1, life: 1.6 },
	bubbles: { name: 'Bubbles', price: 250, icon: '○', shape: 'ring', colors: ['#8fe3ff', '#d6f6ff', '#5fe3c0'], g: -0.08, sway: 0.1, life: 1.5, size: 1.7 },
	rubble: { name: 'Rubble', price: 250, icon: '◆', shape: 'shard', colors: ['#c9cfd8', '#8b919a', '#5e636b'], g: 0.42, size: 1.6 },
	splinters: { name: 'Wood chips', price: 250, icon: '❘', shape: 'box', colors: ['#eab06a', '#a86b35', '#f2cf9c'], g: 0.3, size: 1.2 },
	redpen: { name: 'Red pen', price: 250, icon: '✓', glyphs: ['✓', '○', '✎' + V, '!'], colors: ['#e0453c', '#4b7fd6'], g: 0.1 },
	confetti: { name: 'Confetti', price: 250, icon: '▰', shape: 'box', colors: ['#4b8bf0', '#1fa595', '#ffd166', '#ef6a62', '#b48cff'], g: 0.12, sway: 0.12, life: 1.5, size: 1.2 },
	drafting: { name: 'Drafting marks', price: 250, icon: '△', glyphs: ['+', '△', '○', '□', '∠'], colors: ['#cfe4ff', '#a9d4ff', '#ffe08a'], g: 0.04 },
	hearts: { name: 'Hearts', price: 600, icon: '♥' + V, shape: 'heart', colors: ['#ff6f9f', '#ffb7d5', '#ff4d6d'], g: -0.05, sway: 0.08, life: 1.4, size: 1.6 },
	embers: { name: 'Embers', price: 600, icon: '●', shape: 'dot', colors: ['#ffcf3a', '#ff8a2b', '#ff4a1a'], g: -0.13, sway: 0.14, life: 1.5, size: 0.8 },
	sunbeams: { name: 'Suns and seeds', price: 600, icon: '☀' + V, glyphs: ['☀' + V, '✿', '❧'], colors: ['#ffc53a', '#7cc04f', '#ff9f5a'], g: 0.05, sway: 0.08, life: 1.3 },
	sparkler: { name: 'Welding sparks', price: 600, icon: '⟋', shape: 'line', colors: ['#ffffff', '#ffe9a8', '#ffb347'], g: 0.3, power: 1.5 },
	fireworks: { name: 'Fireworks', price: 600, icon: '✺', shape: 'line', colors: ['#ff5a66', '#ffffff', '#6fa0ff'], g: 0.07, drag: 0.95, power: 1.7, life: 1.3 },
	trigrams: { name: 'Trigrams', price: 600, icon: '☰', glyphs: ['☰', '☵', '☲', '☷'], colors: ['#e2475a', '#5f8fea', '#ffffff'], g: 0.08 },
	suits: { name: 'Card suits', price: 600, icon: '♠' + V, glyphs: ['♠' + V, '♥' + V, '♣' + V, '♦' + V], colors: ['#ffffff', '#ff5a66'], g: 0.16 },
	webs: { name: 'Web shots', price: 600, icon: '✳' + V, glyphs: ['✳' + V, '✱', '⁕'], colors: ['#ffffff', '#ff6b62', '#8db8ff'], g: 0, drag: 0.92, power: 2 },
	binary: { name: 'Binary rain', price: 600, icon: '01', glyphs: ['0', '1'], colors: ['#4dff88', '#1fb858'], g: 0.2, spin: 0 },
	pixels: { name: 'Pixels', price: 600, icon: '■', shape: 'box', colors: ['#ffe14d', '#ff86ab', '#4de8ff', '#7dff8a'], g: 0.25, spin: 0, size: 1.5 },
	cashburst: { name: 'Coin shower', price: 1200, icon: '◉', shape: 'coin', colors: ['#ffd75e', '#f3ad3d', '#fff0b8'], g: 0.34, power: 1.3, life: 1.3, size: 1.7 },
	bats: { name: 'Bats', price: 1200, icon: '🦇', glyphs: ['🦇'], g: -0.06, sway: 0.2, life: 1.5, spin: 0.2 },
	magic: { name: 'Magic wand', price: 1200, icon: '✨', glyphs: ['✦', '♥' + V, '✧', '☾'], colors: ['#ff8fd0', '#ffe08a', '#c4a5ff', '#ffffff'], g: -0.03, sway: 0.08, life: 1.6 },
	glitch: { name: 'Glitch', price: 1200, icon: '▚', shape: 'box', colors: ['#f55cff', '#4de8ff', '#ffffff'], g: 0, drag: 0.9, power: 1.8, spin: 0, life: 0.8 },
	laser: { name: 'Laser', price: 1200, icon: '╱', shape: 'line', colors: ['#fcee0a', '#00f0ff', '#ff2a6d'], g: 0, drag: 1, power: 2, life: 0.7, size: 1.4 },
	cosmos: { name: 'Cosmos', price: 1200, icon: '☄' + V, glyphs: ['✦', '☄' + V, '○', '·', '☾'], colors: ['#a5b8ff', '#ff9de2', '#ffffff'], g: 0, drag: 0.96, life: 1.8 }
};

const own = (table, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
const isTheme = key => own(THEMES, key), isParticle = key => own(PARTICLES, key);

/** Every CSS variable (without the --) of a theme, defaults filled in. */
function vars(key) {
	const t = THEMES[key], px = n => `${+(n * (t.r === undefined ? 1 : t.r)).toFixed(1)}px`, base = t.light ? LIGHT : DARK, out = {};
	for (const k of ['bg', 'panel', 'panel2', 'line', 'accent', 'accent2', ...Object.keys(base)]) out[k] = t[k] || base[k];
	return Object.assign(out, { glow: t.accent + (t.light ? '40' : '59'), font: t.font || `${SANS}, ${KO}`, tex: t.tex || 'none', ptex: t.ptex || 'none', btex: t.btex || 'none',
		bb: t.bb || '0 solid #0000', pb: t.pb || `1px solid ${t.line}`, bs: t.bs || NONE, ps: t.ps || NONE, rb: t.rb || px(12), rp: t.rp || px(16), rt: t.rt || px(9) });
}
function css() {
	return Object.keys(THEMES).map(key => `[data-theme="${key}"]{color-scheme:${THEMES[key].light ? 'light' : 'dark'};${Object.entries(vars(key)).map(([k, v]) => `--${k}:${v}`).join(';')}}`).join('\n');
}

const api = { GROUPS, THEMES, PARTICLES, isTheme, isParticle, vars, css };
if (typeof document !== 'undefined' && document.head) {
	const el = document.createElement('style');
	el.id = 'theme-css';
	el.textContent = css();
	document.head.appendChild(el);
}
if (typeof window !== 'undefined') window.FC2Themes = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
