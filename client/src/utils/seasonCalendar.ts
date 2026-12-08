// ============================================================================
// 대한민국 법정 공휴일·대체공휴일(2026~2028) 기반 자동 계절(12·1·2월) & 긴 연휴 감지 유틸
// - 수동 스위치 없이 KST 날짜만으로 12~2월 겨울 비수기 및 3일 이상 연속 연휴를 자동 판정
// ============================================================================

export type SeasonMode = 'HOLIDAY_BOOST' | 'WINTER' | 'NORMAL';

export interface HolidayBlockInfo {
  name: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  days: number;      // 연속 휴일 일수 (3일 이상)
}

export interface SeasonOrderContext {
  mode: SeasonMode;
  isWinter: boolean;
  isLongHolidayPrep: boolean;
  holidayInfo: HolidayBlockInfo | null;
  badgeText: string | null;
  todayKst: string;
  month: number;
  dayOfWeek: number; // 0=일 ~ 6=토 (오전 6시 영업일 기준)
}

// 2026~2028년 대한민국 법정 공휴일 및 대체공휴일 (YYYY-MM-DD -> 명칭)
const KR_PUBLIC_HOLIDAYS: Record<string, string> = {
  // === 2026년 ===
  '2026-01-01': '신정',
  '2026-02-16': '설날',
  '2026-02-17': '설날',
  '2026-02-18': '설날',
  '2026-03-01': '삼일절',
  '2026-03-02': '삼일절 대체공휴일',
  '2026-05-01': '근로자의날',
  '2026-05-05': '어린이날',
  '2026-05-24': '부처님오신날',
  '2026-05-25': '부처님오신날 대체공휴일',
  '2026-06-03': '지방선거',
  '2026-06-06': '현충일',
  '2026-08-15': '광복절',
  '2026-08-17': '광복절 대체공휴일',
  '2026-09-24': '추석',
  '2026-09-25': '추석',
  '2026-09-26': '추석',
  '2026-10-03': '개천절',
  '2026-10-05': '개천절 대체공휴일',
  '2026-10-09': '한글날',
  '2026-12-25': '크리스마스',

  // === 2027년 ===
  '2027-01-01': '신정',
  '2027-02-06': '설날',
  '2027-02-07': '설날',
  '2027-02-08': '설날',
  '2027-02-09': '설날 대체공휴일',
  '2027-03-01': '삼일절',
  '2027-05-01': '근로자의날',
  '2027-05-03': '근로자의날 대체공휴일',
  '2027-05-05': '어린이날',
  '2027-05-13': '부처님오신날',
  '2027-06-06': '현충일',
  '2027-07-17': '제헌절',
  '2027-07-19': '제헌절 대체공휴일',
  '2027-08-15': '광복절',
  '2027-08-16': '광복절 대체공휴일',
  '2027-09-14': '추석',
  '2027-09-15': '추석',
  '2027-09-16': '추석',
  '2027-10-03': '개천절',
  '2027-10-04': '개천절 대체공휴일',
  '2027-10-09': '한글날',
  '2027-10-11': '한글날 대체공휴일',
  '2027-12-25': '크리스마스',
  '2027-12-27': '크리스마스 대체공휴일',

  // === 2028년 ===
  '2028-01-01': '신정',
  '2028-01-26': '설날',
  '2028-01-27': '설날',
  '2028-01-28': '설날',
  '2028-03-01': '삼일절',
  '2028-05-01': '근로자의날',
  '2028-05-02': '부처님오신날',
  '2028-05-05': '어린이날',
  '2028-06-06': '현충일',
  '2028-07-17': '제헌절',
  '2028-08-15': '광복절',
  '2028-10-02': '추석',
  '2028-10-03': '추석·개천절',
  '2028-10-04': '추석',
  '2028-10-05': '추석 대체공휴일',
  '2028-10-09': '한글날',
  '2028-12-25': '크리스마스',
};

function formatDateKeyUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysUtc(baseDate: Date, offset: number): Date {
  return new Date(baseDate.getTime() + offset * 86400000);
}

function isRestDayUtc(d: Date): boolean {
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return true;
  return Boolean(KR_PUBLIC_HOLIDAYS[formatDateKeyUtc(d)]);
}

