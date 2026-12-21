/**
 * 알바곤 공통 영업일 계산 유틸 (단일 소스 · 오전 9시 KST 경계)
 * - 자정~오전 9시 전(00:00~08:59 KST)은 전날 영업일로 간주 (KST +9h - 9h = UTC + 0h)
 * - 모든 실사 목록, 임시저장, 발주 시작 알림, D+1 전날 판정, 삼각김밥 요일/시즌 계산이
 *   이 단일 유틸을 공유하여 자정~아침 발주 전 불일치를 원천 차단합니다.
 */

export const BUSINESS_DAY_OFFSET_MS = 0; // KST(+9h) - 9h = UTC + 0h (오전 9시 KST 경계)

export interface BusinessDateParts {
  year: number;
  month: number; // 1~12
  day: number; // 1~31
  dayOfWeek: number; // 0=일 ~ 6=토
  dateKey: string; // YYYY-MM-DD
}

export function getBusinessDateParts(nowMs: number = Date.now()): BusinessDateParts {
  const shifted = new Date(nowMs + BUSINESS_DAY_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const dayOfWeek = shifted.getUTCDay();
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, dayOfWeek, dateKey };
}

export function getBusinessDateKey(nowMs: number = Date.now()): string {
  return getBusinessDateParts(nowMs).dateKey;
}

export function getBusinessDayOfWeek(nowMs: number = Date.now()): number {
  return getBusinessDateParts(nowMs).dayOfWeek;
}

export function getYesterdayBusinessDateParts(nowMs: number = Date.now()): BusinessDateParts {
  return getBusinessDateParts(nowMs - 86400000);
}
