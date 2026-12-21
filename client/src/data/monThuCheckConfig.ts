import { getBusinessDateParts } from '../utils/businessDay';
import { Product } from '../types';

export type MonThuGroupId = 'WATER' | 'UNDERWEAR_BRIEF' | 'UNDERWEAR_DRAWERS' | 'UNDERWEAR_TRUNK' | 'UNDERWEAR_WOMEN' | 'SLIPPER';

export interface MonThuCheckItem {
  barcode: string;
  label: string;        // 근무자 화면 표시명 (예: "삼다수 2L", "95", "240mm")
  fullName: string;     // 디스코드/관리자 표시명 (예: "남성 드로즈 팬티 95")
  group: MonThuGroupId;
  section: 'WATER' | 'UNDERWEAR' | 'SLIPPER';
  requireCrossCheck: boolean; // false=체크 즉시 발주(생수), true=월·목 동일 시 발주(팬티·슬리퍼)
  targetCount: number;     // 체크 단위 목표 (생수=번들 수, 팬티/슬리퍼=낱개 수)
  unitMultiplier: number;  // 1체크단위당 발주 낱개수 (생수 2L=6, 생수 500ml=20, 팬티/슬리퍼=1)
  unitLabel: string;       // "번들" | "개"
  buttonMax: number;       // 원터치 버튼 최대값 (예: 4 -> 0,1,2,3,4+)
}

export const MON_THU_GROUPS: { id: MonThuGroupId; section: 'WATER' | 'UNDERWEAR' | 'SLIPPER'; title: string; subtitle?: string }[] = [
  { id: 'WATER', section: 'WATER', title: '💧 생수 (번들 단위 · 체크 즉시 발주)', subtitle: '보충 완료 후 남은 번들(묶음) 개수만 선택 → 부족 시 바로 발주 반영' },
  { id: 'UNDERWEAR_BRIEF', section: 'UNDERWEAR', title: '🩲 남성 삼각 팬티 (월·목 일치 시 발주)', subtitle: '105 사이즈만 운영 (목표 1개)' },
  { id: 'UNDERWEAR_DRAWERS', section: 'UNDERWEAR', title: '🩲 남성 드로즈 팬티 (월·목 일치 시 발주)', subtitle: '95·100 목표 2개 / 105 목표 1개' },
  { id: 'UNDERWEAR_TRUNK', section: 'UNDERWEAR', title: '🩲 남성 트렁크 팬티 (월·목 일치 시 발주)', subtitle: '95·100 목표 2개 / 105 목표 1개' },
  { id: 'UNDERWEAR_WOMEN', section: 'UNDERWEAR', title: '🩲 여성 팬티 (월·목 일치 시 발주)', subtitle: '85~105 목표 2개 / 110 목표 1개' },
  { id: 'SLIPPER', section: 'SLIPPER', title: '🩴 삼선슬리퍼 (검정 · 월·목 일치 시 발주)', subtitle: '전 사이즈 목표 2개' },
];

