// ============================================================================
// 통합 목표재고 관리 단일 소스 (Single Source of Truth)
// - 모든 품목의 기본 목표재고는 `seedProducts.json` (+ 점장님 실시간 수정값) 한 곳에서만 관리합니다.
// - 계절(겨울 12~2월)·긴 연휴·요일별 예외 규칙만 이 파일의 `CHILLED_SEASONAL_OVERRIDES`에 집중 보관합니다.
// - 근무자 체크리스트(ChilledChecklistPanel)와 관리자 발주표(AdminDashboard)가 동일한 함수를 호출해
//   화면 간 목표재고·버튼 불일치를 원천 차단합니다.
// ============================================================================

import seedProducts from './seedProducts.json';
import { Product } from '../types';
import { SeasonOrderContext } from '../utils/seasonCalendar';

export interface SeasonalTargetOverride {
  targetStockByDay?: Record<number, number>;        // 평상시 요일별 목표재고 (예: { 3: 5 } = 수요일 5개)
  winterTargetStock?: number;                       // 12~2월 겨울 비수기 자동 목표재고
  winterTargetStockByDay?: Record<number, number>;  // 12~2월 요일별 목표재고 (예: 수요일 주말대비)
  holidayTargetStock?: number;                      // 3일+ 긴 연휴 대비 자동 증량 목표재고
  holidayTargetStockWinter?: number;                // 겨울철 긴 연휴일 때 별도 상한
}

// seedProducts.json 기반 바코드 → 기본 목표재고 단일 조회 맵
const SEED_TARGET_STOCK_MAP = new Map<string, number>();
(seedProducts as Product[]).forEach((p) => {
  if (p?.barcode && typeof p.targetStock === 'number' && p.targetStock > 0) {
    SEED_TARGET_STOCK_MAP.set(p.barcode, p.targetStock);
  }
});

// 저온 계절(겨울 12~2월) · 긴 연휴 · 수요일 예외 목표재고 통합 테이블 (15종)
export const CHILLED_SEASONAL_OVERRIDES: Record<string, SeasonalTargetOverride> = {
  // 쇼케이스 A
  '8801066066069': { winterTargetStock: 1, holidayTargetStock: 2 },                                          // (1+1)대림]크라비아데일리80g(D+1)
  '8801024190201': { winterTargetStock: 1, holidayTargetStock: 2 },                                          // 종가집]종가집맛김치컵130g(D+1)
  '8809396600014': { targetStockByDay: { 3: 5 }, winterTargetStock: 2, winterTargetStockByDay: { 3: 4 }, holidayTargetStock: 5 }, // 진주)마루카네감동란(삶은계란)2구
  '8801392194078': { targetStockByDay: { 3: 5 }, winterTargetStock: 2, winterTargetStockByDay: { 3: 3 }, holidayTargetStock: 4 }, // CJ]훈제대란100g(2입)
  // 쇼케이스 B
  '8806011416142': { winterTargetStock: 1, holidayTargetStock: 2 },                                          // CP] 박카스 얼박 복숭아 210mL
  'CP_EULBAK_230': { winterTargetStock: 1, holidayTargetStock: 2 },                                          // CP] 박카스 얼박 230mL
  '8801056104641': { winterTargetStock: 1, holidayTargetStock: 2 },                                          // 칠성]깨수깡캔160ml
  '8801155742393': { winterTargetStock: 1, holidayTargetStock: 2 },                                          // (행사)DM]소화가잘되는우유190ml
  '8801121025710': { winterTargetStock: 2, holidayTargetStock: 2 },                                          // CP] 매일]매일두유검은콩190ml
  '88002798':      { winterTargetStock: 5, holidayTargetStock: 5 },                                          // 빙그레)바나나맛우유240ml (무가당 겨울 제외로 5개 유지)
  '8801104221467': { winterTargetStock: 2, holidayTargetStock: 3 },                                          // 빙그레)딸기맛우유240ml
  '8801104940870': { winterTargetStock: 1, holidayTargetStock: 2 },                                          // 빙그레]메로나맛우유240ml (겨울 2 -> 1개 감량)
  '8801121190197': { winterTargetStock: 2, holidayTargetStock: 3 },                                          // 매일]허쉬드링크(팩]235ml
  '8809447501659': { winterTargetStock: 1, holidayTargetStock: 3, holidayTargetStockWinter: 1 },             // CP]바로먹는 발효곤약 냉모밀, 350g
  '8805684011715': { winterTargetStock: 1, holidayTargetStock: 2 },                                          // 쉐프엠]젤리블리제로애플망고60g
  '8801121031834': { winterTargetStock: 1, holidayTargetStock: 3, holidayTargetStockWinter: 2 },             // (행사)매일]바리스타그란데아메리카노475ml
  '8801121031858': { winterTargetStock: 1, holidayTargetStock: 3, holidayTargetStockWinter: 2 },             // (행사)매일]바리스타그란데라떼475ml
};

/**
 * 마스터 기본 목표재고 조회 (실시간 상품 객체 > seedProducts.json > fallback 1)
 */
export function getMasterTargetStock(barcode: string, product?: Product, fallback = 1): number {
  if (product && typeof product.targetStock === 'number' && product.targetStock > 0) {
    return product.targetStock;
  }
  const seedVal = SEED_TARGET_STOCK_MAP.get(barcode);
  if (seedVal !== undefined && seedVal > 0) {
    return seedVal;
  }
  return Math.max(1, fallback);
}

/**
 * 저온 품목의 최종 목표재고 단일 계산 함수 (근무자 체크리스트 & 관리자 발주표 공용)
 * 1) 3일+ 긴 연휴(HOLIDAY_BOOST) 예외
 * 2) 겨울 비수기(12~2월, WINTER) 예외
 * 3) 평상시 요일별 예외 (예: 수요일 주말 대비)
 * 4) 마스터 목표재고 (seedProducts.json / 점장님 실시간 수정값)
 */
export function resolveUnifiedChilledTargetStock(
  barcode: string,
  product: Product | undefined,
  seasonCtx: SeasonOrderContext,
  fallbackTarget = 1
): number {
  const override = CHILLED_SEASONAL_OVERRIDES[barcode];

  if (override) {
    if (seasonCtx.mode === 'HOLIDAY_BOOST') {
      if (seasonCtx.isWinter && override.holidayTargetStockWinter !== undefined) {
        return override.holidayTargetStockWinter;
      }
      if (override.holidayTargetStock !== undefined) {
        return override.holidayTargetStock;
      }
    } else if (seasonCtx.mode === 'WINTER') {
      const winterDay = override.winterTargetStockByDay?.[seasonCtx.dayOfWeek];
      if (winterDay !== undefined) return winterDay;
      if (override.winterTargetStock !== undefined) return override.winterTargetStock;
    }

    const dayOverride = override.targetStockByDay?.[seasonCtx.dayOfWeek];
    if (dayOverride !== undefined) return dayOverride;
  }

  return getMasterTargetStock(barcode, product, fallbackTarget);
}
