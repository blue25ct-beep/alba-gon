import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Product, AuditItem } from '../types';
import { Check, Send, X, RotateCcw, Eye, EyeOff, ArrowRight, ChevronLeft } from 'lucide-react';
import { soundManager } from '../services/sound';
import { getSeasonOrderContext, SeasonOrderContext } from '../utils/seasonCalendar';
import { cleanWorkerProductName } from '../utils/productNameFormat';
import { getBusinessDateKey } from '../utils/businessDay';
import { resolveUnifiedChilledTargetStock } from '../data/targetStockMaster';
import { ProductThumbnail } from './ProductThumbnail';

export interface TriangleKimbapDef {
  barcode: string;
  name: string;
  cost: number;
  price: number;
  defaultQty: number;
}

export const TRIANGLE_KIMBAP_BASIC: TriangleKimbapDef[] = [
  { barcode: '8809279269031', name: '롯데)듬뿍참치마요네즈삼각김밥115g', cost: 1125, price: 1500, defaultQty: 1 },
  { barcode: '8809279269048', name: '롯데)듬뿍소고기고추장삼각김밥110g', cost: 1125, price: 1500, defaultQty: 1 },
  { barcode: '8801118424984', name: '롯데]직화돼지갈비삼각김밥110g', cost: 1125, price: 1500, defaultQty: 1 },
];

export const TRIANGLE_KIMBAP_THU_EXTRA: TriangleKimbapDef[] = [
  { barcode: '8801118410789', name: '롯데)고추참치삼각김밥110g', cost: 1039, price: 1400, defaultQty: 1 },
  { barcode: '8801118799938', name: '롯데)전주비빔삼각김밥110g', cost: 1125, price: 1500, defaultQty: 1 },
  { barcode: '8801118410765', name: '롯데)크래미날치알삼각110g', cost: 1039, price: 1400, defaultQty: 1 },
];

const HOLIDAY_BOOST_POPULAR_KIMBAPS = new Set(['8809279269031', '8809279269048']);

/**
 * 계절(12~2월 겨울 비수기) 및 3일 이상 긴 연휴 대비 삼각김밥 자동 편성 계산
 */
export function getAutoTriangleKimbapPlan(seasonCtx: SeasonOrderContext): {
  items: TriangleKimbapDef[];
  label: string;
} {
  if (seasonCtx.dayOfWeek === 5) {
    return { items: [], label: '금요일 저온 휴무 (삼각김밥 자동 제외)' };
  }

  if (seasonCtx.mode === 'HOLIDAY_BOOST') {
    const allSix = [...TRIANGLE_KIMBAP_BASIC, ...TRIANGLE_KIMBAP_THU_EXTRA];
    const isMajorHoliday = (seasonCtx.holidayInfo?.days || 3) >= 4;
    if (isMajorHoliday) {
      return {
        items: allSix.map((k) => ({
          ...k,
          defaultQty: HOLIDAY_BOOST_POPULAR_KIMBAPS.has(k.barcode) ? 2 : 1,
        })),
        label: `대연휴 대비 6종 8개 자동 증량 (인기 2종×2)`,
      };
    }
    return {
      items: allSix,
      label: `연휴 대비 6종 6개 자동 증량`,
    };
  }

  if (seasonCtx.mode === 'WINTER') {
    if (seasonCtx.dayOfWeek === 4) {
      return {
        items: [...TRIANGLE_KIMBAP_BASIC, TRIANGLE_KIMBAP_THU_EXTRA[2]],
        label: '겨울 목요일 4종 4개 (평상시 6종→4종)',
      };
    }
    return {
      items: TRIANGLE_KIMBAP_BASIC.slice(0, 2),
      label: '겨울 평일 2종 2개 (평상시 3종→2종)',
    };
  }

  if (seasonCtx.dayOfWeek === 4) {
    return {
      items: [...TRIANGLE_KIMBAP_BASIC, ...TRIANGLE_KIMBAP_THU_EXTRA],
      label: '목요일 6종 6개',
    };
  }
  return {
    items: TRIANGLE_KIMBAP_BASIC,
    label: '평일 3종 3개',
  };
}

export interface ChilledChecklistEntry {
  zone: string;
  subLabel?: string;
  vendor?: 'chilled' | 'younme';
  /** 얼음컵 등 박스/상태 단위 2버튼 전용 (일반 품목은 목표재고 기준 자동 생성) */
  boxButtons?: { label: string; value: number }[];
  activeDays?: number[]; // 특정 요일만 노출 (0=일, 1=월, 2=화, 3=수, 4=목, 5=금, 6=토)
  excludeInWinter?: boolean; // 겨울 비수기(12~2월) 자동 숨김 · 3~11월 자동 노출
  workerNote?: string; // 근무자 참고 안내 문구 (예: '창고 재고 확인')
  displayName?: string; // 근무자 체크리스트 화면 전용 표시명 (마스터 상품명은 유지)
}

/**
 * 하위 호환용 래퍼 — 실제 계산은 통합 단일 소스(targetStockMaster.ts)에 위임
 */
export function resolveChilledTargetStock(
  _cfg: ChilledChecklistEntry,
  p: Product | undefined,
  seasonCtx: SeasonOrderContext,
  barcode?: string
): number {
  return resolveUnifiedChilledTargetStock(barcode || p?.barcode || '', p, seasonCtx);
}

/**
 * 목표재고(target) 기준 원터치 버튼 자동 생성 (숫자 증감 스텝퍼 없음)
 * - 근무자에게 발주/충분/'개' 등 불필요한 문구 없이 순수 재고 숫자(0, 1, 2, ..., N+)만 제공
 */
function buildButtonsForTarget(
  target: number,
  boxButtons?: { label: string; value: number }[]
): { label: string; value: number }[] {
  if (boxButtons && boxButtons.length > 0) {
    return boxButtons;
  }
  const safeTarget = Math.max(1, Math.round(target));
  if (safeTarget <= 9) {
    const btns: { label: string; value: number }[] = [];
    for (let i = 0; i < safeTarget; i++) {
      btns.push({ label: `${i}`, value: i });
    }
    btns.push({ label: `${safeTarget}+`, value: safeTarget });
    return btns;
  }
  // 10개 이상 특수 품목(비박스) 폴백
  const q1 = Math.max(1, Math.round(safeTarget * 0.25));
  const q2 = Math.max(q1 + 1, Math.round(safeTarget * 0.5));
  const q3 = Math.max(q2 + 1, Math.round(safeTarget * 0.75));
  return [
    { label: '0', value: 0 },
    { label: `${q1}`, value: q1 },
    { label: `${q2}`, value: q2 },
    { label: `${q3}`, value: q3 },
    { label: `${safeTarget}+`, value: safeTarget },
  ];
}

function getButtonGridClass(count: number): string {
  if (count <= 2) return 'grid-cols-2';
  if (count === 3) return 'grid-cols-3';
  if (count === 4) return 'grid-cols-4';
  if (count === 5) return 'grid-cols-5';
  if (count === 6) return 'grid-cols-6';
  return 'grid-cols-5';
}

export const CHILLED_ZONES = [
  { id: 'SHOWCASE_A', label: '🥗 쇼케이스 A' },
  { id: 'SHOWCASE_B', label: '🥛 쇼케이스 B' },
  { id: 'BASKET', label: '🧺 하단 바구니' },
  { id: 'ICE', label: '🧊 얼음컵 냉동고' },
  { id: 'FREEZER_A', label: '🥶 수직 냉동고 A' },
  { id: 'FREEZER_B', label: '🥶 수직 냉동고 B' },
  { id: 'BREAD', label: '🍞 빵 진열대' },
] as const;

// 매장 실제 동선 순서 (단일 7단계 순차 진행)
export const CHILLED_ZONE_FLOW: string[] = CHILLED_ZONES.map((z) => z.label);

const ACTIVE_CHILLED_ZONES = new Set<string>(CHILLED_ZONE_FLOW);

