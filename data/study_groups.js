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
 *   templates  verified-template source(s) whose sentences belong to the group (ytp2uN: the grammar teacher's slides) (a string, a list, or null): every unit those
 *              sentences use is in the group, so newly ingested templates widen it without editing this file. A chapter taught
 *              by two books lists both sources (e.g. ['ylr2u1', 'ygr2u1']: listening and grammar book)
 *   core       units NEW in this group: first in Play until ★★ or score 5. Hand-maintained (ids, with the Korean in a comment).
 *   review     extra units to include as review (optional): every group unit not in core is review, done once established
 * People's names are never practised (fc2 skips them), so they need not be removed from a group.
 *
 * Chapter groups take both books' template sources (listening ylr2uN, grammar ygr2uN).
 * ylr2u1 core: seeded 2026-12-01 from the chapter's units whose Source is a this-semester class pack (class2xxx), one time
 * only. Edit freely: move a unit out of core when you already know it, add one when the chapter really teaches it.
 */
(function() {
'use strict';

const STUDY_GROUPS = [
	{
		id: 'ylr2u1',
		title: 'Chapter 1 (units 1-1, 1-2)',
		templates: ['ylr2u1', 'ygr2u1', 'ytp2u1'],
		core: [
			120 /* 어떻다 */, 460 /* ~(으)ㄹ 거예요 */, 620 /* ~는데 */, 782 /* 건강하다 */, 785 /* 다니다 */, 786 /* 무역 회사 */,
			787 /* 방송국 */, 791 /* 익숙하다 */, 792 /* 잡지사 */, 794 /* 즐겁다 */, 795 /* 지내다 */, 800 /* -게 */,
			801 /* -어지다 */, 802 /* 경영학 */, 805 /* 국어국문학 */, 809 /* 신문방송학 */, 810 /* 열심히 */, 813 /* 전공하다 */,
			814 /* 졸업하다 */, 815 /* 컴퓨터공학 */, 816 /* -(으)려고 */, 817 /* -(으)ㄴ 지 */, 820 /* 도와주다 */, 838 /* -겠다 (intention) */,
			861 /* 다녀오다 */, 1107 /* 시작하다 */, 1110 /* 필요하다 */, 1207 /* 저 */, 1242 /* -(으)로 (status) */, 1292 /* -는데요 (background) */,
			1312 /* 부터 */, 1377 /* 연휴 */, 1402 /* 만 */, 1510 /* 고등학교 */, 1598 /* 하지만 */, 2048 /* 운동 */,
			2049 /* 중국어 */, 2050 /* 부산 */, 2052 /* 소개 */, 2058 /* 경영하다 */, 2060 /* 건강 */, 2061 /* 아르바이트 */, 2062 /* 동생 */,
			// teacher slides (ytp2u1)
			788 /* 사귀다 */, 793 /* 점점 */, 1103 /* 모으다 */, 1151 /* 여러분 */, 1489 /* 피아노 */, 1515 /* 유학 */, 2124 /* 발음 */, 2125 /* 계획 */,
			2126 /* 대학 */,
		],
		review: []
	},
	{
		id: 'y2u2',
		title: 'Chapter 2 (units 2-1, 2-2)',
		templates: ['ylr2u2', 'ygr2u2', 'ytp2u2'],
		// seeded 2026-12-02 like ylr2u1 (this-semester class-pack units the chapter's sentences use, minus chapter 1's core); left
		// out: 연세 640 (the honorific "age"; 연세 대학교 is now 연세대학교 2074) and 의 (possessive, first semester); 2-2 (2026-12-02): left out 다은 (a name), 밖에 1522 ("only"; the
		// sentence has 밖 + 에), 서다, 그거
		core: [
			804 /* 교육학 */, 806 /* 대학원 */, 821 /* 똑똑하다 */, 826 /* 성격 */, 831 /* 이마 */,
			833 /* 잘생기다 */, 834 /* 착하다 */, 839 /* -네요 */, 931 /* -는 중이다 */, 954 /* 찍다 */,
			1042 /* 항상 */, 1078 /* 밝다 */, 1094 /* 강아지 */, 1102 /* 들다 */, 1239 /* -다가 */, 1241 /* -(으)로 (means) */,
			1376 /* 연예인 */, 1519 /* 초등학교 */, 1735 /* 어떤 */, 1739 /* 못 */, 2063 /* 키 */, 2064 /* 눈 */,
			2065 /* 춤 */, 2066 /* 추다 */, 2067 /* 그림 */, 2068 /* 그리다 */, 2069 /* 귀엽다 */, 2070 /* 넓다 */,
			2071 /* 경주 */, 2072 /* 어학당 */, 2073 /* 연세 (school) */, 2074 /* 연세대학교 */,
			498 /* 외할머니 */, 499 /* 외할아버지 */, 842 /* 공무원 */, 843 /* 시청 */, 844 /* 어리다 */, 845 /* 외삼촌 */,
			849 /* 이모 */, 850 /* 이모부 */, 851 /* 조카 */, 852 /* 친척 */, 855 /* -(으)ㄹ 때 */, 935 /* 넣다 */,
			1069 /* 그렇다 */, 1088 /* 첫 */, 1104 /* 모이다 */, 1333 /* 이나 (choice) */, 2075 /* 삼촌 */, 2076 /* 딸 */,
			2078 /* 안경 */, 2080 /* 돌잔치 */, 2081 /* 번째 */, 2082 /* 운동선수 */, 2083 /* 장난감 */, 2084 /* 야구공 */,
			2085 /* 제주도 */,
			// teacher slides (ytp2u2)
			915 /* 걸다 */, 918 /* 벽 */, 1036 /* 쓰다 */, 1159 /* 갑자기 */, 1497 /* 밤 */, 1505 /* 학원 */, 2127 /* 남학생 */, 2143 /* 닮다 */,
		],
		review: []
	},
	{
		id: 'y2u3',
		title: 'Chapter 3 (units 3-1, 3-2)',
		templates: ['ylr2u3', 'ygr2u3', 'ytp2u3'],
		core: [
			859 /* 구경거리 */, 860 /* 남해 */, 862 /* 도시 */, 864 /* 롤러코스터 */, 867 /* 섬 */, 869 /* 시골 */, 873 /* 푸르다 */,
			874 /* 한라산 */, 879 /* -어 보다 (experience) */, 880 /* 관광지 */, 889 /* 유명하다 */, 2087 /* 북쪽 */, 2088 /* 남쪽 */, 2090 /* 우리나라 */,
			2091 /* 닭갈비 */, 2092 /* 베이징 */, 2093 /* 오슬로 */, 2094 /* 호찌민 */, 2095 /* 그럼요 */, 2096 /* 다시 */, 2097 /* 남산 */, 2098 /* 동대문 */,
			2099 /* 생선회 */,
			54 /* -기 때문에 */, 870 /* 신선하다 */, 876 /* 해산물 */, 881 /* 그립다 */, 883 /* 별로 */, 885 /* 부럽다 */, 887 /* 오래되다 */,
			1085 /* 이렇다 */, 1240 /* -(으)로 (direction) */, 1541 /* 풍경 */, 1724 /* 라면 */, 2100 /* 바닷가 */, 2101 /* 공기 */, 2102 /* 해운대 */,
			2103 /* 바닷물 */, 2104 /* 물냉면 */, 2105 /* 비빔냉면 */, 2106 /* 결혼하다 */,
			// teacher slides (ytp2u3)
			952 /* 인사동 */, 972 /* 두다 */, 1055 /* 색깔 */, 1064 /* 하늘색 */, 1140 /* -아/어 가지고 (sequence) */, 1145 /* 말 */, 1382 /* 평일 */,
			1394 /* 아까 */, 1573 /* 영상 */, 1736 /* -(으)ㅂ시다 */, 2129 /* 전시회 */, 2130 /* 녹색 */, 2131 /* 색 */, 2133 /* 명동 */,
			2134 /* 관광객 */,
			2148 /* 먹거리 */, 2149 /* 할거리 */, 2150 /* 스킨스쿠버 */,
		],
		review: []
	},
	{
		id: 'y2u4',
		title: 'Chapter 4 (units 4-1, 4-2)',
		templates: ['ylr2u4', 'ygr2u4', 'ytp2u4'],
		core: [
			808 /* 새 */, 896 /* 동네 */, 897 /* 룸메이트 */, 899 /* 분식집 */, 900 /* 불편하다 */, 901 /* 싸다 (pack) */, 902 /* 알아보다 */,
			904 /* 이사하다 */, 905 /* 이삿짐 */, 906 /* 이삿짐센터 */, 909 /* 짐 */, 911 /* -어야겠다 */, 912 /* -었으면 좋겠다 */,
			1021 /* -(으)ㄹ까요? */, 1398 /* 잊다 */, 2109 /* 트럭 */, 2110 /* 문제 */, 2111 /* 계약 */, 2112 /* 아파트 */, 2113 /* 노트북 */,
			2114 /* 준비 */, 2115 /* 고프다 */,
			164 /* 찜질방 */, 872 /* 편리하다 */, 888 /* 외롭다 */, 898 /* 미용실 */, 907 /* 정리하다 */, 913 /* 거실 */, 914 /* 거의 */,
			916 /* 놓다 */, 917 /* 베란다 */, 920 /* 새로 */, 922 /* 세탁기 */, 927 /* 욕실 */, 928 /* 주변 */, 930 /* -나요? */, 932 /* -은가요? */,
			1001 /* 마트 */, 1268 /* 사용하다 */, 1276 /* -어야 */, 1361 /* 확인하다 */, 2079 /* 나중 */, 2116 /* 잠깐만 */, 2117 /* 조용히 */,
			2118 /* 회의 */, 2119 /* 김치찌개 */, 2120 /* 냉장고 */, 2121 /* 건물 */,
			// teacher slides (ytp2u4)
			573 /* ~(으)면 안 되다 */, 827 /* 손 */, 923 /* 소파 */, 1127 /* 쓰다 */, 1180 /* 후 */, 1306 /* 찾다 */, 1315 /* 낮다 */,
			1366 /* 날짜 */, 1399 /* 지난번 */, 1556 /* 해외여행 */, 2135 /* 소풍 */, 2136 /* 소식 */, 2137 /* 기구 */, 2138 /* 비자 */,
			2140 /* 담배 */, 2141 /* 탁자 */, 2144 /* 정하다 */, 2145 /* 피우다 */, 2146 /* 조심하다 */,
			2147 /* 첫째 */, 2152 /* 씩 */,
		],
		review: []
	},
	{
		id: 'y2u5',
		title: 'Chapter 5 (units 5-1, 5-2)',
		templates: ['ylr2u5', 'ygr2u5', 'ytp2u5'],
		// seeded 2026-12-05 like ylr2u1; left out: 그거 1733 (그건, as in chapter 2)
		core: [
			796 /* 직장 */, 936 /* 덜다 */, 938 /* 말다 */, 939 /* 명절 */, 940 /* 방법 */, 943 /* 잠실역 */, 944 /* 섞다 */, 945 /* 설탕 */, 946 /* 소고기 */,
			947 /* 소금 */, 948 /* 스트레스 */, 950 /* 양념 */, 951 /* 양념하다 */, 953 /* 접시 */, 960 /* 간 */, 962 /* 고기 */, 964 /* 기름 */,
			966 /* 끓이다 */, 967 /* 냄비 */, 969 /* 닭고기 */, 971 /* 돼지고기 */, 973 /* 면 */, 977 /* 볶다 */, 978 /* 삶다 */, 979 /* 설렁탕 */,
			980 /* 소스 */, 981 /* 썰다 */, 984 /* 양파 */, 986 /* 잃어버리다 */, 987 /* 재료 */, 989 /* 참기름 */, 990 /* 채소 */, 993 /* 파 */,
			994 /* 프라이팬 */, 995 /* 에다가 (location) */, 1009 /* 음료 */, 1018 /* 햄 */, 1073 /* 따로 */, 1131 /* 잡채 */, 1287 /* 직접 */,
			1464 /* 무료 */, 1737 /* -지 마세요 */, 2158 /* 이탈리아 */, 2159 /* 짜다 */, 2160 /* 떡볶이 */, 2161 /* 국 */, 2162 /* 반찬 */,
			2163 /* 깍두기 */, 2164 /* 무 */, 2165 /* 갈비찜 */, 2166 /* 구경 */, 2167 /* 남대문 */, 2168 /* 하노이 */, 2169 /* 가장 */, 2170 /* 싱겁다 */,
			2171 /* 쓰다 */, 2172 /* 잘못 */, 2173 /* 한강 */, 2174 /* 스파게티 */, 2175 /* 탕수육 */, 2176 /* 실수 */, 2177 /* 인삼 */, 2178 /* 대추 */,
			2179 /* 두부 */,
			// teacher slides (ytp2u5)
			919 /* 부엌 */, 937 /* 된장 */, 970 /* 당근 */, 975 /* 버섯 */, 991 /* 책장 */, 1003 /* 배추 */, 1075 /* 맞다 */, 1079 /* 비슷하다 */,
			1116 /* 떡 */, 1156 /* -(느)ㄴ다 */, 1291 /* -거나 */, 1440 /* 바르다 */, 1553 /* 옛날 */, 2180 /* 약하다 */, 2181 /* 불 */, 2182 /* 부드럽다 */,
			2183 /* 왕 */, 2184 /* 스테이크 */, 2185 /* 나누다 */, 2186 /* 추석 */, 2187 /* 찌개 */, 2188 /* 송편 */, 2189 /* 쌀 */, 2190 /* 미역국 */,
			2191 /* 볶음밥 */, 2192 /* 김치볶음밥 */, 2193 /* 맞추다 */, 2194 /* 버터 */, 2195 /* 시험지 */, 2196 /* 침대 */, 2197 /* 된장찌개 */, 2198 /* 곰인형 */,
			2199 /* 카페트 */,
		],
		review: []
	}
];

if (typeof window !== 'undefined') window.KB_STUDY_GROUPS = STUDY_GROUPS;
if (typeof module !== 'undefined' && module.exports) module.exports = { STUDY_GROUPS };
})();
