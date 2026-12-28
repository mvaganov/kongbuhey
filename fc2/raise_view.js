/**
 * fc2/raise_view.js - the paid way out of a negative score (browser global FC2RaiseView): tapping the score pill in Play asks, then pays.
 * Rules: FC2Core.raiseScore. Every function takes the app; app.act() sends "raise" to tap() and "raise-ok" to confirm().
 */
(function() {
'use strict';

const T = window.FC2Game.T, FX = window.FC2Fx;

function pay(app) {
	const r = app.core.raiseScore();
	if (!r || r.blocked) return;
	FX.sfx('buy');
	app.updateHud(); app.renderScreen(false);
	const pill = app.$('.playbar .mode');
	if (pill) { pill.classList.add('pop'); FX.floatText(pill, `−${r.cost} 냥`, 'gold'); }
}

/** The pill was tapped: ask first, until "Do not show this again" is ticked (Menu > Options turns the question back on). */
function tap(app) {
	if (!app.core.canRaise()) return;
	if (app.g.coins < T.RAISE_COST) { FX.sfx('deny'); app.toast(`Raising the score costs ${T.RAISE_COST} 냥 (you have ${Math.floor(app.g.coins)})`); return; }
	if (app.opts.raiseAsk === false) { pay(app); return; }
	const sc = app.unitOf(app.card.id).score;   // the unit is not named: on an English front that would give the answer away
	app.openModal('Raise this score?', `<p>Pay <b>${T.RAISE_COST} 냥</b> to raise this card's score from <b>${sc}</b> to <b>${sc + 1}</b>?</p>
		<p class="muted">It then needs fewer right answers to finish learning. This does not count as an answer.</p>
		<label class="row"><input type="checkbox" id="raise-skip"> Do not show this again</label>
		<div class="btn-row"><button type="button" class="btn" data-act="close-modal">Cancel</button><button type="button" class="btn primary" data-act="raise-ok">Pay ${T.RAISE_COST} 냥</button></div>`);
}

function confirm(app) {
	const skip = app.$('#raise-skip');
	if (skip && skip.checked) { app.opts.raiseAsk = false; app.saveOpts(); }
	app.closeModal();
	pay(app);
}

window.FC2RaiseView = { tap, confirm };
})();