// 단일 소스(SSOT): 상온 정기체크 대상 24종 (생수 5 즉시발주 + 팬티 13·삼선슬리퍼 6 월·목 교차검증)
export const MON_THU_CHECK_ITEMS: MonThuCheckItem[] = [
  // === 1. 생수 (5종 · 번들 기준 3/3/3/3/2 · 체크 즉시 발주) ===
  { barcode: '8808244101093', label: '삼다수 2L', fullName: '광동 삼다수 무라벨 2L', group: 'WATER', section: 'WATER', requireCrossCheck: false, targetCount: 3, unitMultiplier: 6, unitLabel: '번들', buttonMax: 4 },
  { barcode: '8808244101109', label: '삼다수 500ml', fullName: '광동 삼다수 무라벨 500ml', group: 'WATER', section: 'WATER', requireCrossCheck: false, targetCount: 3, unitMultiplier: 20, unitLabel: '번들', buttonMax: 4 },
  { barcode: '8801056049904', label: '아이시스 2L', fullName: '칠성 아이시스 2L(무라벨)', group: 'WATER', section: 'WATER', requireCrossCheck: false, targetCount: 3, unitMultiplier: 6, unitLabel: '번들', buttonMax: 4 },
  { barcode: '8801056049881', label: '아이시스 500ml', fullName: '칠성 아이시스 500ml(무라벨)', group: 'WATER', section: 'WATER', requireCrossCheck: false, targetCount: 3, unitMultiplier: 20, unitLabel: '번들', buttonMax: 4 },
  { barcode: '8801117070007', label: '제주용암수 500ml', fullName: '닥터유 제주용암수 530ml', group: 'WATER', section: 'WATER', requireCrossCheck: false, targetCount: 2, unitMultiplier: 20, unitLabel: '번들', buttonMax: 3 },

  // === 2. 팬티류 (13종 · 사이즈별 2개, 제일 큰 사이즈 1개 · 월·목 일치 시 발주) ===
  // 남성 삼각 (105만 운영)
  { barcode: '8809368801340', label: '105', fullName: '남성 삼각팬티 105', group: 'UNDERWEAR_BRIEF', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 1, unitMultiplier: 1, unitLabel: '개', buttonMax: 2 },

  // 남성 드로즈
  { barcode: '8809368801074', label: '95', fullName: '남성 드로즈팬티 95', group: 'UNDERWEAR_DRAWERS', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8809368801081', label: '100', fullName: '남성 드로즈팬티 100', group: 'UNDERWEAR_DRAWERS', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8809368801098', label: '105', fullName: '남성 드로즈팬티 105', group: 'UNDERWEAR_DRAWERS', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 1, unitMultiplier: 1, unitLabel: '개', buttonMax: 2 },

  // 남성 트렁크
  { barcode: '8809368801111', label: '95', fullName: '남성 트렁크팬티 95', group: 'UNDERWEAR_TRUNK', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8809368801128', label: '100', fullName: '남성 트렁크팬티 100', group: 'UNDERWEAR_TRUNK', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8809368801135', label: '105', fullName: '남성 트렁크팬티 105', group: 'UNDERWEAR_TRUNK', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 1, unitMultiplier: 1, unitLabel: '개', buttonMax: 2 },

  // 여성 팬티
  { barcode: '8809368801142', label: '85', fullName: '여성 삼각팬티 85', group: 'UNDERWEAR_WOMEN', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8809368801159', label: '90', fullName: '여성 삼각팬티 90', group: 'UNDERWEAR_WOMEN', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8809368801166', label: '95', fullName: '여성 삼각팬티 95', group: 'UNDERWEAR_WOMEN', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8809368801692', label: '100', fullName: '여성 삼각팬티 100', group: 'UNDERWEAR_WOMEN', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8809368801708', label: '105', fullName: '여성 삼각팬티 105', group: 'UNDERWEAR_WOMEN', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8809368801715', label: '110', fullName: '여성 삼각팬티 110', group: 'UNDERWEAR_WOMEN', section: 'UNDERWEAR', requireCrossCheck: true, targetCount: 1, unitMultiplier: 1, unitLabel: '개', buttonMax: 2 },

  // === 3. 삼선슬리퍼 (6종 · 사이즈별 2개 · 월·목 일치 시 발주) ===
  { barcode: '8806329332714', label: '230mm', fullName: '삼선슬리퍼 230mm', group: 'SLIPPER', section: 'SLIPPER', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8806329332752', label: '240mm', fullName: '삼선슬리퍼 240mm', group: 'SLIPPER', section: 'SLIPPER', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8806329332769', label: '250mm', fullName: '삼선슬리퍼 250mm', group: 'SLIPPER', section: 'SLIPPER', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8806329332776', label: '260mm', fullName: '삼선슬리퍼 260mm', group: 'SLIPPER', section: 'SLIPPER', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8806329332783', label: '270mm', fullName: '삼선슬리퍼 270mm', group: 'SLIPPER', section: 'SLIPPER', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
  { barcode: '8806329332790', label: '280mm', fullName: '삼선슬리퍼 280mm', group: 'SLIPPER', section: 'SLIPPER', requireCrossCheck: true, targetCount: 2, unitMultiplier: 1, unitLabel: '개', buttonMax: 3 },
];

export const MON_THU_CHECK_MAP: Record<string, MonThuCheckItem> = Object.fromEntries(
  MON_THU_CHECK_ITEMS.map((item) => [item.barcode, item])
);

export interface MonThuSnapshot {
  dateKey: string; // YYYY-MM-DD (오전 9시 KST 영업일 기준)
  dayOfWeek: number; // 0=일 ~ 6=토
  workerName: string;
  submittedAt: string;
  timestamp: number;
  waterRestockedConfirmed: boolean;
  counts: Record<string, number>; // barcode -> 체크 단위 수 (생수=번들, 팬티/슬리퍼=개)
}

export interface MonThuCheckState {
  weekKey: string; // 해당 주 월요일 YYYY-MM-DD
  monday?: MonThuSnapshot; // 1차 기록 (월요일~수요일)
  thursday?: MonThuSnapshot; // 2차 교차검증 기록 (목요일~일요일)
  updatedAt: number;
}

export interface MonThuCrossCheckRow {
  item: MonThuCheckItem;
  monCount: number | null;
  thuCount: number | null;
  status: 'CONFIRMED_ORDER' | 'MISMATCH_SHORTAGE' | 'SUFFICIENT' | 'INCOMPLETE';
  shortageUnits: number; // 부족 번들/개 수
  orderQty: number;      // 실제 유앤미 발주 낱개 수 (shortageUnits * unitMultiplier)
}

export interface MonThuCrossCheckResult {
  weekKey: string;
  hasMonday: boolean;
  hasThursday: boolean;
  confirmedOrders: MonThuCrossCheckRow[];   // 월 == 목 && 부족 -> 자동 발주 확정
  mismatchShortages: MonThuCrossCheckRow[]; // 월 != 목 && 부족 -> 보류 & 관리자 확인 필요
  sufficient: MonThuCrossCheckRow[];
  incomplete: MonThuCrossCheckRow[];
}

export const MON_THU_STORAGE_KEY = 'albagom_mon_thu_check_state_v1';

/**
 * 오전 9시 KST 영업일 기준 해당 주 월요일 날짜 키(YYYY-MM-DD) 반환
 * - 월(1)~일(0)이 하나의 주간 사이클로 묶임 (월요일 1차 -> 목요일 2차 교차검증)
 */
export function getWeekMondayKey(nowMs: number = Date.now()): string {
  const { year, month, day, dayOfWeek } = getBusinessDateParts(nowMs);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  utc.setUTCDate(utc.getUTCDate() + diffToMonday);
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 현재 영업일이 1차(월~수) 슬롯인지 2차(목~일) 슬롯인지 판별
 */
export function getMonThuSlotForDay(dayOfWeek: number): 'monday' | 'thursday' {
  // 월(1), 화(2), 수(3) -> 1차(월요일) 기록 / 목(4), 금(5), 토(6), 일(0) -> 2차(목요일) 교차검증
  return dayOfWeek >= 1 && dayOfWeek <= 3 ? 'monday' : 'thursday';
}

export function readLocalMonThuState(): MonThuCheckState | null {
  try {
    const raw = localStorage.getItem(MON_THU_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MonThuCheckState;
    if (!parsed || typeof parsed.weekKey !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeLocalMonThuState(state: MonThuCheckState): void {
  try {
    localStorage.setItem(MON_THU_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

/**
 * 즉시 발주 대상(생수 5종, requireCrossCheck=false) 계산
 * - 월·목 교차일치 대기 없이 체크 시점에 목표 번들 미만이면 즉시 발주 목록에 편성
 */
export interface ImmediateWaterOrderRow {
  item: MonThuCheckItem;
  currentCount: number;
  shortageUnits: number;
  orderQty: number;
}

/**
 * 통합 마스터(products) 기준 목표 체크 단위(생수=번들, 팬티/슬리퍼=개) 조회
 * - 점장님이 관리자 화면에서 목표 재고를 수정하면 월·목체크에도 즉시 동일 반영
 */
export function resolveMonThuTargetCount(
  item: MonThuCheckItem,
  products?: Product[]
): number {
  if (products && products.length > 0) {
    const master = products.find((p) => p.barcode === item.barcode);
    if (master && typeof master.targetStock === 'number' && master.targetStock > 0) {
      return Math.max(1, Math.round(master.targetStock / Math.max(1, item.unitMultiplier)));
    }
  }
  return item.targetCount;
}

export function evaluateImmediateWaterOrders(
  counts: Record<string, number>,
  products?: Product[]
): ImmediateWaterOrderRow[] {
  const orders: ImmediateWaterOrderRow[] = [];
  for (const item of MON_THU_CHECK_ITEMS) {
    if (item.requireCrossCheck) continue;
    const raw = counts[item.barcode];
    if (typeof raw !== 'number') continue;
    const targetCount = resolveMonThuTargetCount(item, products);
    if (raw < targetCount) {
      const shortageUnits = targetCount - raw;
      orders.push({
        item: { ...item, targetCount, buttonMax: targetCount + 1 },
        currentCount: raw,
        shortageUnits,
        orderQty: shortageUnits * item.unitMultiplier,
      });
    }
  }
  return orders;
}

/**
 * 엄격 일치 교차검증 (팬티 13종 + 삼선슬리퍼 6종, requireCrossCheck=true 전용):
 * - 직전 월요일(1차)과 목요일(2차) 수치가 **정확히 동일**하고 **목표 미만**일 때만 CONFIRMED_ORDER
 * - 월요일·목요일 수치가 다르면(예: 월 1 -> 목 0 또는 월 0 -> 목 1) 자동 발주에서 보류(MISMATCH_SHORTAGE)
 * - 생수(requireCrossCheck=false)는 evaluateImmediateWaterOrders()로 체크 즉시 발주 처리
 */
export function evaluateMonThuCrossCheck(
  state: MonThuCheckState | null,
  products?: Product[]
): MonThuCrossCheckResult {
  const weekKey = state?.weekKey || getWeekMondayKey();
  const hasMonday = Boolean(state?.monday);
  const hasThursday = Boolean(state?.thursday);

  const confirmedOrders: MonThuCrossCheckRow[] = [];
  const mismatchShortages: MonThuCrossCheckRow[] = [];
  const sufficient: MonThuCrossCheckRow[] = [];
  const incomplete: MonThuCrossCheckRow[] = [];

  for (const baseItem of MON_THU_CHECK_ITEMS) {
    if (!baseItem.requireCrossCheck) continue;
    const targetCount = resolveMonThuTargetCount(baseItem, products);
    const item: MonThuCheckItem = { ...baseItem, targetCount, buttonMax: targetCount + 1 };
    const monRaw = state?.monday?.counts?.[item.barcode];
    const thuRaw = state?.thursday?.counts?.[item.barcode];
    const monCount = typeof monRaw === 'number' ? monRaw : null;
    const thuCount = typeof thuRaw === 'number' ? thuRaw : null;

    if (monCount === null || thuCount === null) {
      incomplete.push({ item, monCount, thuCount, status: 'INCOMPLETE', shortageUnits: 0, orderQty: 0 });
      continue;
    }

    if (monCount === thuCount) {
      if (thuCount < item.targetCount) {
        const shortageUnits = item.targetCount - thuCount;
        confirmedOrders.push({
          item,
          monCount,
          thuCount,
          status: 'CONFIRMED_ORDER',
          shortageUnits,
          orderQty: shortageUnits * item.unitMultiplier,
        });
      } else {
        sufficient.push({ item, monCount, thuCount, status: 'SUFFICIENT', shortageUnits: 0, orderQty: 0 });
      }
    } else {
      if (monCount < item.targetCount || thuCount < item.targetCount) {
        const shortageUnits = Math.max(0, item.targetCount - thuCount);
        mismatchShortages.push({
          item,
          monCount,
          thuCount,
          status: 'MISMATCH_SHORTAGE',
          shortageUnits,
          orderQty: shortageUnits * item.unitMultiplier,
        });
      } else {
        sufficient.push({ item, monCount, thuCount, status: 'SUFFICIENT', shortageUnits: 0, orderQty: 0 });
      }
    }
  }

  return {
    weekKey,
    hasMonday,
    hasThursday,
    confirmedOrders,
    mismatchShortages,
    sufficient,
    incomplete,
  };
}
