(function() {
/**
 * korean/concord/index.js
 *
 * Unified Concordance Subsystem Facade.
 * Re-exports all Korean concordance engines:
 * - argument_concord.js   (Subject, Object, Predicate, Container, Time, Adverb selection)
 * - adverbial_concord.js  (Adverb-Predicate & NPI concordance)
 * - classifier_concord.js (Numeral-Classifier-Noun concordance)
 * - spatial_concord.js    (Deictic & Locative-Verb concordance)
 * - mood_concord.js       (Mood, Modality & Negation concordance)
 * - clausal_validation.js (Inter-clausal connective concordance)
 */

// In the browser each engine already copies its own exports onto `window` (Object.assign(window, ...Exports)),
// so there is nothing left to merge: fall back to {}. Falling back to `window` spread `window` into itself and
// Object.assign(window, ...) threw a TypeError on the read-only `window` key in Chrome.
const argumentConcord = (typeof require !== 'undefined') ? require('./argument_concord.js') : {};
const adverbialConcord = (typeof require !== 'undefined') ? require('./adverbial_concord.js') : {};
const classifierConcord = (typeof require !== 'undefined') ? require('./classifier_concord.js') : {};
const spatialConcord = (typeof require !== 'undefined') ? require('./spatial_concord.js') : {};
const moodConcord = (typeof require !== 'undefined') ? require('./mood_concord.js') : {};
const clausalValidation = (typeof require !== 'undefined') ? require('./clausal_validation.js') : {};

const concordExports = {
	...argumentConcord,
	...adverbialConcord,
	...classifierConcord,
	...spatialConcord,
	...moodConcord,
	...clausalValidation
};

if (typeof window !== 'undefined') {
	Object.assign(window, concordExports);
}

if (typeof module !== 'undefined' && module.exports) {
	module.exports = concordExports;
}
})();