function findLongHolidayBlockAt(dateUtc: Date): HolidayBlockInfo | null {
  if (!isRestDayUtc(dateUtc)) return null;

  let start = dateUtc;
  while (isRestDayUtc(addDaysUtc(start, -1))) {
    start = addDaysUtc(start, -1);
  }
  let end = dateUtc;
  while (isRestDayUtc(addDaysUtc(end, 1))) {
    end = addDaysUtc(end, 1);
  }

  const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  if (days < 3) return null;

  // 블록 안의 공휴일 명칭 추출
  let name = '연휴';
  for (let i = 0; i < days; i++) {
    const key = formatDateKeyUtc(addDaysUtc(start, i));
    if (KR_PUBLIC_HOLIDAYS[key]) {
      name = KR_PUBLIC_HOLIDAYS[key].replace(/\s*대체공휴일$/, '');
      break;
    }
  }

  return {
    name,
    startDate: formatDateKeyUtc(start),
    endDate: formatDateKeyUtc(end),
    days,
  };
}

/**
 * 현재 시각(기본 Date.now()) 기준 영업일(오전 6시 KST 경계)의 시즌 및 긴 연휴 자동 판정
 * - 3일 이상 연속 휴일이 오늘(연휴 첫날) ~ 2일 뒤에 시작되면 HOLIDAY_BOOST 자동 발동
 * - 그 외 12·1·2월이면 WINTER 자동 적용
 * - 3~11월은 NORMAL 적용
 */
export function getSeasonOrderContext(nowMs: number = Date.now()): SeasonOrderContext {
  // 오전 6시 KST 기준 영업일 날짜 (UTC + 3h)
  const bizShifted = new Date(nowMs + 3 * 3600 * 1000);
  const y = bizShifted.getUTCFullYear();
  const m = bizShifted.getUTCMonth() + 1;
  const d = bizShifted.getUTCDate();
  const dayOfWeek = bizShifted.getUTCDay();
  const todayUtc = new Date(Date.UTC(y, m - 1, d));
  const todayKst = formatDateKeyUtc(todayUtc);
  const isWinter = m === 12 || m === 1 || m === 2;

  // 연휴 시작 D-2, D-1, 또는 연휴 첫날(D0) 체크 (연휴 마지막 날에는 과발주 방지 위해 해제)
  let holidayInfo: HolidayBlockInfo | null = null;
  for (const offset of [0, 1, 2]) {
    const candidate = addDaysUtc(todayUtc, offset);
    const block = findLongHolidayBlockAt(candidate);
    if (block) {
      // 오늘이 연휴 시작일 2일 전 ~ 연휴 시작일(또는 4일 이상 연휴는 2일차까지)인지 확인
      const startMs = Date.parse(block.startDate + 'T00:00:00Z');
      const diffFromStart = Math.round((todayUtc.getTime() - startMs) / 86400000);
      const maxActiveDay = block.days >= 4 ? 1 : 0;
      if (diffFromStart >= -2 && diffFromStart <= maxActiveDay) {
        holidayInfo = block;
        break;
      }
    }
  }

  if (holidayInfo) {
    const sShort = holidayInfo.startDate.slice(5).replace('-', '/');
    const eShort = holidayInfo.endDate.slice(5).replace('-', '/');
    return {
      mode: 'HOLIDAY_BOOST',
      isWinter,
      isLongHolidayPrep: true,
      holidayInfo,
      badgeText: `🎉 ${holidayInfo.name} ${holidayInfo.days}일 연휴 대비 자동 증량 (${sShort}~${eShort})`,
      todayKst,
      month: m,
      dayOfWeek,
    };
  }

  if (isWinter) {
    return {
      mode: 'WINTER',
      isWinter: true,
      isLongHolidayPrep: false,
      holidayInfo: null,
      badgeText: '❄️ 겨울 비수기 자동 적용 중 (12~2월)',
      todayKst,
      month: m,
      dayOfWeek,
    };
  }

  return {
    mode: 'NORMAL',
    isWinter: false,
    isLongHolidayPrep: false,
    holidayInfo: null,
    badgeText: null,
    todayKst,
    month: m,
    dayOfWeek,
  };
}