// 매장 배치도 기준 저온 + 합동진열 상온 통합 체크리스트
// ★ 목표재고는 중복 기재하지 않고 `targetStockMaster.ts` + `seedProducts.json` 단일 소스에서 자동 반영
export const DEFAULT_CHILLED_CHECKLIST_ENTRIES: [string, ChilledChecklistEntry][] = [
  // === 1. 얼음컵 냉동고 ===
  ['8801308449940', {
    zone: '🧊 얼음컵 냉동고',
    subLabel: '🔵 파란 뚜껑 · 왼쪽 칸',
    vendor: 'chilled',
    boxButtons: [
      { label: '1줄 이상 비어있음', value: 0 },
      { label: '채워져 있음', value: 12 },
    ],
  }], // $우신]큰얼음컵230g(냉동)
  ['8801308442026', {
    zone: '🧊 얼음컵 냉동고',
    subLabel: '🩷 분홍 뚜껑 · 오른쪽 칸',
    vendor: 'chilled',
    boxButtons: [
      { label: '1줄 이상 비어있음', value: 0 },
      { label: '채워져 있음', value: 15 },
    ],
  }], // $우신]작은얼음컵185g(냉동)
  ['8801308470319', {
    zone: '🧊 얼음컵 냉동고',
    subLabel: '⚫ 검정 뚜껑 · 오른쪽 칸',
    vendor: 'chilled',
    boxButtons: [
      { label: '1줄 이상 비어있음', value: 0 },
      { label: '채워져 있음', value: 15 },
    ],
  }], // $우신]빅볼 얼음컵160g(냉동)

  // === 2. 빵 진열대 ===
  ['8801068929003', { zone: '🍞 빵 진열대', subLabel: '상단', vendor: 'chilled' }], // 삼립]시그니처카스테라125g(D+1)
  ['8801068938173', { zone: '🍞 빵 진열대', subLabel: '상단', vendor: 'chilled' }], // 삼립]시그니처흑당카스테라125g(D+1)
  ['4973484034617', { zone: '🍞 빵 진열대', subLabel: '상단', vendor: 'younme' }], // 수입]바나나밀크카스테라90g
  ['4973484034600', { zone: '🍞 빵 진열대', subLabel: '상단', vendor: 'younme' }], // 수입]소프트카스테라90g
  ['4973484034624', { zone: '🍞 빵 진열대', subLabel: '상단', vendor: 'younme', excludeInWinter: true }], // 수입]훈와리밀크카스테라90g (겨울 12~2월 제외 · 3월부터 자동 노출)
  ['8934760210053', { zone: '🍞 빵 진열대', subLabel: '상단', vendor: 'younme' }], // 수입]티포롤케이크80g
  ['8934760210060', { zone: '🍞 빵 진열대', subLabel: '상단', vendor: 'younme' }], // 수입]티포롤케이크딸기맛80g
  ['8809531970033', { zone: '🍞 빵 진열대', subLabel: '하단', vendor: 'chilled' }], // 대심]신바나나향케익130g
  ['4903099201005', { zone: '🍞 빵 진열대', subLabel: '하단', vendor: 'younme' }], // (행사)수입]야마우치밀크롤케이크140g
  ['4933121401097', { zone: '🍞 빵 진열대', subLabel: '하단', vendor: 'younme' }], // (행사)수입]시아와세도밀크케익180g
  ['8809256674643', { zone: '🍞 빵 진열대', subLabel: '하단', vendor: 'younme' }], // 미성]허쉬초코칩싱글쿠키50g

  // === 3. 수직 냉동고 A (왼쪽) ===
  ['8809015225246', { zone: '🥶 수직 냉동고 A', subLabel: '3단', vendor: 'chilled' }], // $한맥]마시따데리맛닭가슴살큐브130g
  ['8801074606035', { zone: '🥶 수직 냉동고 A', subLabel: '3단', vendor: 'chilled' }], // $한성)롤피자스틱콤비네이션80g
  ['8801074606028', { zone: '🥶 수직 냉동고 A', subLabel: '3단', vendor: 'chilled' }], // $한성)롤피자스틱불고기80g
  ['8801074606059', { zone: '🥶 수직 냉동고 A', subLabel: '3단', vendor: 'chilled' }], // $한성)롤피자스틱치즈90g
  ['8801045931043', { zone: '🥶 수직 냉동고 A', subLabel: '4단', vendor: 'chilled' }], // $오뚜기]오감포차직화오돌뼈150g
  ['8801045931036', { zone: '🥶 수직 냉동고 A', subLabel: '4단', vendor: 'chilled' }], // $오뚜기]오감포차직화닭발150g
  ['8809665551986', { zone: '🥶 수직 냉동고 A', subLabel: '4단', vendor: 'chilled' }], // $아워홈]치즈닭갈비170g(냉동)
  ['8809674770132', { zone: '🥶 수직 냉동고 A', subLabel: '5단', vendor: 'chilled' }], // $한맥]리얼토핑트리플치즈피자138g(냉동)
  ['8809674770149', { zone: '🥶 수직 냉동고 A', subLabel: '5단', vendor: 'chilled' }], // $한맥]리얼토핑트러플불고기피자138g
  ['8809674770309', { zone: '🥶 수직 냉동고 A', subLabel: '5단', vendor: 'chilled' }], // $한맥]클래식토마토피자미니75g
  ['8809674770323', { zone: '🥶 수직 냉동고 A', subLabel: '5단', vendor: 'chilled' }], // $한맥]콰트로바질피자미니70g(냉동)
  ['8801123724680', { zone: '🥶 수직 냉동고 A', subLabel: '6단', vendor: 'chilled' }], // $롯데햄)마늘퐁닭매콤마늘치킨200g
  ['8801392112485', { zone: '🥶 수직 냉동고 A', subLabel: '6단', vendor: 'chilled' }], // (1+1)$CJ)고메소바바치킨양념순살240g
  ['8801392087073', { zone: '🥶 수직 냉동고 A', subLabel: '6단', vendor: 'chilled' }], // (1+1)$CJ)고메소바바치킨허니순살240g

  // === 4. 수직 냉동고 B (오른쪽) ===
  ['8809015225055', { zone: '🥶 수직 냉동고 B', subLabel: '1단', vendor: 'chilled' }], // $한맥]포켓치킨양념치킨맛180g
  ['8809015225048', { zone: '🥶 수직 냉동고 B', subLabel: '1단', vendor: 'chilled' }], // $한맥]포켓치킨데리야끼맛180g
  ['8809015225031', { zone: '🥶 수직 냉동고 B', subLabel: '1단', vendor: 'chilled' }], // $한맥]포켓치킨핫후라이드180g
  ['8801045941103', { zone: '🥶 수직 냉동고 B', subLabel: '2단', vendor: 'chilled' }], // $오뚜기]맛있는새우볶음밥230g
  ['8801007353395', { zone: '🥶 수직 냉동고 B', subLabel: '2단', vendor: 'chilled' }], // (2+1)$CJ)스팸김치볶음밥220g
  ['8801045750217', { zone: '🥶 수직 냉동고 B', subLabel: '2단', vendor: 'chilled' }], // $오뚜기)콤비네이션컵피자150g
  ['8801088358937', { zone: '🥶 수직 냉동고 B', subLabel: '3단', vendor: 'chilled' }], // $사조]육즙가득고기만두180g
  ['8801019505225', { zone: '🥶 수직 냉동고 B', subLabel: '3단', vendor: 'chilled' }], // $해태)샤오롱180g(냉동)
  ['8801392186967', { zone: '🥶 수직 냉동고 B', subLabel: '3단', vendor: 'chilled' }], // (행사)$CJ)비비고찐만두168g
  ['8801392187070', { zone: '🥶 수직 냉동고 B', subLabel: '3단', vendor: 'chilled' }], // (행사)$CJ)비비고청양고추찐만두168g
  ['8801123701445', { zone: '🥶 수직 냉동고 B', subLabel: '4단', vendor: 'chilled' }], // $롯데햄)켄터키핫도그75g
  ['8801227180047', { zone: '🥶 수직 냉동고 B', subLabel: '4단', vendor: 'chilled' }], // $사조)김치포자만두180g
  ['8801227180030', { zone: '🥶 수직 냉동고 B', subLabel: '4단', vendor: 'chilled' }], // $사조)고기포자만두180g
  ['8809015225161', { zone: '🥶 수직 냉동고 B', subLabel: '5단', vendor: 'chilled' }], // $한맥]잉글리쉬머핀140g(냉동)
  ['8801074008303', { zone: '🥶 수직 냉동고 B', subLabel: '5단', vendor: 'chilled' }], // $한성]미니시카고피자데리야끼80g(냉동)
  ['8801074008310', { zone: '🥶 수직 냉동고 B', subLabel: '5단', vendor: 'chilled' }], // $한성]미니시카고피자체다치즈80g(냉동)
  ['8809015220159', { zone: '🥶 수직 냉동고 B', subLabel: '5단', vendor: 'chilled' }], // $한맥]불벅145g(냉동햄버거)
  ['8801019998041', { zone: '🥶 수직 냉동고 B', subLabel: '6단', vendor: 'chilled' }], // $해태)고향만두378g(냉동)
  ['8801392011887', { zone: '🥶 수직 냉동고 B', subLabel: '6단', vendor: 'chilled' }], // (행사)$CJ]비비고왕교자315g
  ['8801007429052', { zone: '🥶 수직 냉동고 B', subLabel: '6단', vendor: 'chilled' }], // (행사)$CJ)비비고김치왕교자385g
  ['8801308447847', { zone: '🥶 수직 냉동고 B', subLabel: '7단(바닥)', vendor: 'chilled' }], // $우신]각얼음1KG(냉동)

  // === 5. 쇼케이스 A (왼쪽 냉장) ===
  // 걸이대
  ['8801066060036', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled' }], // 대림]비엔나꼬치다90g(D+1)
  ['8801123304219', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled' }], // 롯데햄)미니비엔나140g(D+1)
  ['8801123000586', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled' }], // (1+1)롯데햄]켄터키직화핟빠65g(D+1)
  ['8801123410347', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled' }], // (행사)롯데햄]직꾸닭리얼간장100g(D+1)
  ['8801123308910', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled', displayName: '롯데햄)의성마늘프랑크140g (2개입)' }],
  ['8801123309498', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled' }], // (행사)롯데햄]의성마늘프랑크빅90g(D+1)
  ['8801066065451', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled' }], // (1+1)대림]구운마늘맛후랑크65g(D+1)
  ['8801007618807', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled' }], // (2+1)CJ]구운풍미마늘후랑크80g(D+1)
  ['8801066062405', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled' }], // (2+1)대림]크라비아스틱60g(D+1)
  ['8801066062528', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled' }], // (2+1)대림]크라비아스틱버터갈릭60g(D+1)
  ['8801066060258', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled' }], // (2+1)대림]닭가슴살네모나블랙페퍼80g(D+1)
  ['8801066056435', { zone: '🥗 쇼케이스 A', subLabel: '걸이대', vendor: 'chilled' }], // (2+1)대림]닭가슴살블랙페퍼100g(D+1)
  ['8801121020388', { zone: '🥗 쇼케이스 A', subLabel: '걸이대(치즈존)', vendor: 'younme' }], // CP] 매일]상하치즈크림치즈48g
  ['8801121027431', { zone: '🥗 쇼케이스 A', subLabel: '걸이대(치즈존)', vendor: 'younme' }], // CP] 매일]상하치즈아몬드고다48g
  ['8801155834616', { zone: '🥗 쇼케이스 A', subLabel: '걸이대(치즈존)', vendor: 'chilled' }], // (2+1)DM]인포켓치즈오리지널20g
  // 1단
  ['8801104951302', { zone: '🥗 쇼케이스 A', subLabel: '1단', vendor: 'chilled', activeDays: [4], excludeInWinter: true }], // (2+1)빙그레]닥터캡슐복숭아130ml (목요일만 · 겨울 12~2월 중지)
  ['8801104665421', { zone: '🥗 쇼케이스 A', subLabel: '1단', vendor: 'chilled' }], // (2+1)빙그레]닥터캡슐사과130ml
  ['8801104302739', { zone: '🥗 쇼케이스 A', subLabel: '1단', vendor: 'chilled' }], // (2+1)빙그레]닥터캡슐플레인130ml
  ['8801121767122', { zone: '🥗 쇼케이스 A', subLabel: '1단', vendor: 'chilled' }], // 매일)바이오드링킹플레인250ml
  ['8801121767139', { zone: '🥗 쇼케이스 A', subLabel: '1단', vendor: 'chilled' }], // 매일)바이오드링킹딸기250ml
  ['8801121764176', { zone: '🥗 쇼케이스 A', subLabel: '1단', vendor: 'chilled' }], // 매일)BIO플레인요거트150g
  ['8801121768105', { zone: '🥗 쇼케이스 A', subLabel: '1단', vendor: 'chilled' }], // 매일)요구르트로어슈거280ml
  ['8801155744502', { zone: '🥗 쇼케이스 A', subLabel: '1단', vendor: 'chilled' }], // (2+1)DM]하이요구르트280ml
  ['8801007841113', { zone: '🥗 쇼케이스 A', subLabel: '1단', vendor: 'chilled' }], // (행사)CJ]미정당어묵떡볶이346g(D+1)
  ['8801007009377', { zone: '🥗 쇼케이스 A', subLabel: '1단', vendor: 'chilled' }], // (행사)CJ)가쓰오우동한그릇222.5g(D+1)
  // 2단
  ['8801066066069', { zone: '🥗 쇼케이스 A', subLabel: '2단', vendor: 'chilled' }], // (1+1)대림]크라비아데일리80g(D+1)
  ['8801066062986', { zone: '🥗 쇼케이스 A', subLabel: '2단', vendor: 'chilled' }], // (2+1)대림]로얄크랩100g(D+1)
  ['8809136850815', { zone: '🥗 쇼케이스 A', subLabel: '2단', vendor: 'chilled' }], // 제니코)라면쏙치즈 30g
  ['8801155737580', { zone: '🥗 쇼케이스 A', subLabel: '2단', vendor: 'chilled' }], // DM]슈레드피자치즈(눈꽃)25g
  ['8801069176710', { zone: '🥗 쇼케이스 A', subLabel: '2단', vendor: 'chilled' }], // 남양]드빈치체다슬라이스치즈85g
  ['8801118400926', { zone: '🥗 쇼케이스 A', subLabel: '2단', vendor: 'chilled' }], // 롯데)햄치즈게맛살샌드위치173g
  ['8801118400957', { zone: '🥗 쇼케이스 A', subLabel: '2단', vendor: 'chilled', activeDays: [4], excludeInWinter: true }], // 롯데)NEW듬뿍햄샌드위치155g (목요일만 · 겨울 12~2월 중지)
  // 3단
  ['8801007635989', { zone: '🥗 쇼케이스 A', subLabel: '3단', vendor: 'chilled' }], // CJ]비비고김치볶음80g(D+1)
  ['8801024190201', { zone: '🥗 쇼케이스 A', subLabel: '3단', vendor: 'chilled' }], // 종가집]종가집맛김치컵130g(D+1)
  ['8801316124259', { zone: '🥗 쇼케이스 A', subLabel: '3단', vendor: 'chilled' }], // 한울]매운실비김치(컵)80g(D+1)
  ['CP_SALAMI_4500', { zone: '🥗 쇼케이스 A', subLabel: '3단', vendor: 'younme' }], // CP] 이탈리안 살라미
  ['8801118034909', { zone: '🥗 쇼케이스 A', subLabel: '3단', vendor: 'chilled', activeDays: [4] }], // 롯데]쩝쩝박사6찬전통비빔밥385g (목요일만)
  // 4단
  ['8801316100031', { zone: '🥗 쇼케이스 A', subLabel: '4단', vendor: 'chilled' }], // 한울]꼬마단무지120g(D+1)
  ['8801005482820', { zone: '🥗 쇼케이스 A', subLabel: '4단', vendor: 'younme' }], // 샘표]우리엄마돼지고기장조림110g
  ['8801005484824', { zone: '🥗 쇼케이스 A', subLabel: '4단', vendor: 'younme' }], // 샘표]메추리알장조림130g
  ['8801005483827', { zone: '🥗 쇼케이스 A', subLabel: '4단', vendor: 'younme' }], // 샘표]우리엄마쇠고기장조림110g
  ['8801005302838', { zone: '🥗 쇼케이스 A', subLabel: '4단', vendor: 'younme' }], // 샘표]깨끗한깻잎70g
  ['8809396600014', { zone: '🥗 쇼케이스 A', subLabel: '4단', vendor: 'chilled' }], // 진주)마루카네감동란(삶은계란)2구(D+1)
  ['8801392194078', { zone: '🥗 쇼케이스 A', subLabel: '4단', vendor: 'chilled' }], // CJ]훈제대란100g(2입)(D+1)
  ['8801242001716', { zone: '🥗 쇼케이스 A', subLabel: '4단', vendor: 'chilled' }], // (행사)CJ)프레쉬안오뎅한그릇360g(D+1)
  ['8801242039085', { zone: '🥗 쇼케이스 A', subLabel: '4단', vendor: 'chilled' }], // (행사)CJ)얼큰오뎅한그릇360g(D+1)
  // 5단
  ['8801910684005', { zone: '🥗 쇼케이스 A', subLabel: '5단', vendor: 'chilled', excludeInWinter: true }], // 풍림)왕족발400g (겨울 12~2월 중지 · 3월부터 자동 재개)
  ['8809106840044', { zone: '🥗 쇼케이스 A', subLabel: '5단', vendor: 'chilled' }], // 풍림)고향편육250g
  ['8809106840037', { zone: '🥗 쇼케이스 A', subLabel: '5단', vendor: 'chilled' }], // 풍림)왕방산족발슬라이스400g
  ['8801068939866', { zone: '🥗 쇼케이스 A', subLabel: '5단', vendor: 'chilled' }], // 삼립]로스트치킨소금구이210g(D+1)
  ['8801118879425', { zone: '🥗 쇼케이스 A', subLabel: '5단', vendor: 'chilled' }], // 롯데햄)까르보나라스파게티220g(D+1)
  ['8801118879418', { zone: '🥗 쇼케이스 A', subLabel: '5단', vendor: 'chilled' }], // 롯데햄)볼로네이즈스파게티220g(D+1)
  ['8801118005824', { zone: '🥗 쇼케이스 A', subLabel: '5단', vendor: 'chilled' }], // 롯데햄]생크림로제스파게티220g(D+1)
  // 6단 (상온 합동진열 음료)
  ['8801382124528', { zone: '🥗 쇼케이스 A', subLabel: '6단', vendor: 'younme' }], // 웅진]아침햇살펫500ml
  ['8801105941227', { zone: '🥗 쇼케이스 A', subLabel: '6단', vendor: 'younme', displayName: '해태음료]과일촌음료수병(한병)' }],

  // === 6. 쇼케이스 B (오른쪽 냉장) ===
  // 1단
  ['8806011416142', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'younme', displayName: '박카스 얼박 복숭아 210mL' }], // CP] 박카스 얼박 복숭아 210mL
  ['CP_EULBAK_230', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'younme', displayName: '박카스 얼박 230mL' }], // CP] 박카스 얼박 230mL (바코드 추후 반영)
  ['8801056623012', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'chilled' }], // 칠성]델몬트콜드오렌지250ml
  ['8801056624019', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'chilled' }], // 칠성]델몬트콜드포도250ml
  ['8809422046045', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'younme' }], // *이노엔]컨디션스파클링제로자몽병100ml
  ['8809422042986', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'younme' }], // 이노엔]확깬다헛개컨디션병120ml
  ['8801013777468', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'younme' }], // (1+1)삼양사]큐원상쾌환부스터제로100ml
  ['8801056104641', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'younme' }], // 칠성]깨수깡캔160ml
  ['8801155744472', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'chilled' }], // (1+1)DM]테이크얼라이브블렌드레몬300ml
  ['8801155744489', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'chilled' }], // (1+1)DM]테이크얼라이브블렌드자몽300ml
  ['8809848280436', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'chilled' }], // (1+1)DM]얼라이브아사이베리200ml
  ['8801155735647', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'chilled' }], // (1+1)DM]얼라이브망고200ml
  ['8801155744762', { zone: '🥛 쇼케이스 B', subLabel: '1단', vendor: 'chilled' }], // (1+1)DM]얼라이브스위티자몽200ml
  // 2단 (우유/단지우유)
  ['8801115114031', { zone: '🥛 쇼케이스 B', subLabel: '2단(우유)', vendor: 'chilled' }], // 서울)서울우유200ml
  ['8801121101582', { zone: '🥛 쇼케이스 B', subLabel: '2단(우유)', vendor: 'chilled' }], // 매일)ESL우유200ml
  ['8801121101568', { zone: '🥛 쇼케이스 B', subLabel: '2단(우유)', vendor: 'chilled' }], // 매일)ESL우유500ml
  ['8801121772874', { zone: '🥛 쇼케이스 B', subLabel: '2단(우유)', vendor: 'chilled' }], // 매일)엣지후레쉬팩우유900ml
  ['8801115114154', { zone: '🥛 쇼케이스 B', subLabel: '2단(우유)', vendor: 'chilled' }], // 서울)서울우유1000ml
  ['8801155742393', { zone: '🥛 쇼케이스 B', subLabel: '2단(우유)', vendor: 'chilled' }], // (행사)DM]소화가잘되는우유190ml
  ['8801121768440', { zone: '🥛 쇼케이스 B', subLabel: '2단(두유)', vendor: 'chilled' }], // 매일]매일두유(99.9) 190ml
  ['8801121768464', { zone: '🥛 쇼케이스 B', subLabel: '2단(두유)', vendor: 'chilled' }], // 매일]매일두유식이섬유190ml
  ['8801121025710', { zone: '🥛 쇼케이스 B', subLabel: '2단(두유)', vendor: 'younme', workerNote: '창고 재고 확인' }], // CP] 매일]매일두유검은콩190ml
  ['88002798',      { zone: '🥛 쇼케이스 B', subLabel: '2단(단지우유)', vendor: 'chilled' }], // 빙그레)바나나맛우유240ml
  ['8801104221467', { zone: '🥛 쇼케이스 B', subLabel: '2단(단지우유)', vendor: 'chilled' }], // 빙그레)딸기맛우유240ml
  ['8801104940870', { zone: '🥛 쇼케이스 B', subLabel: '2단(단지우유)', vendor: 'chilled' }], // 빙그레]메로나맛우유240ml
  ['8801104212205', { zone: '🥛 쇼케이스 B', subLabel: '2단(단지우유)', vendor: 'chilled' }], // 빙그레)바나나라이트우유240ml
  ['8801104948272', { zone: '🥛 쇼케이스 B', subLabel: '2단(단지우유)', vendor: 'chilled', excludeInWinter: true }], // 빙그레)바나나맛우유무가당240ml (겨울 12~2월 중지)
  // 3단 (허쉬/에몽/말차/비요뜨/쿨피스)
  ['8801121759943', { zone: '🥛 쇼케이스 B', subLabel: '3단', vendor: 'chilled' }], // 매일]허쉬드링크쿠앤크235ml
  ['8801121032435', { zone: '🥛 쇼케이스 B', subLabel: '3단', vendor: 'chilled' }], // 매일]허쉬드링크프로틴235ml
  ['8801121190197', { zone: '🥛 쇼케이스 B', subLabel: '3단', vendor: 'chilled' }], // 매일]허쉬드링크(팩]235ml
  ['8801069180977', { zone: '🥛 쇼케이스 B', subLabel: '3단', vendor: 'chilled' }], // 남양]딸기에몽190ml
  ['8801069171067', { zone: '🥛 쇼케이스 B', subLabel: '3단', vendor: 'chilled' }], // 남양)초코에몽190ml
  ['8801104952910', { zone: '🥛 쇼케이스 B', subLabel: '3단', vendor: 'chilled' }], // 빙그레]왕실말차드링크190ml
  ['8801115212713', { zone: '🥛 쇼케이스 B', subLabel: '3단', vendor: 'chilled' }], // (2+1)서울]비요뜨초코링138g
  ['8801115213604', { zone: '🥛 쇼케이스 B', subLabel: '3단', vendor: 'chilled' }], // (2+1)서울]비요뜨쿠키앤크림131g
  ['8801155745073', { zone: '🥛 쇼케이스 B', subLabel: '3단', vendor: 'chilled' }], // (1+1)DM]쿨피스복숭아190ml
  ['8801155745080', { zone: '🥛 쇼케이스 B', subLabel: '3단', vendor: 'chilled' }], // (1+1)DM]쿨피스파인애플190ml
  ['8801155743758', { zone: '🥛 쇼케이스 B', subLabel: '3단', vendor: 'chilled' }], // (1+1)DM]쿨피스에이드복숭아300ml
  // 4단 (아몬드브리즈/프로틴)
  ['8801121763933', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // 매일)아몬드브리즈오리지널190ml
  ['8801121025666', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // 매일]아몬드브리즈프로틴190ml
  ['8801121763940', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // 매일)아몬드브리즈언스위트190ml
  ['8801121768068', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // 매일)아몬드브리즈초콜릿190ml
  ['8801121046142', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // 매일]아몬드브리즈커피190ml
  ['8801392081484', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // (1+1)CJ]얼티브프로틴밤250ml(D+1)
  ['8801392081507', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // (행사)CJ]얼티브프로틴고소한맛250ml(D+1)
  ['8801392039225', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // (행사)CJ]얼티브비건프로틴초코250ml(D+1)
  ['8801115118886', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // (2+1)서울]내안의진짜초코280ml
  ['8801115118893', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // (2+1)서울]내안의진짜딸기280ml
  ['8801104670876', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // (2+1)빙그레]더단백초코250ml
  ['8801104942935', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // (2+1)빙그레]더단백딸기250ml
  ['8801104673211', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // (2+1)빙그레]더단백커피250ml
  ['8801069415833', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // (2+1)남양]테이크핏고소한맛200ml
  ['8801069419619', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // (2+1)남양]테이크핏호박고구마맛200ml
  ['8801069416007', { zone: '🥛 쇼케이스 B', subLabel: '4단', vendor: 'chilled' }], // (2+1)남양]테이크핏초코맛200ml
  // 5단 (컵커피/병커피)
  ['8801115382102', { zone: '🥛 쇼케이스 B', subLabel: '5단(커피)', vendor: 'chilled' }], // 동서]스타벅스컵바닐라라떼320ml
  ['8801115382003', { zone: '🥛 쇼케이스 B', subLabel: '5단(커피)', vendor: 'chilled' }], // 동서]스타벅스컵카페라떼320ml
  ['8801115224303', { zone: '🥛 쇼케이스 B', subLabel: '5단(커피)', vendor: 'chilled' }], // 동서]스타벅스컵카페모카320ml
  ['8801115382157', { zone: '🥛 쇼케이스 B', subLabel: '5단(커피)', vendor: 'chilled' }], // 동서]스타벅스카페라떼설탕무첨가320ml
  ['8801037086188', { zone: '🥛 쇼케이스 B', subLabel: '5단(커피)', vendor: 'younme' }], // 동서]스타벅스프라푸치노커피병281ml
  ['8801037086195', { zone: '🥛 쇼케이스 B', subLabel: '5단(커피)', vendor: 'younme' }], // 동서]스타벅스프라푸치노모카병281ml
  ['8801037077698', { zone: '🥛 쇼케이스 B', subLabel: '5단(커피)', vendor: 'younme' }], // 동서]스타벅스프라푸치노돌체병281ml
  ['8801121768174', { zone: '🥛 쇼케이스 B', subLabel: '5단(커피)', vendor: 'chilled' }], // (행사)매일]바리스타룰스블랙325ml
  ['8801121027523', { zone: '🥛 쇼케이스 B', subLabel: '5단(커피)', vendor: 'chilled' }], // (행사)매일]바리스타룰스디카페인라떼325ml
  ['8801121768167', { zone: '🥛 쇼케이스 B', subLabel: '5단(커피)', vendor: 'chilled' }], // (행사)매일]바리스타룰스라떼325ml
  ['8801121761823', { zone: '🥛 쇼케이스 B', subLabel: '5단(커피)', vendor: 'chilled' }], // 매일)바리스타컵로슈거에스프레소라떼250ml
  // 6단 (푸딩/대용량커피)
  ['8809447501659', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'younme' }], // CP]바로먹는 발효곤약 냉모밀, 350g
  ['8805684011715', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // 쉐프엠]젤리블리제로애플망고60g
  ['8809064498431', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // 뚜또)코코딸기푸딩230g
  ['8809064498646', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // 뚜또)후르츠믹스푸딩230g
  ['8809064498639', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // 뚜또)포도푸딩230g
  ['8809064498370', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // 뚜또)밀감푸딩230g
  ['8801121031834', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // (행사)매일]바리스타그란데아메리카노475ml
  ['8801121031858', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // (행사)매일]바리스타그란데라떼475ml
  ['8801104304047', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // (2+1)빙그레)사이즈업카페라떼350ml
  ['8801104940931', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // (2+1)빙그레]사이즈업연유라떼350ml
  ['8801104306591', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // (2+1)빙그레)사이즈업바닐라라떼350ml
  ['8801104304023', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // (2+1)빙그레)사이즈업아메리카노350ml
  ['8801104948005', { zone: '🥛 쇼케이스 B', subLabel: '6단', vendor: 'chilled' }], // (2+1)빙그레]사이즈업디카페인350ml

  // === 7. 하단 바구니 (상온 합동진열: 컵시리얼 3종 / 통조림 7종 / 케찹) ===
  ['8801083333304', { zone: '🧺 하단 바구니', subLabel: '컵시리얼', vendor: 'younme' }], // 켈로그]콘푸로스트 컵시리얼40g
  ['8801083323305', { zone: '🧺 하단 바구니', subLabel: '컵시리얼', vendor: 'younme' }], // 켈로그]첵스 컵시리얼40g
  ['8801083330303', { zone: '🧺 하단 바구니', subLabel: '컵시리얼', vendor: 'younme' }], // 켈로그]아몬드후레이크컵시리얼40g
  ['8801007314891', { zone: '🧺 하단 바구니', subLabel: '통조림', vendor: 'younme' }], // CJ]스팸120g
  ['8801047111849', { zone: '🧺 하단 바구니', subLabel: '통조림', vendor: 'younme' }], // 동원]라이트스탠다드참치150g
  ['8801047121350', { zone: '🧺 하단 바구니', subLabel: '통조림', vendor: 'younme' }], // 동원]야채참치150g
  ['8801047123750', { zone: '🧺 하단 바구니', subLabel: '통조림', vendor: 'younme' }], // 동원]고추참치150g
  ['8801045360034', { zone: '🧺 하단 바구니', subLabel: '통조림', vendor: 'younme' }], // 오뚜기]초당옥수수스위트콘340g
  ['8801047141099', { zone: '🧺 하단 바구니', subLabel: '통조림', vendor: 'younme' }], // 동원]자연산꽁치캔400g
  ['8801123600519', { zone: '🧺 하단 바구니', subLabel: '통조림', vendor: 'younme' }], // 롯데햄]장조림80g
  ['8801045100111', { zone: '🧺 하단 바구니', subLabel: '소스', vendor: 'younme' }], // 오뚜기]토마토케찹300g
];

export const DEFAULT_CHILLED_CHECKLIST_BARCODES: Record<string, ChilledChecklistEntry> = Object.fromEntries(
  DEFAULT_CHILLED_CHECKLIST_ENTRIES
);

const cleanWorkerDisplayName = cleanWorkerProductName;

export const CHILLED_DRAFT_STORAGE_KEY = 'albagom_chilled_draft_v1';

// 공통 단일 영업일 유틸 사용 (오전 9시 KST 경계)
const getTodayKstDateKey = () => getBusinessDateKey();

export const clearChilledDraftStorage = () => {
  try {
    localStorage.removeItem(CHILLED_DRAFT_STORAGE_KEY);
  } catch {}
};

const readChilledDraft = (): Record<string, number> => {
  try {
    const raw = localStorage.getItem(CHILLED_DRAFT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.date !== getTodayKstDateKey() || typeof parsed.stocks !== 'object') {
      localStorage.removeItem(CHILLED_DRAFT_STORAGE_KEY);
      return {};
    }
    return parsed.stocks || {};
  } catch {
    return {};
  }
};

const writeChilledDraft = (stocks: Record<string, number | null>) => {
  try {
    const clean: Record<string, number> = {};
    Object.entries(stocks).forEach(([bc, val]) => {
      if (val !== undefined && val !== null) clean[bc] = val;
    });
    if (Object.keys(clean).length === 0) {
      localStorage.removeItem(CHILLED_DRAFT_STORAGE_KEY);
    } else {
      localStorage.setItem(
        CHILLED_DRAFT_STORAGE_KEY,
        JSON.stringify({ date: getTodayKstDateKey(), stocks: clean })
      );
    }
  } catch {}
};

export interface SubmittedChecklistItem {
  barcode: string;
  productName: string;
  stockCount: number;
  targetStock: number;
  minOrderQty: number;
  vendor: 'chilled' | 'younme';
  category: string;
}

export interface UncheckedChecklistItem {
  barcode: string;
  name: string;
  zone: string;
  subLabel?: string;
}

interface ChilledChecklistPanelProps {
  products: Product[];
  existingAudits: AuditItem[];
  onSubmitChecklist: (
    items: SubmittedChecklistItem[],
    groupLabel: string,
    uncheckedItems: UncheckedChecklistItem[]
  ) => void;
  onAutoSaveChecklist?: (items: SubmittedChecklistItem[]) => void;
  onRemoveAuditBarcodes?: (barcodes: string[]) => void;
  onFirstCheck?: () => void;
}

export const ChilledChecklistPanel: React.FC<ChilledChecklistPanelProps> = ({
  products,
  existingAudits,
  onSubmitChecklist,
  onAutoSaveChecklist,
  onRemoveAuditBarcodes,
  onFirstCheck,
}) => {
  // 현재 진행 중인 구역 단계 (0 = 쇼케이스 A ~ 6 = 빵 진열대)
  const [activeZoneIdx, setActiveZoneIdx] = useState<number>(0);
  const [showUncheckedOnly, setShowUncheckedOnly] = useState(false);

  // 체크리스트 상품별 근무자 선택 재고 상태 (existingAudits + 오늘 날짜 임시저장 자동 복원)
  const [selectedStocks, setSelectedStocks] = useState<Record<string, number | null>>(() => {
    const init: Record<string, number | null> = {};
    existingAudits.forEach((a) => {
      init[a.barcode] = a.stockCount;
    });
    const draft = readChilledDraft();
    Object.entries(draft).forEach(([bc, val]) => {
      init[bc] = val;
    });
    return init;
  });

  // 최종 확인 팝업 표시 여부
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  // 썸네일 터치 시 크게 보기 모달
  const [previewImg, setPreviewImg] = useState<{ url: string; name: string } | null>(null);

  // 초저리소스 저장용 ref (디바운스 & 10건마다 / 구역·카테고리 이탈 시 변경분만 1회 전송)
  const isDirtyRef = useRef(false);
  const dirtyCountRef = useRef(0);
  const latestStocksRef = useRef(selectedStocks);
  latestStocksRef.current = selectedStocks;
  const onAutoSaveRef = useRef(onAutoSaveChecklist);
  onAutoSaveRef.current = onAutoSaveChecklist;
  const prevExistingCountRef = useRef(existingAudits.length);

  const seasonCtx = useMemo(() => getSeasonOrderContext(), []);

  const checklistItems = useMemo(() => {
    const prodMap = new Map(products.map((p) => [p.barcode, p]));
    const list: {
      barcode: string;
      name: string;
      targetStock: number;
      minOrderQty: number;
      zone: string;
      subLabel?: string;
      vendor: 'chilled' | 'younme';
      category: string;
      buttons: { label: string; value: number }[];
      workerNote?: string;
      isBoxCheck?: boolean;
    }[] = [];

    const todayDay = seasonCtx.dayOfWeek;
    DEFAULT_CHILLED_CHECKLIST_ENTRIES.forEach(([barcode, cfg]) => {
      if (!ACTIVE_CHILLED_ZONES.has(cfg.zone)) return;
      if (cfg.excludeInWinter && seasonCtx.isWinter) return;
      if (cfg.activeDays && !cfg.activeDays.includes(todayDay)) return;
      const p = prodMap.get(barcode);
      const target = resolveUnifiedChilledTargetStock(barcode, p, seasonCtx);
      const minQty = Math.max(1, p?.minOrderQty || 1);
      const name = cfg.displayName || p?.name || barcode;
      const vendor: 'chilled' | 'younme' = cfg.vendor || (p?.vendor === 'younme' ? 'younme' : 'chilled');
      const category = p?.category || (vendor === 'younme' ? '상온' : '저온냉장');
      const isBoxCheck = Boolean(cfg.boxButtons && cfg.boxButtons.length > 0);
      const boxButtons = cfg.boxButtons
        ? cfg.boxButtons.map((b, idx) =>
            idx === cfg.boxButtons!.length - 1 ? { ...b, value: target } : b
          )
        : undefined;
      const buttons = buildButtonsForTarget(target, boxButtons);

      list.push({
        barcode,
        name,
        targetStock: target,
        minOrderQty: minQty,
        zone: cfg.zone,
        subLabel: cfg.subLabel,
        vendor,
        category,
        buttons,
        workerNote: cfg.workerNote,
        isBoxCheck,
      });
    });

    // 추가로 점장님이 isChilledChecklist = true로 지정한 기타 저온 상품
    products.forEach((p) => {
      if (p.isChilledChecklist && !DEFAULT_CHILLED_CHECKLIST_BARCODES[p.barcode]) {
        const target = Math.max(1, p.targetStock || 1);
        list.push({
          barcode: p.barcode,
          name: p.name,
          targetStock: target,
          minOrderQty: Math.max(1, p.minOrderQty || 1),
          zone: '❄️ 추가 지정 저온 상품',
          vendor: p.vendor === 'younme' ? 'younme' : 'chilled',
          category: p.category || '저온냉장',
          buttons: buildButtonsForTarget(target),
        });
      }
    });

    return list;
  }, [products, seasonCtx]);

  const groupedChecklist = useMemo(() => {
    const groups: Record<string, typeof checklistItems> = {};
    checklistItems.forEach((it) => {
      if (!groups[it.zone]) groups[it.zone] = [];
      groups[it.zone].push(it);
    });
    return groups;
  }, [checklistItems]);

  const latestChecklistItemsRef = useRef(checklistItems);
  latestChecklistItemsRef.current = checklistItems;

  const buildPayloadFromStocks = (stocks: Record<string, number | null>): SubmittedChecklistItem[] => {
    const payload: SubmittedChecklistItem[] = [];
    latestChecklistItemsRef.current.forEach((it) => {
      const stock = stocks[it.barcode];
      if (stock !== undefined && stock !== null) {
        payload.push({
          barcode: it.barcode,
          productName: it.name,
          stockCount: stock,
          targetStock: it.targetStock,
          minOrderQty: it.minOrderQty,
          vendor: it.vendor,
          category: it.category,
        });
      }
    });
    return payload;
  };

  // 변경분이 있을 때만 클라우드(실사 목록)로 1회 일괄 동기화 (리소스 최소화)
  const flushAutoSaveToCloud = (overrideStocks?: Record<string, number | null>) => {
    if (!isDirtyRef.current || !onAutoSaveRef.current) return;
    const payload = buildPayloadFromStocks(overrideStocks || latestStocksRef.current);
    isDirtyRef.current = false;
    dirtyCountRef.current = 0;
    if (payload.length > 0) {
      onAutoSaveRef.current(payload);
    }
  };

  // 1단계: 300ms 디바운스 휴대폰 내부 localStorage 임시저장
  useEffect(() => {
    const timer = setTimeout(() => {
      writeChilledDraft(selectedStocks);
    }, 300);
    return () => clearTimeout(timer);
  }, [selectedStocks]);

  // 앱 백그라운드 전환 / 닫기 / 카테고리 이탈 시 즉시 로컬 flush + 변경분 1회 클라우드 동기화
  useEffect(() => {
    const handleBackgroundFlush = () => {
      writeChilledDraft(latestStocksRef.current);
      if (document.visibilityState === 'hidden') {
        flushAutoSaveToCloud();
      }
    };
    const handlePageHide = () => {
      writeChilledDraft(latestStocksRef.current);
      flushAutoSaveToCloud();
    };
    document.addEventListener('visibilitychange', handleBackgroundFlush);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleBackgroundFlush);
      window.removeEventListener('pagehide', handlePageHide);
      writeChilledDraft(latestStocksRef.current);
      flushAutoSaveToCloud();
    };
  }, []);

  // 앱 재실행 직후 클라우드/로컬 existingAudits가 비동기 도착하거나 원격 초기화될 때 체크표 동기화
  useEffect(() => {
    if (existingAudits.length === 0 && prevExistingCountRef.current > 0) {
      const draft = readChilledDraft();
      if (Object.keys(draft).length === 0) {
        setSelectedStocks({});
      }
    } else if (existingAudits.length > 0) {
      setSelectedStocks((prev) => {
        let changed = false;
        const next = { ...prev };
        existingAudits.forEach((a) => {
          if (next[a.barcode] === undefined) {
            next[a.barcode] = a.stockCount;
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }
    prevExistingCountRef.current = existingAudits.length;
  }, [existingAudits]);

  const handleSelectStock = (barcode: string, val: number, isMaxButton: boolean) => {
    soundManager.playScanSuccess();
    onFirstCheck?.();
    isDirtyRef.current = true;
    const safeVal = Math.max(0, val);
    const prevVal = selectedStocks[barcode];
    const willClear =
      prevVal !== undefined &&
      prevVal !== null &&
      (isMaxButton ? prevVal >= safeVal : prevVal === safeVal);
    const nextStocks: Record<string, number | null> = {
      ...selectedStocks,
      [barcode]: willClear ? null : safeVal,
    };
    latestStocksRef.current = nextStocks;
    setSelectedStocks(nextStocks);
    if (willClear) {
      if (onRemoveAuditBarcodes && existingAudits.some((a) => a.barcode === barcode)) {
        onRemoveAuditBarcodes([barcode]);
      }
    } else {
      dirtyCountRef.current += 1;
      if (dirtyCountRef.current >= 10) {
        flushAutoSaveToCloud(nextStocks);
      }
    }
  };

  const handleClearItem = (barcode: string) => {
    isDirtyRef.current = true;
    setSelectedStocks((prev) => {
      const next = { ...prev, [barcode]: null };
      writeChilledDraft(next);
      return next;
    });
    if (onRemoveAuditBarcodes && existingAudits.some((a) => a.barcode === barcode)) {
      onRemoveAuditBarcodes([barcode]);
    }
  };

  const handleResetZone = (zoneTitle: string, items: { barcode: string }[]) => {
    const checkedInZone = items.filter(
      (it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null
    );
    if (checkedInZone.length === 0) return;
    if (!confirm(`"${zoneTitle}"의 체크된 재고 ${checkedInZone.length}건을 모두 초기화할까요?`)) return;
    isDirtyRef.current = true;
    const clearedBarcodes = checkedInZone.map((it) => it.barcode);
    setSelectedStocks((prev) => {
      const next = { ...prev };
      items.forEach((it) => {
        next[it.barcode] = null;
      });
      writeChilledDraft(next);
      return next;
    });
    if (onRemoveAuditBarcodes) {
      const savedInZone = clearedBarcodes.filter((bc) => existingAudits.some((a) => a.barcode === bc));
      if (savedInZone.length > 0) onRemoveAuditBarcodes(savedInZone);
    }
  };

  const orderedZoneList: [string, typeof checklistItems][] = useMemo(() => {
    const base = CHILLED_ZONE_FLOW
      .filter((z) => groupedChecklist[z] && groupedChecklist[z].length > 0)
      .map((z) => [z, groupedChecklist[z]] as [string, typeof checklistItems]);
    Object.keys(groupedChecklist).forEach((z) => {
      if (!CHILLED_ZONE_FLOW.includes(z) && groupedChecklist[z]?.length > 0) {
        base.push([z, groupedChecklist[z]]);
      }
    });
    return base;
  }, [groupedChecklist]);

  // 동선 순서대로 펼친 전체 목록 (최종 확인 모달 정렬용)
  const orderedChecklistItems = useMemo(
    () => orderedZoneList.flatMap(([, zItems]) => zItems),
    [orderedZoneList]
  );

  const zoneIdxByTitle = useMemo(() => {
    const m = new Map<string, number>();
    orderedZoneList.forEach(([zTitle], idx) => m.set(zTitle, idx));
    return m;
  }, [orderedZoneList]);

  const safeZoneIdx = Math.min(activeZoneIdx, Math.max(0, orderedZoneList.length - 1));
  const [currentZoneTitle, currentZoneItems] = orderedZoneList[safeZoneIdx] || ['', []];
  const isLastZone = safeZoneIdx >= orderedZoneList.length - 1;
  const nextZoneTitle = !isLastZone ? orderedZoneList[safeZoneIdx + 1]?.[0] : null;
  const currentZoneChecked = currentZoneItems.filter(
    (it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null
  ).length;
  const currentZoneUnchecked = currentZoneItems.length - currentZoneChecked;

  const checkedItemsOrdered = orderedChecklistItems.filter(
    (it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null
  );
  const uncheckedItems = orderedChecklistItems.filter(
    (it) => selectedStocks[it.barcode] === undefined || selectedStocks[it.barcode] === null
  );
  const checkedCount = checkedItemsOrdered.length;

  const goToZone = (idx: number) => {
    flushAutoSaveToCloud();
    setActiveZoneIdx(Math.max(0, Math.min(orderedZoneList.length - 1, idx)));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCompleteZoneAndNext = () => {
    flushAutoSaveToCloud();
    soundManager.playSaveSuccess();
    if (!isLastZone) {
      setActiveZoneIdx(safeZoneIdx + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setShowConfirmModal(true);
    }
  };

  const handleFinalConfirm = () => {
    const finalPayload = buildPayloadFromStocks(selectedStocks);
    const uncheckedSummary: UncheckedChecklistItem[] = uncheckedItems.map((it) => ({
      barcode: it.barcode,
      name: cleanWorkerDisplayName(it.name),
      zone: it.zone,
      subLabel: it.subLabel,
    }));
    isDirtyRef.current = false;
    dirtyCountRef.current = 0;
    clearChilledDraftStorage();
    setShowConfirmModal(false);
    onSubmitChecklist(finalPayload, '저온 전체', uncheckedSummary);
  };

  const incompleteZones = orderedZoneList
    .map(([zTitle, zItems], idx) => {
      const doneCnt = zItems.filter(
        (it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null
      ).length;
      return { zTitle, idx, total: zItems.length, doneCnt, remaining: zItems.length - doneCnt };
    })
    .filter((z) => z.remaining > 0);

  const formatChosenLabel = (
    it: (typeof checklistItems)[number],
    chosen: number
  ): string => {
    const lastIdx = it.buttons.length - 1;
    const lastBtn = it.buttons[lastIdx];
    if (lastBtn && chosen >= lastBtn.value) {
      return lastBtn.label;
    }
    const exact = it.buttons.find((b) => b.value === chosen);
    if (exact) return exact.label;
    return `${chosen}개`;
  };

  return (
    <div className="space-y-4">
      {seasonCtx.badgeText && (
        <div className="px-3.5 py-2 rounded-2xl border border-line bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{seasonCtx.badgeText}</span>
          <span className="text-[11px] text-slate-500 shrink-0">자동 적용</span>
        </div>
      )}

      {/* 1. 단일 7단계 순차 진행 헤더 + 구역 칩 */}
      <div className="space-y-3">
        <div className="px-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-700 text-white tabular">
              STEP {safeZoneIdx + 1}/{orderedZoneList.length}
            </span>
            <h4 className="font-extrabold text-ink text-base truncate">{currentZoneTitle}</h4>
          </div>
          <p className="text-xs text-ink-faint mt-1">
            현재 진열 수량만 터치해 주세요. 완료 후 맨 아래 버튼으로 다음 구역으로 이동합니다.
          </p>
        </div>

        {/* 전체 진행률 바 */}
        <div className="bg-surface border border-line rounded-2xl p-3 space-y-2.5 shadow-xs">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-ink-soft">전체 진행률</span>
            <span className="font-bold text-slate-700 tabular">
              {checkedCount} / {checklistItems.length} 확인 ({Math.round((checkedCount / Math.max(1, checklistItems.length)) * 100)}%)
            </span>
          </div>
          <div className="w-full h-2 bg-sunken rounded-full overflow-hidden">
            <div
              className="h-full bg-slate-700 rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, Math.round((checkedCount / Math.max(1, checklistItems.length)) * 100))}%` }}
            />
          </div>

          {/* 7개 구역 단일 선택 칩 */}
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {orderedZoneList.map(([zTitle, zItems], idx) => {
              const zChecked = zItems.filter(
                (it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null
              ).length;
              const isCurrent = idx === safeZoneIdx;
              const isAllDone = zItems.length > 0 && zChecked === zItems.length;
              const shortLabel = zTitle.replace(/^[^\s]+\s/, '');
              return (
                <button
                  key={zTitle}
                  type="button"
                  onClick={() => goToZone(idx)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                    isCurrent
                      ? 'bg-slate-800 text-white border-slate-800 shadow-xs'
                      : isAllDone
                        ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200/70'
                        : 'bg-canvas text-ink-soft border-line hover:bg-sunken'
                  }`}
                >
                  <span>{isAllDone && !isCurrent ? '✓' : `${idx + 1}.`}</span>
                  <span>{shortLabel}</span>
                  <span className={`tabular ${isCurrent ? 'text-slate-300' : isAllDone ? 'text-slate-500' : 'text-ink-faint'}`}>
                    {zChecked}/{zItems.length}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 핵심 필터 바: 스크롤 중에도 상단 고정되어 한 번에 터치 가능 */}
        <div className="sticky top-[68px] z-30">
          <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-surface/95 backdrop-blur-md border-2 border-slate-300 shadow-md">
            <button
              type="button"
              onClick={() => setShowUncheckedOnly(false)}
              className={`h-11 px-3 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 transition-all tabular ${
                !showUncheckedOnly
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'bg-transparent text-slate-600 hover:bg-sunken'
              }`}
            >
              <Eye className="w-4 h-4 shrink-0" />
              <span>전체 보기</span>
              <span
                className={`text-xs px-1.5 py-0.5 rounded-full ${
                  !showUncheckedOnly ? 'bg-white/20 text-white' : 'bg-sunken text-slate-600'
                }`}
              >
                {currentZoneItems.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowUncheckedOnly((v) => !v)}
              className={`h-11 px-3 rounded-xl text-sm font-bold flex items-center justify-center gap-1.5 transition-all tabular ${
                showUncheckedOnly
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200/80'
              }`}
            >
              <EyeOff className="w-4 h-4 shrink-0" />
              <span>미체크만</span>
              <span
                className={`text-xs px-2 py-0.5 rounded-full font-extrabold ${
                  showUncheckedOnly
                    ? 'bg-white text-slate-900'
                    : currentZoneUnchecked > 0 || uncheckedItems.length > 0
                      ? 'bg-slate-800 text-white'
                      : 'bg-white text-slate-500 border border-slate-200'
                }`}
              >
                {currentZoneUnchecked > 0
                  ? currentZoneUnchecked
                  : uncheckedItems.length > 0
                    ? `타구역 ${uncheckedItems.length}`
                    : 0}
              </span>
            </button>
          </div>
        </div>

        {/* 현재 진행 구역 카드 */}
        {currentZoneTitle && (
          <div className="bg-surface border border-line rounded-2xl overflow-hidden shadow-xs">
            <div className="w-full bg-sunken/70 px-4 py-3 border-b border-line flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-bold text-sm text-ink truncate">{currentZoneTitle}</span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white text-slate-700 border border-line tabular shrink-0">
                  {currentZoneChecked} / {currentZoneItems.length}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {currentZoneChecked > 0 && (
                  <button
                    type="button"
                    onClick={() => handleResetZone(currentZoneTitle, currentZoneItems)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-surface text-ink-soft border border-line hover:bg-sunken transition-colors"
                    title={`${currentZoneTitle} 체크 내용 초기화`}
                  >
                    <RotateCcw className="w-3 h-3" />
                    초기화
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-line">
              {currentZoneTitle === '🧊 얼음컵 냉동고' && (
                <div className="px-4 py-3 bg-slate-50 border-b border-line flex items-start gap-2.5">
                  <span className="text-base leading-none shrink-0 mt-0.5">📢</span>
                  <div className="text-xs leading-relaxed text-slate-700 break-keep">
                    <p className="font-bold text-slate-900">수직냉동고 아래에서 재고를 먼저 채워 주세요.</p>
                    <p className="text-slate-600 mt-0.5">
                      채운 뒤에도 <strong>1줄 이상 자리가 비어 있으면</strong> &lsquo;1줄 이상 비어있음&rsquo;을 선택해 주세요.
                    </p>
                  </div>
                </div>
              )}
              {(() => {
                const visibleItems = showUncheckedOnly
                  ? currentZoneItems.filter(
                      (it) => selectedStocks[it.barcode] === undefined || selectedStocks[it.barcode] === null
                    )
                  : currentZoneItems;
                if (visibleItems.length === 0) {
                  const nextIncomplete = incompleteZones.find((z) => z.idx !== safeZoneIdx);
                  return (
                    <div className="px-4 py-8 text-center space-y-3 bg-slate-50/50">
                      <p className="text-xs font-semibold text-slate-600">
                        ✨ {currentZoneTitle}의 모든 상품이 체크되었습니다.
                      </p>
                      {nextIncomplete && (
                        <button
                          type="button"
                          onClick={() => goToZone(nextIncomplete.idx)}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold shadow-xs transition-colors"
                        >
                          <span>미체크 남은 구역으로 이동: {nextIncomplete.zTitle} ({nextIncomplete.remaining}개)</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                }
                return visibleItems.map((it) => {
                  const chosen = selectedStocks[it.barcode];
                  const isChecked = chosen !== undefined && chosen !== null;
                  const displayName = cleanWorkerDisplayName(it.name);
                  const gridClass = getButtonGridClass(it.buttons.length);
                  const lastBtnIdx = it.buttons.length - 1;

                  return (
                    <div
                      key={it.barcode}
                      className={`px-2.5 py-2 flex items-center gap-2.5 transition-colors ${
                        isChecked ? 'bg-slate-50/85' : 'bg-surface'
                      }`}
                    >
                      <ProductThumbnail
                        barcode={it.barcode}
                        name={displayName}
                        vendor={it.vendor}
                        category={it.category}
                        preferFolder="chilled"
                        sizeClass="w-12 h-12"
                        onPreview={(url, name) => setPreviewImg({ url, name })}
                      />

                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {it.subLabel && (
                              <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-sunken text-ink-soft font-semibold shrink-0">
                                {it.subLabel}
                              </span>
                            )}
                            <p className="font-semibold text-[13px] text-ink leading-tight truncate">
                              {displayName}
                            </p>
                          </div>

                          {isChecked && (
                            <button
                              type="button"
                              onClick={() => handleClearItem(it.barcode)}
                              aria-label="선택 해제"
                              title="선택 해제"
                              className="w-5 h-5 rounded-full bg-slate-200/80 hover:bg-slate-300 text-slate-600 flex items-center justify-center shrink-0 transition-colors"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>

                        {it.workerNote && (
                          <p className="text-[10px] text-slate-500 font-semibold leading-none">
                            📦 {it.workerNote}
                          </p>
                        )}

                        {/* 순수 숫자 원터치 수량 버튼 (차분한 슬레이트 단색 · 재터치 시 해제) */}
                        <div className={`grid ${gridClass} ${it.buttons.length >= 5 ? 'gap-1' : 'gap-1.5'}`}>
                          {it.buttons.map((btn, idx) => {
                            const isMaxBtn = idx === lastBtnIdx;
                            const isSelected =
                              isChecked &&
                              (isMaxBtn ? chosen! >= btn.value : chosen === btn.value);
                            return (
                              <button
                                key={btn.label}
                                type="button"
                                onClick={() =>
                                  isSelected
                                    ? handleClearItem(it.barcode)
                                    : handleSelectStock(it.barcode, btn.value, isMaxBtn)
                                }
                                className={`h-8 px-1 rounded-lg text-xs font-bold border transition-all tabular whitespace-nowrap ${
                                  isSelected
                                    ? 'bg-slate-700 text-white border-slate-700 shadow-xs'
                                    : 'bg-canvas hover:bg-sunken text-ink border-line'
                                }`}
                              >
                                {btn.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}
      </div>

      {/* 4. 하단 순차 진행 버튼 (min-w-0 적용으로 모바일 가로 잘림 방지) */}
      <div className="flex items-center gap-2">
        {safeZoneIdx > 0 && (
          <button
            type="button"
            onClick={() => goToZone(safeZoneIdx - 1)}
            className="h-14 px-3.5 rounded-2xl bg-surface hover:bg-sunken border border-line text-ink-soft font-bold text-xs flex items-center justify-center gap-1 shrink-0 transition-colors"
            title="이전 구역으로 돌아가기"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>이전</span>
          </button>
        )}

        {!isLastZone ? (
          <button
            type="button"
            onClick={handleCompleteZoneAndNext}
            className="flex-1 min-w-0 h-14 px-4 rounded-2xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-sm sm:text-base shadow-sm flex items-center justify-center gap-2 transition-all"
          >
            <span className="truncate">
              {currentZoneTitle.replace(/^[^\s]+\s/, '')} 완료 → {nextZoneTitle}
            </span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowConfirmModal(true)}
            disabled={checkedCount === 0}
            className="flex-1 min-w-0 h-14 px-4 rounded-2xl bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white font-bold text-base shadow-sm flex items-center justify-center gap-2 transition-all"
          >
            <Send className="w-5 h-5 shrink-0" />
            <span className="truncate">저온 전체 완료 및 전송 ({checkedCount}/{checklistItems.length})</span>
          </button>
        )}
      </div>

      {/* 5. 저온 전체 최종 확인 및 전송 모달 (동선 순서 정렬 · 차분한 중립 톤) */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-ink/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-surface rounded-t-3xl sm:rounded-3xl w-full max-w-md max-h-[90vh] flex flex-col shadow-2xl animate-rise overflow-hidden">
            <div className="p-5 border-b border-line flex items-center justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-ink">저온 체크 완료 및 전송</h3>
                <p className="text-xs text-ink-soft mt-0.5 tabular">
                  총 <strong className="text-ink">{checkedCount}종</strong> 확인 완료 (전체 {checklistItems.length}종 중)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="w-9 h-9 rounded-full text-ink-faint hover:text-ink hover:bg-sunken flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {incompleteZones.length > 0 && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs text-slate-800 space-y-2">
                  <p className="font-bold">
                    ℹ️ 미체크 상품이 남은 구역 ({incompleteZones.length}곳 · 총 {uncheckedItems.length}개)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {incompleteZones.map((z) => (
                      <button
                        key={z.zTitle}
                        type="button"
                        onClick={() => {
                          setShowConfirmModal(false);
                          goToZone(z.idx);
                        }}
                        className="px-2 py-1 rounded-lg bg-white border border-slate-300 text-slate-800 font-bold hover:bg-slate-100 transition-colors"
                      >
                        {z.zTitle} ({z.doneCnt}/{z.total})
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-600">
                    구역 버튼을 누르면 돌아가서 마저 체크할 수 있습니다. 그대로 전송하면 체크된 {checkedCount}종만 반영됩니다.
                  </p>
                </div>
              )}

              {/* 동선 순서대로 체크 내역 확인 (항목 터치 시 해당 구역으로 이동해 수정 가능) */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-ink-soft px-1">
                  📋 체크 내역 ({checkedCount}개 · 터치하면 해당 구역에서 수정)
                </h4>
                <div className="divide-y divide-line border border-line rounded-2xl overflow-hidden bg-canvas">
                  {checkedItemsOrdered.map((it) => {
                    const stock = selectedStocks[it.barcode]!;
                    const label = formatChosenLabel(it, stock);
                    const targetZoneIdx = zoneIdxByTitle.get(it.zone);
                    return (
                      <button
                        key={it.barcode}
                        type="button"
                        onClick={() => {
                          if (targetZoneIdx !== undefined) {
                            setShowConfirmModal(false);
                            goToZone(targetZoneIdx);
                          }
                        }}
                        className="w-full p-3 flex items-center justify-between gap-2 text-xs text-left hover:bg-sunken/60 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-ink truncate">
                            {cleanWorkerDisplayName(it.name)}
                          </p>
                          {it.subLabel && (
                            <p className="text-[11px] text-ink-faint mt-0.5">
                              {it.zone} · {it.subLabel}
                            </p>
                          )}
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 font-bold tabular shrink-0">
                          {label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-line bg-surface flex gap-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="h-12 px-4 rounded-xl bg-sunken hover:bg-line text-ink-soft font-bold text-sm shrink-0"
              >
                돌아가서 수정
              </button>
              <button
                type="button"
                onClick={handleFinalConfirm}
                className="flex-1 h-12 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm"
              >
                <Send className="w-4 h-4" />
                <span>전송하기</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. 썸네일 터치 시 사진 크게 보기 모달 */}
      {previewImg && (
        <div
          className="fixed inset-0 z-60 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <div
            className="bg-white rounded-3xl p-4 max-w-xs w-full space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-ink truncate">{previewImg.name}</p>
              <button
                type="button"
                onClick={() => setPreviewImg(null)}
                aria-label="닫기"
                className="w-8 h-8 rounded-full bg-sunken flex items-center justify-center text-ink-soft shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-square bg-white rounded-2xl overflow-hidden flex items-center justify-center">
              <img src={previewImg.url} alt={previewImg.name} className="w-full h-full object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
