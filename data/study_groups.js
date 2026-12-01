/**
 * data/study_groups.js - study groups: named lists of language units to study together (a book chapter now; later a pasted text).
 * Browser global (window.KB_STUDY_GROUPS) or CommonJS. Read by fc2 (the 📖 Study tab, fc2/controller.js studyGroups).
 *
 * A group makes NO assumption about a unit's Source column. Source says where a unit entered data.js (a class pack, an older
 * study text, a vocabulary list), which is often not the chapter that teaches it: chapter ylr2u1 uses units from 30+ Sources.
 * Do not derive chapter membership from Source; list it here.
 *
 * Fields:
 *   id         unique id (a book group uses its verified-template source id, e.g. "ylr2u1")
 *   title      shown in the Study tab
 *   templates  verified-template source(s) whose sentences belong to the group (a string, a list, or null): every unit those
 *              sentences use is in the group, so newly ingested templates widen it without editing this file. A chapter taught
 *              by two books lists both sources (e.g. ['ylr2u1', 'ygr2u1']: listening and grammar book)
 *   core       units NEW in this group: first in Play until ★★ or score 5. Hand-maintained (ids, with the Korean in a comment).
 *   review     extra units to include as review (optional): every group unit not in core is review, done once established
 * People's names are never practised (fc2 skips them), so they need not be removed from a group.
 *
 * ylr2u1 core: seeded 2026-12-01 from the chapter's units whose Source is a this-semester class pack (class2xxx), one time
 * only. Edit freely: move a unit out of core when you already know it, add one when the chapter really teaches it.
 */
(function() {
'use strict';

const STUDY_GROUPS = [
	{
		id: 'ylr2u1',
		title: 'Chapter 1 (listening and grammar 2-1, units 1-1, 1-2)',
		templates: ['ylr2u1', 'ygr2u1'],
		core: [
			120 /* 어떻다 */, 460 /* ~(으)ㄹ 거예요 */, 620 /* ~는데 */, 782 /* 건강하다 */, 785 /* 다니다 */, 786 /* 무역 회사 */,
			787 /* 방송국 */, 791 /* 익숙하다 */, 792 /* 잡지사 */, 794 /* 즐겁다 */, 795 /* 지내다 */, 800 /* -게 */,
			801 /* -어지다 */, 802 /* 경영학 */, 805 /* 국어국문학 */, 809 /* 신문방송학 */, 810 /* 열심히 */, 813 /* 전공하다 */,
			814 /* 졸업하다 */, 815 /* 컴퓨터공학 */, 816 /* -(으)려고 */, 817 /* -(으)ㄴ 지 */, 820 /* 도와주다 */, 838 /* -겠다 (intention) */,
			861 /* 다녀오다 */, 1107 /* 시작하다 */, 1110 /* 필요하다 */, 1207 /* 저 */, 1242 /* -(으)로 (status) */, 1292 /* -는데요 (background) */,
			1312 /* 부터 */, 1377 /* 연휴 */, 1402 /* 만 */, 1510 /* 고등학교 */, 1598 /* 하지만 */, 2048 /* 운동 */,
			2049 /* 중국어 */, 2050 /* 부산 */, 2052 /* 소개 */, 2058 /* 경영하다 */, 2060 /* 건강 */, 2061 /* 아르바이트 */, 2062 /* 동생 */,
		],
		review: []
	}
];

if (typeof window !== 'undefined') window.KB_STUDY_GROUPS = STUDY_GROUPS;
if (typeof module !== 'undefined' && module.exports) module.exports = { STUDY_GROUPS };
})();
