(function() {
// Universal Constants
const { K } = (typeof require !== 'undefined') ? require('./constants.js') : (typeof window !== 'undefined' ? window : {});

/**
 * korean/analyzer/verb_suffix_rules.js
 *
 * Declarative verb and adnominal suffix rules table.
 * Maps conjugated surface suffixes to their canonical morphemes and stem types.
 *
 * Platform: Node.js & Browser (Vanilla JS, zero dependencies).
 */
// TODO why are there duplicate entries in this file? can duplicates be collapsed?
// TODO why can't all of this be represented in data.js inside language unit semantic data?
const VERB_SUFFIX_RULES = Object.freeze([
	// 5-syllable compound endings
	{ suffix: "도와주셨어요", stemType: K.FIXED_BASE, baseVerb: "도와주다", grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "이야기하셔서", stemType: K.FIXED_BASE, baseVerb: "이야기하다", grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-아/어서", pos: "Verb Ending", id: 459, gloss: "cause / sequential (ID 459)" }] },
	{ suffix: "이야기했어요", stemType: K.FIXED_BASE, baseVerb: "이야기하다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "익숙해졌어요", stemType: K.FIXED_BASE, baseVerb: "익숙하다", grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "재미있었어요", stemType: K.FIXED_BASE, baseVerb: "재미있다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "어려웠어요", stemType: K.FIXED_BASE, baseVerb: "어렵다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "어려웠지만", stemType: K.FIXED_BASE, baseVerb: "어렵다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	{ suffix: "해야겠습니다", stemType: K.HADA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "아야겠습니다", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "어야겠습니다", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "하시는군요", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-는군요", pos: "Verb Ending", id: 1645, gloss: "realization exclamatory (ID 1645)" }] },
	{ suffix: "하겠습니다", stemType: K.HADA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	// -어야겠다 (ID 911), polite and -네요 forms; "야겠..." after an open or contracted stem (가야, 싸야, 도와줘야)
	{ suffix: "해야겠어요", stemType: K.HADA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "어야겠어요", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "아야겠어요", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "야겠어요", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "해야겠어", stemType: K.HADA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "어야겠어", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "아야겠어", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "야겠어", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "해야겠네요", stemType: K.HADA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-네요", pos: "Verb Ending", id: 839, gloss: "realization/surprise (ID 839)" }] },
	{ suffix: "어야겠네요", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-네요", pos: "Verb Ending", id: 839, gloss: "realization/surprise (ID 839)" }] },
	{ suffix: "아야겠네요", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-네요", pos: "Verb Ending", id: 839, gloss: "realization/surprise (ID 839)" }] },
	{ suffix: "야겠네요", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-네요", pos: "Verb Ending", id: 839, gloss: "realization/surprise (ID 839)" }] },
	// Strong intention plain declarative (-어야겠다 ID 911, 1156)
	{ suffix: "해야겠다", stemType: K.HADA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "아야겠다", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "어야겠다", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "가야겠다", stemType: K.FIXED_BASE, baseVerb: "가다", grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "봐야겠다", stemType: K.FIXED_BASE, baseVerb: "보다", grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	// Immediate sequence endings (-자마자 ID 1558)
	{ suffix: "하자마자", stemType: K.HADA, grammar: [{ text: "-자마자", pos: "Verb Ending", id: 1558, gloss: "as soon as (ID 1558)" }] },
	{ suffix: "자마자", stemType: K.STEM_DA, grammar: [{ text: "-자마자", pos: "Verb Ending", id: 1558, gloss: "as soon as (ID 1558)" }] },
	// Formal contrast endings (-습니다만 ID 50, 461)
	{ suffix: "합니다만", stemType: K.HADA, grammar: [{ text: "-습니다만", pos: "Verb Ending", id: 1212, gloss: "formal contrast '..., but' (ID 1212)" }] },
	{ suffix: "습니다만", stemType: K.STEM_DA, grammar: [{ text: "-습니다만", pos: "Verb Ending", id: 1212, gloss: "formal contrast '..., but' (ID 1212)" }] },
	{ suffix: "ㅂ니다만", stemType: "stem_b_nida", grammar: [{ text: "-습니다만", pos: "Verb Ending", id: 1212, gloss: "formal contrast '..., but' (ID 1212)" }] },
	{ suffix: "입니다만", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-습니다만", pos: "Verb Ending", id: 1212, gloss: "formal contrast '..., but' (ID 1212)" }] },   // 사람입니다만
	// Intention condition endings (-(으)려면 ID 1259)
	{ suffix: "으시려면", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-으려면", pos: "Verb Ending", id: 1259, gloss: "intention condition (ID 1259)" }] },
	{ suffix: "하시려면", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-으려면", pos: "Verb Ending", id: 1259, gloss: "intention condition (ID 1259)" }] },
	{ suffix: "시려면", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-으려면", pos: "Verb Ending", id: 1259, gloss: "intention condition (ID 1259)" }] },
	{ suffix: "으려면", stemType: K.STEM_DA, grammar: [{ text: "-으려면", pos: "Verb Ending", id: 1259, gloss: "intention condition (ID 1259)" }] },
	{ suffix: "하려면", stemType: K.HADA, grammar: [{ text: "-으려면", pos: "Verb Ending", id: 1259, gloss: "intention condition (ID 1259)" }] },
	{ suffix: "려면", stemType: K.STEM_DA, grammar: [{ text: "-으려면", pos: "Verb Ending", id: 1259, gloss: "intention condition (ID 1259)" }] },
	// Honorific present adnominal endings (-(으)시는 ID 678, 645)
	{ suffix: "하시는", stemType: K.HADA, isAdnominal: true, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-는", pos: "Adnominal Ending", id: 645, gloss: "present adnominal (ID 645)" }] },
	{ suffix: "으시는", stemType: K.STEM_DA, isAdnominal: true, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-는", pos: "Adnominal Ending", id: 645, gloss: "present adnominal (ID 645)" }] },
	{ suffix: "시는", stemType: K.STEM_DA, isAdnominal: true, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-는", pos: "Adnominal Ending", id: 645, gloss: "present adnominal (ID 645)" }] },
	// Retrospective adnominal endings (-던 ID 1490)
	{ suffix: "하셨던", stemType: K.HADA, isAdnominal: true, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-던", pos: "Adnominal Ending", id: 1490, gloss: "retrospective adnominal (ID 1490)" }] },
	{ suffix: "으셨던", stemType: K.STEM_DA, isAdnominal: true, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-던", pos: "Adnominal Ending", id: 1490, gloss: "retrospective adnominal (ID 1490)" }] },
	{ suffix: "셨던", stemType: K.STEM_DA, isAdnominal: true, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-던", pos: "Adnominal Ending", id: 1490, gloss: "retrospective adnominal (ID 1490)" }] },
	{ suffix: "했던", stemType: K.HADA, isAdnominal: true, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-던", pos: "Adnominal Ending", id: 1490, gloss: "retrospective adnominal (ID 1490)" }] },
	{ suffix: "았던", stemType: K.STEM_DA, isAdnominal: true, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-던", pos: "Adnominal Ending", id: 1490, gloss: "retrospective adnominal (ID 1490)" }] },
	{ suffix: "었던", stemType: K.STEM_DA, isAdnominal: true, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-던", pos: "Adnominal Ending", id: 1490, gloss: "retrospective adnominal (ID 1490)" }] },
	{ suffix: "시던", stemType: K.STEM_DA, isAdnominal: true, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-던", pos: "Adnominal Ending", id: 1490, gloss: "retrospective adnominal (ID 1490)" }] },   // 키우시던, 드시던
	{ suffix: "었던데요", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-던데요", pos: "Verb Ending", id: 1506, gloss: "past observation (ID 1506)" }] },
	{ suffix: "던데요", stemType: "stem_past_contracted", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-던데요", pos: "Verb Ending", id: 1506, gloss: "past observation (ID 1506)" }] },   // 갔던데요, 끝났던데요
	{ suffix: "던데요", stemType: K.STEM_DA, grammar: [{ text: "-던데요", pos: "Verb Ending", id: 1506, gloss: "past observation (ID 1506)" }] },   // 가던데요, 좋던데요
	{ suffix: "던데", stemType: K.STEM_DA, grammar: [{ text: "-던데요", pos: "Verb Ending", id: 1506, gloss: "past observation (ID 1506)" }] },   // 있던데, 많던데 (informal)
	{ suffix: "던", stemType: K.STEM_DA, isAdnominal: true, grammar: [{ text: "-던", pos: "Adnominal Ending", id: 1490, gloss: "retrospective adnominal (ID 1490)" }] },
	// Prerequisite condition endings (-아/어야 ID 1276)
	{ suffix: "하셔야", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-아/어야", pos: "Verb Ending", id: 1276, gloss: "prerequisite condition (ID 1276)" }] },
	{ suffix: "으셔야", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-아/어야", pos: "Verb Ending", id: 1276, gloss: "prerequisite condition (ID 1276)" }] },
	{ suffix: "셔야", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-아/어야", pos: "Verb Ending", id: 1276, gloss: "prerequisite condition (ID 1276)" }] },
	{ suffix: "해야", stemType: K.HADA, grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 1276, gloss: "prerequisite condition (ID 1276)" }] },
	{ suffix: "아야", stemType: K.STEM_DA, grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 1276, gloss: "prerequisite condition (ID 1276)" }] },
	{ suffix: "어야", stemType: K.STEM_DA, grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 1276, gloss: "prerequisite condition (ID 1276)" }] },
	// Interrogative clause connective (-는지 ID 1211)
	{ suffix: "하는지", stemType: K.HADA, grammar: [{ text: "-는지", pos: "Verb Ending", id: 1211, gloss: "interrogative connective (ID 1211)" }] },
	// -는지/은지/ㄴ지 (ID 1211) on descriptive verbs, honorific and copula stems; honorific formal forms (ch10)
	{ suffix: "시는지", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-는지", pos: "Verb Ending", id: 1211, gloss: "interrogative connective (ID 1211)" }] },   // 오시는지
	{ suffix: "한지", stemType: K.HADA, grammar: [{ text: "-는지", pos: "Verb Ending", id: 1211, gloss: "interrogative connective (ID 1211)" }] },   // 필요한지
	{ suffix: "은지", stemType: K.STEM_DA, grammar: [{ text: "-는지", pos: "Verb Ending", id: 1211, gloss: "interrogative connective (ID 1211)" }] },   // 많은지
	{ suffix: "인지", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-는지", pos: "Verb Ending", id: 1211, gloss: "interrogative connective (ID 1211)" }] },   // 누구인지, 언제인지
	{ suffix: "셨는데", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },   // 나가셨는데
	{ suffix: "셨습니다", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },   // 퇴근하셨습니다
	{ suffix: "셨습니까", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "~습니까 / ~ㅂ니까", pos: "Verb Ending", id: 1855, gloss: "formal interrogative (ID 1855)" }] },   // 준비하셨습니까
	{ suffix: "시겠습니까", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "~습니까 / ~ㅂ니까", pos: "Verb Ending", id: 1855, gloss: "formal interrogative (ID 1855)" }] },   // 오시겠습니까
	{ suffix: "이십니까", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "~습니까 / ~ㅂ니까", pos: "Verb Ending", id: 1855, gloss: "formal interrogative (ID 1855)" }] },   // 일이십니까
	{ suffix: "셔도", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-아/어도", pos: "Verb Ending", id: 572, gloss: "even if / permission (ID 572)" }] },   // 주셔도
	{ suffix: "겠는데", stemType: K.STEM_DA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },   // 모르겠는데
	{ suffix: "는지", stemType: K.STEM_DA, grammar: [{ text: "-는지", pos: "Verb Ending", id: 1211, gloss: "interrogative connective (ID 1211)" }] },
	// Plain past declarative endings (-았다 / -었다 ID 335, 1156)
	{ suffix: "다녀왔다", stemType: K.FIXED_BASE, baseVerb: "다녀오다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "들어갔다", stemType: K.FIXED_BASE, baseVerb: "들어가다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "물어봤다", stemType: K.FIXED_BASE, baseVerb: "물어보다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "왔다", stemType: K.FIXED_BASE, baseVerb: "오다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "봤다", stemType: K.FIXED_BASE, baseVerb: "보다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "갔다", stemType: K.FIXED_BASE, baseVerb: "가다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "했다", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "았다", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "었다", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	// Plain present declarative endings (-(느)ㄴ다 ID 1156)
	{ suffix: "한다", stemType: K.HADA, grammar: [{ text: "-ㄴ다", pos: "Verb Ending", id: 1156, gloss: "plain present declarative (ID 1156)" }] },
	{ suffix: "는다", stemType: K.STEM_DA, grammar: [{ text: "-는다", pos: "Verb Ending", id: 1156, gloss: "plain present declarative (ID 1156)" }] },
	// Indirect declarative quotation endings (-는다고 / -다고 ID 1347)
	{ suffix: "했다고", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다고", pos: "Verb Ending", id: 1347, gloss: "indirect declarative quotation (ID 1347)" }] },
	{ suffix: "았다고", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다고", pos: "Verb Ending", id: 1347, gloss: "indirect declarative quotation (ID 1347)" }] },
	{ suffix: "었다고", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다고", pos: "Verb Ending", id: 1347, gloss: "indirect declarative quotation (ID 1347)" }] },
	{ suffix: "는다고", stemType: K.STEM_DA, grammar: [{ text: "-는다고", pos: "Verb Ending", id: 1347, gloss: "indirect declarative quotation (ID 1347)" }] },
	{ suffix: "한다고", stemType: K.HADA, grammar: [{ text: "-ㄴ다고", pos: "Verb Ending", id: 1347, gloss: "indirect declarative quotation (ID 1347)" }] },
	{ suffix: "하다고", stemType: K.HADA, grammar: [{ text: "-다고", pos: "Verb Ending", id: 1347, gloss: "indirect declarative quotation (ID 1347)" }] },
	{ suffix: "겠다고", stemType: K.STEM_DA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "-다고", pos: "Verb Ending", id: 1347, gloss: "indirect declarative quotation (ID 1347)" }] },
	{ suffix: "다고", stemType: K.STEM_DA, grammar: [{ text: "-다고", pos: "Verb Ending", id: 1347, gloss: "indirect declarative quotation (ID 1347)" }] },
	{ suffix: "다고", stemType: "stem_n_da", grammar: [{ text: "-ㄴ다고", pos: "Verb Ending", id: 1347, gloss: "indirect declarative quotation (ID 1347)" }] },   // 간다고, 준다고: ㄴ merged into a vowel stem
	// Indirect interrogative quotation endings (-냐고 ID 1346)
	{ suffix: "하냐고", stemType: K.HADA, grammar: [{ text: "-냐고", pos: "Verb Ending", id: 1346, gloss: "indirect interrogative quotation (ID 1346)" }] },
	{ suffix: "냐고", stemType: K.STEM_DA, grammar: [{ text: "-냐고", pos: "Verb Ending", id: 1346, gloss: "indirect interrogative quotation (ID 1346)" }] },
	// Indirect propositive quotation endings (-자고 ID 1363)
	{ suffix: "하자고", stemType: K.HADA, grammar: [{ text: "-자고", pos: "Verb Ending", id: 1363, gloss: "indirect propositive quotation (ID 1363)" }] },
	{ suffix: "자고", stemType: K.STEM_DA, grammar: [{ text: "-자고", pos: "Verb Ending", id: 1363, gloss: "indirect propositive quotation (ID 1363)" }] },
	// Indirect imperative quotation endings (-(으)라고 ID 1362)
	{ suffix: "하라고", stemType: K.HADA, grammar: [{ text: "-(으)라고", pos: "Verb Ending", id: 1362, gloss: "indirect imperative quotation (ID 1362)" }] },
	{ suffix: "으라고", stemType: K.STEM_DA, grammar: [{ text: "-(으)라고", pos: "Verb Ending", id: 1362, gloss: "indirect imperative quotation (ID 1362)" }] },
	{ suffix: "라고", stemType: K.STEM_DA, grammar: [{ text: "-(으)라고", pos: "Verb Ending", id: 1362, gloss: "indirect imperative quotation (ID 1362)" }] },
	// Plain imperative endings (-아라 / -어라 ID 1182)
	{ suffix: "와라", stemType: K.FIXED_BASE, baseVerb: "오다", grammar: [{ text: "-아라/어라", pos: "Verb Ending", id: 1182, gloss: "plain imperative (ID 1182)" }] },
	{ suffix: "가라", stemType: K.FIXED_BASE, baseVerb: "가다", grammar: [{ text: "-아라/어라", pos: "Verb Ending", id: 1182, gloss: "plain imperative (ID 1182)" }] },
	{ suffix: "해라", stemType: K.HADA, grammar: [{ text: "-아라/어라", pos: "Verb Ending", id: 1182, gloss: "plain imperative (ID 1182)" }] },
	{ suffix: "아라", stemType: K.STEM_DA, grammar: [{ text: "-아라/어라", pos: "Verb Ending", id: 1182, gloss: "plain imperative (ID 1182)" }] },
	{ suffix: "어라", stemType: K.STEM_DA, grammar: [{ text: "-아라/어라", pos: "Verb Ending", id: 1182, gloss: "plain imperative (ID 1182)" }] },
	// Honorific plain present declarative endings (-(으)신다 ID 678, 1156)
	{ suffix: "하신다", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-ㄴ다", pos: "Verb Ending", id: 1156, gloss: "plain present declarative (ID 1156)" }] },
	{ suffix: "으신다", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-ㄴ다", pos: "Verb Ending", id: 1156, gloss: "plain present declarative (ID 1156)" }] },
	{ suffix: "신다", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-ㄴ다", pos: "Verb Ending", id: 1156, gloss: "plain present declarative (ID 1156)" }] },
	// Inchoative volition/conjecture contrastive endings (-아/어지겠지만 ID 801, 838, 461)
	{ suffix: "지겠지만", stemType: "stem_inchoative_cond", grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	// Volition/conjecture contrastive endings (-겠지만 ID 838, 461)
	{ suffix: "하겠지만", stemType: K.HADA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	{ suffix: "겠지만", stemType: K.STEM_DA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	// Informal past endings (-았어 / -었어 / 했어 ID 335, 459)
	{ suffix: "했어", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "았어", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "었어", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	// Plain exclamatory endings (-(느)ㄴ구나 / -구나 ID 1949)
	{ suffix: "하는구나", stemType: K.HADA, grammar: [{ text: "-는구나", pos: "Verb Ending", id: 1949, gloss: "plain exclamatory (ID 1949)" }] },
	{ suffix: "는구나", stemType: K.STEM_DA, grammar: [{ text: "-는구나", pos: "Verb Ending", id: 1949, gloss: "plain exclamatory (ID 1949)" }] },
	{ suffix: "하구나", stemType: K.HADA, grammar: [{ text: "-구나", pos: "Verb Ending", id: 1949, gloss: "plain exclamatory (ID 1949)" }] },
	{ suffix: "구나", stemType: K.STEM_DA, grammar: [{ text: "-구나", pos: "Verb Ending", id: 1949, gloss: "plain exclamatory (ID 1949)" }] },
	{ suffix: "했구나", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-구나", pos: "Verb Ending", id: 1949, gloss: "plain exclamatory (ID 1949)" }] },
	{ suffix: "았구나", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-구나", pos: "Verb Ending", id: 1949, gloss: "plain exclamatory (ID 1949)" }] },
	{ suffix: "었구나", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-구나", pos: "Verb Ending", id: 1949, gloss: "plain exclamatory (ID 1949)" }] },
	{ suffix: "졌구나", stemType: "stem_inchoative_past_guna", grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-구나", pos: "Verb Ending", id: 1949, gloss: "plain exclamatory (ID 1949)" }] },
	// Formal interrogative endings (~습니까 / ~ㅂ니까 ID 1855)
	{ suffix: "합니까", stemType: K.HADA, grammar: [{ text: "~습니까 / ~ㅂ니까", pos: "Verb Ending", id: 1855, gloss: "formal interrogative (ID 1855)" }] },
	{ suffix: "습니까", stemType: K.STEM_DA, grammar: [{ text: "~습니까 / ~ㅂ니까", pos: "Verb Ending", id: 1855, gloss: "formal interrogative (ID 1855)" }] },
	// Past action reversal endings (-었다가 ID 1198)
	{ suffix: "했다가", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-었다가", pos: "Verb Ending", id: 1198, gloss: "completed action reversal (ID 1198)" }] },
	{ suffix: "았다가", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-었다가", pos: "Verb Ending", id: 1198, gloss: "completed action reversal (ID 1198)" }] },
	{ suffix: "었다가", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-었다가", pos: "Verb Ending", id: 1198, gloss: "completed action reversal (ID 1198)" }] },
	// Interruption connective endings (-다가 ID 1239)
	{ suffix: "하다가", stemType: K.HADA, grammar: [{ text: "-다가", pos: "Verb Ending", id: 1239, gloss: "interruption connective (ID 1239)" }] },
	{ suffix: "다가", stemType: K.STEM_DA, grammar: [{ text: "-다가", pos: "Verb Ending", id: 1239, gloss: "interruption connective (ID 1239)" }] },
	// Formal propositive endings (-(으)ㅂ시다 ID 1736)
	{ suffix: "합시다", stemType: K.HADA, grammar: [{ text: "-(으)ㅂ시다", pos: "Verb Ending", id: 1736, gloss: "formal propositive (ID 1736)" }] },
	{ suffix: "읍시다", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㅂ시다", pos: "Verb Ending", id: 1736, gloss: "formal propositive (ID 1736)" }] },
	{ suffix: "시다", stemType: "stem_b_nida", grammar: [{ text: "-(으)ㅂ시다", pos: "Verb Ending", id: 1736, gloss: "formal propositive (ID 1736)" }] },
	// Intention / suggestion request endings (-(으)ㄹ래 ID 1199)
	// Negative copula 아니다 (a Grammar unit, so the stem rules skip it): its common forms, 아니에요 / 아니야 irregular
	{ suffix: "아니에요", stemType: K.FIXED_BASE, baseVerb: "아니다", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "아니야", stemType: K.FIXED_BASE, baseVerb: "아니다", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "아닙니다", stemType: K.FIXED_BASE, baseVerb: "아니다", grammar: [{ text: "-ㅂ니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "아니고", stemType: K.FIXED_BASE, baseVerb: "아니다", grammar: [{ text: "-고", pos: "Connective", id: 336, gloss: "and (ID 336)" }] },
	{ suffix: "아닌데", stemType: K.FIXED_BASE, baseVerb: "아니다", grammar: [{ text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "아니면", stemType: K.FIXED_BASE, baseVerb: "아니다", grammar: [{ text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	{ suffix: "아니지만", stemType: K.FIXED_BASE, baseVerb: "아니다", grammar: [{ text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	{ suffix: "줄래", stemType: K.FIXED_BASE, baseVerb: "주다", grammar: [{ text: "-(으)ㄹ래", pos: "Verb Ending", id: 1199, gloss: "intention / request (ID 1199)" }] },
	{ suffix: "할래", stemType: K.HADA, grammar: [{ text: "-(으)ㄹ래", pos: "Verb Ending", id: 1199, gloss: "intention / request (ID 1199)" }] },
	{ suffix: "을래", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄹ래", pos: "Verb Ending", id: 1199, gloss: "intention / request (ID 1199)" }] },
	{ suffix: "ㄹ래", stemType: "stem_l_kkayo", grammar: [{ text: "-(으)ㄹ래", pos: "Verb Ending", id: 1199, gloss: "intention / request (ID 1199)" }] },
	{ suffix: "할래요", stemType: K.HADA, grammar: [{ text: "-(으)ㄹ래", pos: "Verb Ending", id: 1199, gloss: "intention / request (ID 1199)" }] },
	{ suffix: "을래요", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄹ래", pos: "Verb Ending", id: 1199, gloss: "intention / request (ID 1199)" }] },
	{ suffix: "래요", stemType: "stem_l_kkayo", grammar: [{ text: "-(으)ㄹ래", pos: "Verb Ending", id: 1199, gloss: "intention / request (ID 1199)" }] },   // 볼래요, 마실래요 (the "ㄹ래" jamo suffix above never matches a syllable)
	{ suffix: "래", stemType: "stem_l_kkayo", grammar: [{ text: "-(으)ㄹ래", pos: "Verb Ending", id: 1199, gloss: "intention / request (ID 1199)" }] },
	// Promise endings (-(으)ㄹ게요 ID 484): 갈게요, 할게, 닫을게
	{ suffix: "할게요", stemType: K.HADA, grammar: [{ text: "-(으)ㄹ게요", pos: "Verb Ending", id: 484, gloss: "I will (promise) (ID 484)" }] },
	{ suffix: "할게", stemType: K.HADA, grammar: [{ text: "-(으)ㄹ게요", pos: "Verb Ending", id: 484, gloss: "I will (promise) (ID 484)" }] },
	{ suffix: "을게요", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄹ게요", pos: "Verb Ending", id: 484, gloss: "I will (promise) (ID 484)" }] },
	{ suffix: "을게", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄹ게요", pos: "Verb Ending", id: 484, gloss: "I will (promise) (ID 484)" }] },
	{ suffix: "게요", stemType: "stem_l_kkayo", grammar: [{ text: "-(으)ㄹ게요", pos: "Verb Ending", id: 484, gloss: "I will (promise) (ID 484)" }] },
	{ suffix: "게", stemType: "stem_l_kkayo", grammar: [{ text: "-(으)ㄹ게요", pos: "Verb Ending", id: 484, gloss: "I will (promise) (ID 484)" }] },
	// Plain-speech questions and suggestions: 가니, 했니 (-니? ID 1157), 먹자 (~자 ID 51), 좋겠다
	{ suffix: "니", stemType: "stem_past_contracted", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-니?", pos: "Verb Ending", id: 1157, gloss: "casual question (ID 1157)" }] },
	{ suffix: "니", stemType: K.STEM_DA, grammar: [{ text: "-니?", pos: "Verb Ending", id: 1157, gloss: "casual question (ID 1157)" }] },
	{ suffix: "자", stemType: K.STEM_DA, grammar: [{ text: "~자", pos: "Verb Ending", id: 51, gloss: "let's (ID 51)" }] },
	{ suffix: "겠다", stemType: K.STEM_DA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 837, gloss: "conjecture (ID 837)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	// Background / soft statement polite endings (-는데요 / -(으)ㄴ데요 ID 1292)
	{ suffix: "았는데요", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는데요", pos: "Verb Ending", id: 1292, gloss: "background / soft statement (ID 1292)" }] },
	{ suffix: "었는데요", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는데요", pos: "Verb Ending", id: 1292, gloss: "background / soft statement (ID 1292)" }] },
	{ suffix: "했는데요", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는데요", pos: "Verb Ending", id: 1292, gloss: "background / soft statement (ID 1292)" }] },
	{ suffix: "운데요", stemType: "stem_b_irregular", grammar: [{ text: "-(으)ㄴ데요", pos: "Verb Ending", id: 1292, gloss: "background / soft statement (ID 1292)" }] },
	{ suffix: "인데요", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-는데요", pos: "Verb Ending", id: 1292, gloss: "background / soft statement (ID 1292)" }] },
	{ suffix: "인데요", stemType: K.STEM_DA, grammar: [{ text: "-는데요", pos: "Verb Ending", id: 1292, gloss: "background / soft statement (ID 1292)" }] },
	{ suffix: "는데요", stemType: K.STEM_DA, grammar: [{ text: "-는데요", pos: "Verb Ending", id: 1292, gloss: "background / soft statement (ID 1292)" }] },
	{ suffix: "은데요", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄴ데요", pos: "Verb Ending", id: 1292, gloss: "background / soft statement (ID 1292)" }] },
	{ suffix: "ㄴ데요", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄴ데요", pos: "Verb Ending", id: 1292, gloss: "background / soft statement (ID 1292)" }] },
	{ suffix: "한데요", stemType: K.HADA, grammar: [{ text: "-(으)ㄴ데요", pos: "Verb Ending", id: 1292, gloss: "background / soft statement (ID 1292)" }] },
	// Clausal contrast / background endings (-(으)ㄴ데 ID 621)
	{ suffix: "인데", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-(으)ㄴ데", pos: "Verb Ending", id: 621, gloss: "clausal connective (ID 621)" }] },
	{ suffix: "운데", stemType: "stem_b_irregular", grammar: [{ text: "-(으)ㄴ데", pos: "Verb Ending", id: 621, gloss: "clausal connective (ID 621)" }] },
	{ suffix: "우니까", stemType: "stem_b_irregular", grammar: [{ text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },   // 더우니까 (ㅂ-irregular)
	{ suffix: "우면", stemType: "stem_b_irregular", grammar: [{ text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },   // 싱거우면, 추우면 (ㅂ-irregular)
	{ suffix: "한데", stemType: K.HADA, grammar: [{ text: "-(으)ㄴ데", pos: "Verb Ending", id: 621, gloss: "clausal connective (ID 621)" }] },
	{ suffix: "은데", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄴ데", pos: "Verb Ending", id: 621, gloss: "clausal connective (ID 621)" }] },
	{ suffix: "데요", stemType: "stem_n_da", grammar: [{ text: "-(으)ㄴ데요", pos: "Verb Ending", id: 1292, gloss: "background / soft statement (ID 1292)" }] },   // 예쁜데요, 바쁜데요: ㄴ fused into a vowel stem
	{ suffix: "ㄴ데", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄴ데", pos: "Verb Ending", id: 621, gloss: "clausal connective (ID 621)" }] },
	{ suffix: "데", stemType: "stem_n_da", grammar: [{ text: "-(으)ㄴ데", pos: "Verb Ending", id: 621, gloss: "clausal connective (ID 621)" }] },   // 큰데, 비싼데: ㄴ merged into the stem syllable
	// Contracted open informal connectives
	{ suffix: "꿔", stemType: K.FIXED_BASE, baseVerb: "꾸다", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "줘", stemType: K.FIXED_BASE, baseVerb: "주다", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	// Interrogative endings (-(으)ㄴ가요 ID 932, -나요 ID 930)
	{ suffix: "은가요", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄴ가요", pos: "Verb Ending", id: 932, gloss: "polite interrogative (ID 932)" }] },
	{ suffix: "한가요", stemType: K.HADA, grammar: [{ text: "-(으)ㄴ가요", pos: "Verb Ending", id: 932, gloss: "polite interrogative (ID 932)" }] },
	{ suffix: "인가요", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-(으)ㄴ가요", pos: "Verb Ending", id: 932, gloss: "polite interrogative (ID 932)" }] },   // 사람인가요, 언제인가요
	{ suffix: "인가요", stemType: K.FIXED_BASE, baseVerb: "이다", grammar: [{ text: "-(으)ㄴ가요", pos: "Verb Ending", id: 932, gloss: "polite interrogative (ID 932)" }] },
	{ suffix: "운가요", stemType: "stem_b_irregular", grammar: [{ text: "-(으)ㄴ가요", pos: "Verb Ending", id: 932, gloss: "polite interrogative (ID 932)" }] },   // 매운가요
	{ suffix: "가요", stemType: "stem_n_da", grammar: [{ text: "-(으)ㄴ가요", pos: "Verb Ending", id: 932, gloss: "polite interrogative (ID 932)" }] },   // 큰가요, 어떤가요 (ㄴ merged into the stem; ㅎ-irregular too)
	{ suffix: "하셨나요", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-나요", pos: "Verb Ending", id: 930, gloss: "polite interrogative (ID 930)" }] },
	{ suffix: "셨나요", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-나요", pos: "Verb Ending", id: 930, gloss: "polite interrogative (ID 930)" }] },   // 오셨나요
	{ suffix: "나요", stemType: K.STEM_DA, grammar: [{ text: "-나요", pos: "Verb Ending", id: 930, gloss: "polite interrogative (ID 930)" }] },
	// Polite honorific endings (-(으)세요 ID 416)
	{ suffix: "으세요", stemType: K.STEM_DA, grammar: [{ text: "-(으)세요", pos: "Verb Ending", id: 416, gloss: "polite honorific ending (ID 416)" }] },
	{ suffix: "하세요", stemType: K.HADA, grammar: [{ text: "-(으)세요", pos: "Verb Ending", id: 416, gloss: "polite honorific ending (ID 416)" }] },
	{ suffix: "세요", stemType: K.STEM_DA, grammar: [{ text: "-(으)세요", pos: "Verb Ending", id: 416, gloss: "polite honorific ending (ID 416)" }] },
	// ㅎ-irregular polite endings
	{ suffix: "어때요", stemType: K.FIXED_BASE, baseVerb: "어떻다", grammar: [{ text: "-아/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "어때", stemType: K.FIXED_BASE, baseVerb: "어떻다", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "봐", stemType: K.FIXED_BASE, baseVerb: "보다", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal / sequential (ID 459)" }] },
	{ suffix: "사가지고", stemType: K.FIXED_BASE, baseVerb: "사다", grammar: [{ text: "-아/어 가지고", pos: "Grammar Pattern", id: 1140, gloss: "and then, having done (ID 1140)" }] },
	{ suffix: "이니까", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "입니까", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "~습니까 / ~ㅂ니까", pos: "Verb Ending", id: 1855, gloss: "formal interrogative (ID 1855)" }] },   // 학생입니까, 무엇입니까
	{ suffix: "니까", stemType: "stem_b_nida", grammar: [{ text: "~습니까 / ~ㅂ니까", pos: "Verb Ending", id: 1855, gloss: "formal interrogative (ID 1855)" }] },   // 삽니까, 갑니까: ㅂ sits in the stem's last syllable (the old "ㅂ니까" suffix never matched)
	{ suffix: "니까", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },   // 무료니까: 이 drops after a vowel; a noun stem is required
	{ suffix: "이네요", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-네요", pos: "Verb Ending", id: 839, gloss: "realization/surprise (ID 839)" }] },
	{ suffix: "이군요", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-군요", pos: "Verb Ending", id: 1645, gloss: "realization exclamatory (ID 1645)" }] },
	{ suffix: "네요", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-네요", pos: "Verb Ending", id: 839, gloss: "realization/surprise (ID 839)" }] },   // 목걸이네요: 이 drops after a vowel; a noun stem is required
	{ suffix: "군요", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-군요", pos: "Verb Ending", id: 1645, gloss: "realization exclamatory (ID 1645)" }] },   // 친구군요
	{ suffix: "이니", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-니?", pos: "Verb Ending", id: 1157, gloss: "casual question (ID 1157)" }] },   // 학생이니?
	{ suffix: "니", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-니?", pos: "Verb Ending", id: 1157, gloss: "casual question (ID 1157)" }] },   // 친구니?, 거니?
	{ suffix: "이지요", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "지요", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },   // 제주도지요: 이 drops after a vowel; a noun stem is required
	{ suffix: "이십니다", stemType: "copula_inikka", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific (ID 678)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "그래요", stemType: K.FIXED_BASE, baseVerb: "그렇다", grammar: [{ text: "-아/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "이래요", stemType: K.FIXED_BASE, baseVerb: "이렇다", grammar: [{ text: "-아/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	// Polite additive and connective -고 endings
	{ suffix: "했고요", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }, { text: "-요", pos: "Particle", id: 49, gloss: "polite particle (ID 49)" }] },
	{ suffix: "았고요", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }, { text: "-요", pos: "Particle", id: 49, gloss: "polite particle (ID 49)" }] },
	{ suffix: "었고요", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }, { text: "-요", pos: "Particle", id: 49, gloss: "polite particle (ID 49)" }] },
	{ suffix: "하고요", stemType: K.HADA, grammar: [{ text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }, { text: "-요", pos: "Particle", id: 49, gloss: "polite particle (ID 49)" }] },
	{ suffix: "고요", stemType: K.STEM_DA, grammar: [{ text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }, { text: "-요", pos: "Particle", id: 49, gloss: "polite particle (ID 49)" }] },
	// Confirmation endings (-지요 / -죠 / -지)
	{ suffix: "됐지", stemType: K.FIXED_BASE, baseVerb: "되다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "했지", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "았지", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "었지", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "하지요", stemType: K.HADA, grammar: [{ text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "지요", stemType: K.STEM_DA, grammar: [{ text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "죠", stemType: K.STEM_DA, grammar: [{ text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "지", stemType: K.STEM_DA, grammar: [{ text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },

	// Suggestion / Interrogative endings (-(으)ㄹ까요? / -(으)ㄹ까 ID 1021)
	{ suffix: "일까요", stemType: "copula_l_kkayo", grammar: [{ text: "이다", pos: "Copula", id: 56, gloss: "copula 'be' (ID 56)" }, { text: "-(으)ㄹ까요?", pos: "Verb Ending", id: 1021, gloss: "shall we? / is it? (ID 1021)" }] },
	{ suffix: "할까요", stemType: K.HADA, grammar: [{ text: "-(으)ㄹ까요?", pos: "Verb Ending", id: 1021, gloss: "shall we? (ID 1021)" }] },
	{ suffix: "을까요", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄹ까요?", pos: "Verb Ending", id: 1021, gloss: "shall we? (ID 1021)" }] },
	{ suffix: "울까요", stemType: "stem_b_irregular", grammar: [{ text: "-(으)ㄹ까요?", pos: "Verb Ending", id: 1021, gloss: "shall we? / do you think? (ID 1021)" }] },   // 매울까요, 추울까요 (ㅂ-irregular)
	{ suffix: "까요", stemType: "stem_l_kkayo", grammar: [{ text: "-(으)ㄹ까요?", pos: "Verb Ending", id: 1021, gloss: "shall we? (ID 1021)" }] },
	{ suffix: "할까", stemType: K.HADA, grammar: [{ text: "-(으)ㄹ까요?", pos: "Verb Ending", id: 1021, gloss: "shall we? / shall I? (ID 1021)" }] },
	{ suffix: "을까", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄹ까요?", pos: "Verb Ending", id: 1021, gloss: "shall we? / shall I? (ID 1021)" }] },
	{ suffix: "까", stemType: "stem_l_kkayo", grammar: [{ text: "-(으)ㄹ까요?", pos: "Verb Ending", id: 1021, gloss: "shall we? / shall I? (ID 1021)" }] },
	// Present polite informal endings (-아요/어요 ID 49)
	{ suffix: "와요", stemType: K.FIXED_BASE, baseVerb: "오다", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "봐요", stemType: K.FIXED_BASE, baseVerb: "보다", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "돼요", stemType: K.FIXED_BASE, baseVerb: "되다", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "좋아져요", stemType: K.FIXED_BASE, baseVerb: "좋다", grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "추워져요", stemType: K.FIXED_BASE, baseVerb: "춥다", grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "추워질", stemType: K.FIXED_BASE, baseVerb: "춥다", isAdnominal: true, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future adnominal (ID 646)" }] },
	{ suffix: "쉬울", stemType: K.FIXED_BASE, baseVerb: "쉽다", isAdnominal: true, grammar: [{ text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future adnominal (ID 646)" }] },
	{ suffix: "외로울", stemType: K.FIXED_BASE, baseVerb: "외롭다", isAdnominal: true, grammar: [{ text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future adnominal (ID 646)" }] },
	{ suffix: "만든", stemType: K.FIXED_BASE, baseVerb: "만들다", isAdnominal: true, grammar: [{ text: "-(으)ㄴ", pos: "Adnominal Ending", id: 644, gloss: "past adnominal (ID 644)" }] },
	{ suffix: "나갔어", stemType: K.FIXED_BASE, baseVerb: "나가다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "봤어", stemType: K.FIXED_BASE, baseVerb: "보다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "왔어", stemType: K.FIXED_BASE, baseVerb: "오다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "있어요", stemType: K.FIXED_BASE, baseVerb: "있다", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "없어요", stemType: K.FIXED_BASE, baseVerb: "없다", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "어요", stemType: "stem_consonant_polite", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "아요", stemType: "stem_consonant_polite", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "요", stemType: "stem_open_polite", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	// Inchoative past conditional (-어지다 + -았/었- + -(으)면)
	{ suffix: "졌으면", stemType: "stem_inchoative_past_cond", grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	// Obligatory / Conditional endings (-아/어야 ID 574)
	{ suffix: "해야", stemType: K.HADA, grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 574, gloss: "must / only if (ID 574)" }] },
	{ suffix: "아야", stemType: K.STEM_DA, grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 574, gloss: "must / only if (ID 574)" }] },
	{ suffix: "어야", stemType: K.STEM_DA, grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 574, gloss: "must / only if (ID 574)" }] },
	{ suffix: "와야", stemType: K.FIXED_BASE, baseVerb: "오다", grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 574, gloss: "must / only if (ID 574)" }] },
	{ suffix: "봐야", stemType: K.FIXED_BASE, baseVerb: "보다", grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 574, gloss: "must / only if (ID 574)" }] },
	{ suffix: "가야", stemType: K.FIXED_BASE, baseVerb: "가다", grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 574, gloss: "must / only if (ID 574)" }] },
	{ suffix: "내야", stemType: K.FIXED_BASE, baseVerb: "내다", grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 574, gloss: "must / only if (ID 574)" }] },
	// Permission / Concession endings (-아/어도 ID 572)
	{ suffix: "해도", stemType: K.HADA, grammar: [{ text: "-아/어도", pos: "Verb Ending", id: 572, gloss: "even if / permission (ID 572)" }] },
	{ suffix: "아도", stemType: K.STEM_DA, grammar: [{ text: "-아/어도", pos: "Verb Ending", id: 572, gloss: "even if / permission (ID 572)" }] },
	{ suffix: "어도", stemType: K.STEM_DA, grammar: [{ text: "-아/어도", pos: "Verb Ending", id: 572, gloss: "even if / permission (ID 572)" }] },
	{ suffix: "봐도", stemType: K.FIXED_BASE, baseVerb: "보다", grammar: [{ text: "-아/어도", pos: "Verb Ending", id: 572, gloss: "even if / permission (ID 572)" }] },
	{ suffix: "가도", stemType: K.FIXED_BASE, baseVerb: "가다", grammar: [{ text: "-아/어도", pos: "Verb Ending", id: 572, gloss: "even if / permission (ID 572)" }] },
	{ suffix: "와도", stemType: K.FIXED_BASE, baseVerb: "오다", grammar: [{ text: "-아/어도", pos: "Verb Ending", id: 572, gloss: "even if / permission (ID 572)" }] },
	{ suffix: "라도", stemType: "stem_reu_present", grammar: [{ text: "-아/어도", pos: "Verb Ending", id: 572, gloss: "even if / permission (ID 572)" }] },
	{ suffix: "러도", stemType: "stem_reu_present", grammar: [{ text: "-아/어도", pos: "Verb Ending", id: 572, gloss: "even if / permission (ID 572)" }] },
	// Bare informal/connective endings on consonant stems (e.g. 먹어 -> 먹다, 받아 -> 받다)
	{ suffix: "어", stemType: "stem_consonant_informal", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal / sequential (ID 459)" }] },
	{ suffix: "아", stemType: "stem_consonant_informal", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal / sequential (ID 459)" }] },
	// 4-syllable compound endings
	{ suffix: "하겠어요", stemType: K.HADA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "했습니다", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "갔습니다", stemType: K.FIXED_BASE, baseVerb: "가다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "왔습니다", stemType: K.FIXED_BASE, baseVerb: "오다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "봤습니다", stemType: K.FIXED_BASE, baseVerb: "보다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "됐습니다", stemType: K.FIXED_BASE, baseVerb: "되다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "줬습니다", stemType: K.FIXED_BASE, baseVerb: "주다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "있었습니다", stemType: K.FIXED_BASE, baseVerb: "있다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "없었습니다", stemType: K.FIXED_BASE, baseVerb: "없다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "랐습니다", stemType: "stem_reu_past", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "렀습니다", stemType: "stem_reu_past", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "았습니다", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "었습니다", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "하시고", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "으시고", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "했으면", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	{ suffix: "았으면", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	{ suffix: "었으면", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	{ suffix: "으십시오", stemType: K.STEM_DA, grammar: [{ text: "-(으)십시오", pos: "Verb Ending", id: 1644, gloss: "formal imperative (ID 1644)" }] },
	{ suffix: "하십시오", stemType: K.HADA, grammar: [{ text: "-(으)십시오", pos: "Verb Ending", id: 1644, gloss: "formal imperative (ID 1644)" }] },
	{ suffix: "하십니까", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-ㅂ니까", pos: "Verb Ending", id: 50, gloss: "formal question (ID 50)" }] },
	{ suffix: "으십니까", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-ㅂ니까", pos: "Verb Ending", id: 50, gloss: "formal question (ID 50)" }] },
	{ suffix: "하셔서", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-아/어서", pos: "Verb Ending", id: 459, gloss: "cause / sequential (ID 459)" }] },
	{ suffix: "으십니다", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },   // 많으십니다
	{ suffix: "십니다", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },   // 잘하십니다
	{ suffix: "셨네요", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-네요", pos: "Verb Ending", id: 839, gloss: "realization/surprise (ID 839)" }] },   // 예약하셨네요
	{ suffix: "셨어요", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "해졌어요", stemType: K.HADA, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "했지만", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	{ suffix: "았지만", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	{ suffix: "었지만", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	{ suffix: "왔는데", stemType: K.FIXED_BASE, baseVerb: "오다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "봤는데", stemType: K.FIXED_BASE, baseVerb: "보다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "됐는데", stemType: K.FIXED_BASE, baseVerb: "되다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "했는데", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "았는데", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "었는데", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "괜찮은데", stemType: K.FIXED_BASE, baseVerb: "괜찮다", grammar: [{ text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "좋았어요", stemType: K.FIXED_BASE, baseVerb: "좋다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "있었어요", stemType: K.FIXED_BASE, baseVerb: "있다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "없었어요", stemType: K.FIXED_BASE, baseVerb: "없다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "왔어요", stemType: K.FIXED_BASE, baseVerb: "오다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "봤어요", stemType: K.FIXED_BASE, baseVerb: "보다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "됐어요", stemType: K.FIXED_BASE, baseVerb: "되다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "했어요", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "웠어요", stemType: "stem_b_irregular", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "웠지만", stemType: "stem_b_irregular", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	// Inchoative change of state endings (-아/어지다 + -ㅂ니다)
	{ suffix: "아집니다", stemType: K.STEM_DA, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-ㅂ니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "어집니다", stemType: K.STEM_DA, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-ㅂ니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "해집니다", stemType: K.HADA, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-ㅂ니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "워지니까", stemType: "stem_b_irregular_inchoative", grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "어지니까", stemType: K.STEM_DA, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "아지니까", stemType: K.STEM_DA, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "해지니까", stemType: K.HADA, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "아지고", stemType: K.STEM_DA, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "어지고", stemType: K.STEM_DA, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "해지고", stemType: K.HADA, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "워지고", stemType: "stem_b_irregular_inchoative", grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "했으니까", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "왔으니까", stemType: K.FIXED_BASE, baseVerb: "오다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "봤으니까", stemType: K.FIXED_BASE, baseVerb: "보다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "았으니까", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "었으니까", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	// 3-syllable endings
	{ suffix: "으려고", stemType: K.STEM_DA, grammar: [{ text: "-(으)려고", pos: "Verb Ending", id: 816, gloss: "intentive 'in order to' (ID 816)" }] },
	{ suffix: "하려고", stemType: K.HADA, grammar: [{ text: "-(으)려고", pos: "Verb Ending", id: 816, gloss: "intentive 'in order to' (ID 816)" }] },
	{ suffix: "하니까", stemType: K.HADA, grammar: [{ text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "하면서", stemType: K.HADA, grammar: [{ text: "-(으)면서", pos: "Verb Ending", id: 711, gloss: "while doing (ID 711)" }] },
	{ suffix: "하는데", stemType: K.HADA, grammar: [{ text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "으면서", stemType: K.STEM_DA, grammar: [{ text: "-(으)면서", pos: "Verb Ending", id: 711, gloss: "while doing (ID 711)" }] },
	{ suffix: "으니까요", stemType: K.STEM_DA, grammar: [{ text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },   // a reason given as the answer (먹으니까요)
	{ suffix: "으니까", stemType: K.STEM_DA, grammar: [{ text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "으러", stemType: K.STEM_DA, grammar: [{ text: "-(으)러", pos: "Verb Ending", id: 485, gloss: "in order to (ID 485)" }] },
	{ suffix: "하러", stemType: K.HADA, grammar: [{ text: "-(으)러", pos: "Verb Ending", id: 485, gloss: "in order to (ID 485)" }] },
	{ suffix: "하거나", stemType: K.HADA, grammar: [{ text: "-거나", pos: "Verb Ending", id: 1291, gloss: "or (ID 1291)" }] },
	{ suffix: "하겠습니다", stemType: K.STEM_DA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "겠습니다", stemType: K.STEM_DA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "으시면", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	{ suffix: "하시면", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	{ suffix: "시면", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	{ suffix: "라요", stemType: "stem_reu_present", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "러요", stemType: "stem_reu_present", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "라서", stemType: "stem_reu_present", grammar: [{ text: "-아/어서", pos: "Verb Ending", id: 459, gloss: "cause / sequential (ID 459)" }] },
	{ suffix: "려서", stemType: "stem_reu_present", grammar: [{ text: "-아/어서", pos: "Verb Ending", id: 459, gloss: "cause / sequential (ID 459)" }] },
	{ suffix: "하십시오", stemType: K.HADA, grammar: [{ text: "-(으)십시오", pos: "Verb Ending", id: 1644, gloss: "formal imperative (ID 1644)" }] },
	{ suffix: "십시오", stemType: K.STEM_DA, grammar: [{ text: "-(으)십시오", pos: "Verb Ending", id: 1644, gloss: "formal imperative (ID 1644)" }] },
	{ suffix: "습니다", stemType: K.STEM_DA, grammar: [{ text: "-습니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "합니다", stemType: K.HADA, grammar: [{ text: "-ㅂ니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "는군요", stemType: K.STEM_DA, grammar: [{ text: "-는군요", pos: "Verb Ending", id: 1645, gloss: "realization exclamatory (ID 1645)" }] },
	{ suffix: "했네요", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-네요", pos: "Verb Ending", id: 839, gloss: "realization/surprise (ID 839)" }] },
	{ suffix: "겠지요", stemType: K.STEM_DA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 837, gloss: "conjecture (ID 837)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },   // 팔겠지요, 되겠지요
	{ suffix: "겠네요", stemType: K.STEM_DA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "conjecture/volition (ID 838)" }, { text: "-네요", pos: "Verb Ending", id: 839, gloss: "realization/surprise (ID 839)" }] },
	{ suffix: "겠어요", stemType: K.STEM_DA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "랐어요", stemType: "stem_reu_past", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "렀어요", stemType: "stem_reu_past", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "았어요", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "었어요", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "하지만", stemType: K.HADA, grammar: [{ text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	{ suffix: "못해요", stemType: K.FIXED_BASE, baseVerb: "못하다", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "해서", stemType: K.HADA, grammar: [{ text: "-아/어서", pos: "Verb Ending", id: 459, gloss: "cause / sequential (ID 459)" }] },
	{ suffix: "겨서", stemType: "stem_gi_da", grammar: [{ text: "-아/어서", pos: "Verb Ending", id: 459, gloss: "cause / sequential (ID 459)" }] },
	{ suffix: "아서", stemType: K.STEM_DA, grammar: [{ text: "-아/어서", pos: "Verb Ending", id: 459, gloss: "cause / sequential (ID 459)" }] },
	{ suffix: "어서", stemType: K.STEM_DA, grammar: [{ text: "-아/어서", pos: "Verb Ending", id: 459, gloss: "cause / sequential (ID 459)" }] },
	{ suffix: "하면", stemType: K.HADA, grammar: [{ text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	{ suffix: "으면", stemType: K.STEM_DA, grammar: [{ text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	{ suffix: "했고", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "았고", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "었고", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "하고", stemType: "hada_or_particle", grammar: [{ text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "해요", stemType: K.HADA, grammar: [{ text: "-아/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "돼요", stemType: K.FIXED_BASE, baseVerb: "되다", grammar: [{ text: "-아/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "돼서", stemType: K.FIXED_BASE, baseVerb: "되다", grammar: [{ text: "-아/어서", pos: "Verb Ending", id: 459, gloss: "cause / sequential (ID 459)" }] },
	{ suffix: "네요", stemType: K.STEM_DA, grammar: [{ text: "-네요", pos: "Verb Ending", id: 839, gloss: "realization/surprise (ID 839)" }] },
	{ suffix: "군요", stemType: K.STEM_DA, grammar: [{ text: "-군요", pos: "Verb Ending", id: 1645, gloss: "realization exclamatory (ID 1645)" }] },
	{ suffix: "는데", stemType: K.STEM_DA, grammar: [{ text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "니까요", stemType: K.STEM_DA, grammar: [{ text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },   // 시원하니까요
	{ suffix: "니까", stemType: K.STEM_DA, grammar: [{ text: "-(으)니까", pos: "Verb Ending", id: 53, gloss: "since / because (ID 53)" }] },
	{ suffix: "면서", stemType: K.STEM_DA, grammar: [{ text: "-(으)면서", pos: "Verb Ending", id: 711, gloss: "while doing (ID 711)" }] },
	{ suffix: "려고", stemType: K.STEM_DA, grammar: [{ text: "-(으)려고", pos: "Verb Ending", id: 816, gloss: "intentive 'in order to' (ID 816)" }] },
	{ suffix: "지만", stemType: K.STEM_DA, grammar: [{ text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	{ suffix: "은데", stemType: K.STEM_DA, grammar: [{ text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "거나", stemType: K.STEM_DA, grammar: [{ text: "-거나", pos: "Verb Ending", id: 1291, gloss: "or (ID 1291)" }] },
	{ suffix: "하게", stemType: K.HADA, grammar: [{ text: "-게", pos: "Adverbial Suffix", id: 800, gloss: "in a manner of (ID 800)" }] },
	{ suffix: "하기", stemType: K.HADA, grammar: [{ text: "-기", pos: "Nominalizing Suffix", id: 1815, gloss: "nominalizer '-ing' (ID 1815)" }] },
	{ suffix: "러", stemType: K.STEM_DA, grammar: [{ text: "-(으)러", pos: "Verb Ending", id: 485, gloss: "in order to (ID 485)" }] },
	{ suffix: "니다", stemType: "stem_b_nida", grammar: [{ text: "-ㅂ니다", pos: "Verb Ending", id: 50, gloss: "formal declarative (ID 50)" }] },
	{ suffix: "워요", stemType: "stem_b_irregular", grammar: [{ text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "워서", stemType: "stem_b_irregular", grammar: [{ text: "-아/어서", pos: "Verb Ending", id: 459, gloss: "cause / sequential (ID 459)" }] },
	// Past contracted endings
	{ suffix: "지만", stemType: "stem_past_contracted", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "~지만", pos: "Verb Ending", id: 461, gloss: "but/although (ID 461)" }] },
	{ suffix: "어요", stemType: "stem_past_contracted", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아요/어요", pos: "Verb Ending", id: 49, gloss: "polite informal (ID 49)" }] },
	{ suffix: "는데", stemType: "stem_past_contracted", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는데", pos: "Verb Ending", id: 620, gloss: "background/contrastive (ID 620)" }] },
	{ suffix: "으면", stemType: "stem_past_contracted", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	{ suffix: "다", stemType: "stem_past_contracted", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "다고", stemType: "stem_past_contracted", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다고", pos: "Verb Ending", id: 1347, gloss: "indirect declarative quotation (ID 1347)" }] },
	{ suffix: "는지", stemType: "stem_past_contracted", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는지", pos: "Verb Ending", id: 1211, gloss: "interrogative clause connective (ID 1211)" }] },
	{ suffix: "라야", stemType: "stem_reu_present", grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 1276, gloss: "prerequisite condition (ID 1276)" }] },
	{ suffix: "러야", stemType: "stem_reu_present", grammar: [{ text: "-아/어야", pos: "Verb Ending", id: 1276, gloss: "prerequisite condition (ID 1276)" }] },
	{ suffix: "라", stemType: "stem_reu_present", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal / sequential (ID 459)" }] },
	{ suffix: "을", stemType: "stem_past_contracted", isAdnominal: true, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future adnominal (ID 646)" }] },
	// Honorific past plain endings (-하셨다 / -으셨다 / -셨다)
	{ suffix: "하셨다", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "으셨다", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	{ suffix: "셨다", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] },
	// Honorific confirmation endings (-하셨죠 / -으셨죠 / -셨죠 / -하시죠 / -으시죠 / -시죠)
	{ suffix: "하셨죠", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "으셨죠", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "셨죠", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "하시죠", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "으시죠", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "시죠", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	// Honorific formal question (-십니까)
	{ suffix: "십니까", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-ㅂ니까", pos: "Verb Ending", id: 650, gloss: "formal question (ID 650)" }] },
	// Honorific connectives (-시고 / -하시거나 / -으시거나 / -시거나)
	{ suffix: "시고", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "하시거나", stemType: K.HADA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-거나", pos: "Verb Ending", id: 1334, gloss: "or (connective) (ID 1334)" }] },
	{ suffix: "으시거나", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-거나", pos: "Verb Ending", id: 1334, gloss: "or (connective) (ID 1334)" }] },
	{ suffix: "시거나", stemType: K.STEM_DA, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-거나", pos: "Verb Ending", id: 1334, gloss: "or (connective) (ID 1334)" }] },
	// Inchoative adnominal endings (-아/어질)
	{ suffix: "해질", stemType: K.HADA, isAdnominal: true, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future adnominal (ID 646)" }] },
	{ suffix: "아질", stemType: K.STEM_DA, isAdnominal: true, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future adnominal (ID 646)" }] },
	{ suffix: "어질", stemType: K.STEM_DA, isAdnominal: true, grammar: [{ text: "-어지다", pos: "Verb Ending", id: 801, gloss: "become / get (ID 801)" }, { text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future adnominal (ID 646)" }] },
	// Obligation conjecture confirmation (-아/어야겠죠)
	{ suffix: "해야겠죠", stemType: K.HADA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "아야겠죠", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	{ suffix: "어야겠죠", stemType: K.STEM_DA, grammar: [{ text: "-어야겠다", pos: "Grammar Pattern", id: 911, gloss: "should / must (intention) (ID 911)" }, { text: "-지요", pos: "Verb Ending", id: 1773, gloss: "confirmation ending (ID 1773)" }] },
	// Interrogative past clause connectives (-했는지 / -았는지 / -었는지)
	{ suffix: "했는지", stemType: K.HADA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는지", pos: "Verb Ending", id: 1211, gloss: "interrogative clause connective (ID 1211)" }] },
	{ suffix: "았는지", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는지", pos: "Verb Ending", id: 1211, gloss: "interrogative clause connective (ID 1211)" }] },
	{ suffix: "었는지", stemType: K.STEM_DA, grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-는지", pos: "Verb Ending", id: 1211, gloss: "interrogative clause connective (ID 1211)" }] },
	// Nominalizer additive (-기도)
	{ suffix: "하기도", stemType: K.HADA, grammar: [{ text: "-기", pos: "Verb Ending", id: 1815, gloss: "nominalizing suffix (ID 1815)" }, { text: "도", pos: "Particle", id: 136, gloss: "also/even (ID 136)" }] },
	{ suffix: "기도", stemType: K.STEM_DA, grammar: [{ text: "-기", pos: "Verb Ending", id: 1815, gloss: "nominalizing suffix (ID 1815)" }, { text: "도", pos: "Particle", id: 136, gloss: "also/even (ID 136)" }] },
	{ suffix: "하기가", stemType: K.HADA, grammar: [{ text: "-기", pos: "Verb Ending", id: 1815, gloss: "nominalizing suffix (ID 1815)" }, { text: "가", pos: "Particle", id: 96, gloss: "subject marker (ID 96)" }] },
	{ suffix: "기가", stemType: K.STEM_DA, grammar: [{ text: "-기", pos: "Verb Ending", id: 1815, gloss: "nominalizing suffix (ID 1815)" }, { text: "가", pos: "Particle", id: 96, gloss: "subject marker (ID 96)" }] },
	{ suffix: "하기는", stemType: K.HADA, grammar: [{ text: "-기", pos: "Verb Ending", id: 1815, gloss: "nominalizing suffix (ID 1815)" }, { text: "는", pos: "Particle", id: 36, gloss: "topic marker (ID 36)" }] },
	{ suffix: "기는", stemType: K.STEM_DA, grammar: [{ text: "-기", pos: "Verb Ending", id: 1815, gloss: "nominalizing suffix (ID 1815)" }, { text: "는", pos: "Particle", id: 36, gloss: "topic marker (ID 36)" }] },
	{ suffix: "하기를", stemType: K.HADA, grammar: [{ text: "-기", pos: "Verb Ending", id: 1815, gloss: "nominalizing suffix (ID 1815)" }, { text: "를", pos: "Particle", id: 173, gloss: "object marker (ID 173)" }] },
	{ suffix: "기를", stemType: K.STEM_DA, grammar: [{ text: "-기", pos: "Verb Ending", id: 1815, gloss: "nominalizing suffix (ID 1815)" }, { text: "를", pos: "Particle", id: 173, gloss: "object marker (ID 173)" }] },
	// Uncertainty clause connective (-(으)ㄹ지 ID 1987)
	{ suffix: "할지", stemType: K.HADA, grammar: [{ text: "-(으)ㄹ지", pos: "Verb Ending", id: 1987, gloss: "uncertainty connective (ID 1987)" }] },
	{ suffix: "을지", stemType: K.STEM_DA, grammar: [{ text: "-(으)ㄹ지", pos: "Verb Ending", id: 1987, gloss: "uncertainty connective (ID 1987)" }] },
	{ suffix: "ㄹ지", stemType: "stem_l_kkayo", grammar: [{ text: "-(으)ㄹ지", pos: "Verb Ending", id: 1987, gloss: "uncertainty connective (ID 1987)" }] },
	// ㅎ-irregular future adnominal (그럴 / 이럴 / 어떨)
	{ suffix: "그럴", stemType: K.FIXED_BASE, baseVerb: "그렇다", isAdnominal: true, grammar: [{ text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future / presumptive adnominal (ID 646)" }] },
	{ suffix: "이럴", stemType: K.FIXED_BASE, baseVerb: "이렇다", isAdnominal: true, grammar: [{ text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future / presumptive adnominal (ID 646)" }] },
	{ suffix: "어떨", stemType: K.FIXED_BASE, baseVerb: "어떻다", isAdnominal: true, grammar: [{ text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future / presumptive adnominal (ID 646)" }] },
	// 1-syllable endings
	{ suffix: "해", stemType: "hada_informal", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal / sequential (ID 459)" }] },
	{ suffix: "돼", stemType: K.FIXED_BASE, baseVerb: "되다", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal / sequential (ID 459)" }] },
	{ suffix: "실", stemType: "honorific_adnominal", isAdnominal: true, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future/prospective adnominal (ID 646)" }] },
	{ suffix: "으신", stemType: "honorific_past_adnominal", isAdnominal: true, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-(으)ㄴ", pos: "Adnominal Ending", id: 644, gloss: "past adnominal (ID 644)" }] },
	{ suffix: "신", stemType: "honorific_past_adnominal", isAdnominal: true, grammar: [{ text: "-(으)시-", pos: "Honorific Infix", id: 678, gloss: "honorific subject (ID 678)" }, { text: "-(으)ㄴ", pos: "Adnominal Ending", id: 644, gloss: "past adnominal (ID 644)" }] },
	{ suffix: "본", stemType: "trial_past_adnominal", isAdnominal: true, grammar: [{ text: "-어 보다 (experience)", pos: "Auxiliary Verb", id: 879, gloss: "experience (ID 879)" }, { text: "-(으)ㄴ", pos: "Adnominal Ending", id: 644, gloss: "past adnominal (ID 644)" }] },
	{ suffix: "운", stemType: "stem_b_irregular", isAdnominal: true, grammar: [{ text: "-(으)ㄴ", pos: "Adnominal Ending", id: 644, gloss: "relative clause (adjective present) (ID 644)" }] },
	{ suffix: "울", stemType: "stem_b_irregular", isAdnominal: true, grammar: [{ text: "-(으)ㄹ", pos: "Adnominal Ending", id: 646, gloss: "future adnominal (ID 646)" }] },   // 그리울, 추울 (ㅂ-irregular)
	{ suffix: "워", stemType: "stem_b_irregular", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal / sequential (ID 459)" }] },
	{ suffix: "써", stemType: "stem_eu_irregular", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal / sequential (ID 459)" }] },
	{ suffix: "꺼", stemType: "stem_eu_irregular", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal / sequential (ID 459)" }] },
	{ suffix: "커", stemType: "stem_eu_irregular", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal / sequential (ID 459)" }] },
	{ suffix: "지냈어", stemType: K.FIXED_BASE, baseVerb: "지내다", grammar: [{ text: "-았/었-", pos: "Tense Infix", id: 335, gloss: "past tense (ID 335)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "좋겠어", stemType: K.FIXED_BASE, baseVerb: "좋다", grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "겠어", stemType: K.STEM_DA, grammar: [{ text: "-겠-", pos: "Pre-final Ending", id: 838, gloss: "volition/intention (ID 838)" }, { text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "만나", stemType: K.FIXED_BASE, baseVerb: "만나다", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "와", stemType: K.FIXED_BASE, baseVerb: "오다", grammar: [{ text: "-아/어", pos: "Verb Ending", id: 459, gloss: "informal (ID 459)" }] },
	{ suffix: "게", stemType: K.STEM_DA, grammar: [{ text: "-게", pos: "Adverbial Suffix", id: 800, gloss: "in a manner of (ID 800)" }] },
	{ suffix: "기", stemType: K.STEM_DA, grammar: [{ text: "-기", pos: "Nominalizing Suffix", id: 1815, gloss: "nominalizer '-ing' (ID 1815)" }] },
	{ suffix: "면", stemType: K.STEM_DA, grammar: [{ text: "-(으)면", pos: "Verb Ending", id: 619, gloss: "conditional 'if/when' (ID 619)" }] },
	{ suffix: "고", stemType: K.STEM_DA, grammar: [{ text: "-고", pos: "Verb Ending", id: 336, gloss: "connective 'and' (ID 336)" }] },
	{ suffix: "다", stemType: "stem_n_da", grammar: [{ text: "-ㄴ다", pos: "Verb Ending", id: 1156, gloss: "plain present declarative (ID 1156)" }] },
	{ suffix: "다", stemType: K.STEM_DA, grammar: [{ text: "-다", pos: "Verb Ending", id: 1156, gloss: "plain declarative (ID 1156)" }] }
].slice().sort((a, b) => b.suffix.length - a.suffix.length));

if (typeof window !== 'undefined') {
	window.VERB_SUFFIX_RULES = VERB_SUFFIX_RULES;
}

if (typeof module !== 'undefined' && module.exports) {
	module.exports = {
		VERB_SUFFIX_RULES
	};
}
})();
