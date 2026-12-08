// ============================================================================
// 대한민국 법정 공휴일·대체공휴일(2026~2028) 기반 자동 계절(12·1·2월) & 긴 연휴 감지 유틸
// - 수동 스위치 없이 KST 날짜만으로 12~2월 겨울 비수기 및 3일 이상 연속 연휴를 자동 판정
// ============================================================================

export type SeasonMode = 'HOLIDAY_BOOST' | 'WINTER' | 'NORMAL';
export type CalendarCoverageStatus = 'OK' | 'EXPIRING_SOON' | 'EXPIRED';

export const HOLIDAY_CALENDAR_MAX_YEAR = 2028;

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
  year: number;
  month: number;
  dayOfWeek: number; // 0=일 ~ 6=토 (오전 6시 영업일 기준)
  calendarStatus: CalendarCoverageStatus;
  calendarNoticeText: string | null;
}

export interface SeasonTransitionAlert {
  alertKey: string;
  kind: 'UPCOMING_CHANGE' | 'ACTIVE_CHANGE' | 'CALENDAR_EXPIRY';
  title: string;
  message: string;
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

  const calendarStatus: CalendarCoverageStatus =
    y > HOLIDAY_CALENDAR_MAX_YEAR
      ? 'EXPIRED'
      : y === HOLIDAY_CALENDAR_MAX_YEAR && m >= 11
        ? 'EXPIRING_SOON'
        : 'OK';

  const calendarNoticeText =
    calendarStatus === 'EXPIRED'
      ? `⚠️ ${y}년 공휴일 달력 미등록 (긴 연휴 자동 증량 미작동 · ${HOLIDAY_CALENDAR_MAX_YEAR}년까지 지원)`
      : calendarStatus === 'EXPIRING_SOON'
        ? `⚠️ 공휴일 달력이 ${HOLIDAY_CALENDAR_MAX_YEAR}년 말 만료 예정 (${HOLIDAY_CALENDAR_MAX_YEAR + 1}년 갱신 필요)`
        : null;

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
      year: y,
      month: m,
      dayOfWeek,
      calendarStatus,
      calendarNoticeText,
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
      year: y,
      month: m,
      dayOfWeek,
      calendarStatus,
      calendarNoticeText,
    };
  }

  return {
    mode: 'NORMAL',
    isWinter: false,
    isLongHolidayPrep: false,
    holidayInfo: null,
    badgeText: null,
    todayKst,
    year: y,
    month: m,
    dayOfWeek,
    calendarStatus,
    calendarNoticeText,
  };
}

/**
 * 발주 패턴 변경 사전 예고(D-1) / 변경 당일 확정 / 공휴일 달력 만료·미반영 시점 감지
 * - 반환된 alertKey 기준으로 중복 전송 방지 처리 후 디스코드 발송
 */
export function getSeasonTransitionAlerts(nowMs: number = Date.now()): SeasonTransitionAlert[] {
  const alerts: SeasonTransitionAlert[] = [];
  const todayCtx = getSeasonOrderContext(nowMs);
  const tomorrowCtx = getSeasonOrderContext(nowMs + 86400000);
  const yesterdayCtx = getSeasonOrderContext(nowMs - 86400000);

  // 1) 내일(D-1) 발주 패턴이 바뀌는 경우 사전 예고
  if (todayCtx.mode !== tomorrowCtx.mode) {
    if (tomorrowCtx.mode === 'HOLIDAY_BOOST' && tomorrowCtx.holidayInfo) {
      const h = tomorrowCtx.holidayInfo;
      const sShort = h.startDate.slice(5).replace('-', '/');
      const eShort = h.endDate.slice(5).replace('-', '/');
      const kimbapDesc = h.days >= 4 ? '6종 8개 (인기 2종×2)' : '6종 6개';
      alerts.push({
        alertKey: `upcoming-holiday-${h.startDate}`,
        kind: 'UPCOMING_CHANGE',
        title: `${h.name} 연휴 증량 예고`,
        message:
          `📣 **[발주 패턴 변경 예고 · 긴 연휴 자동 증량]**\n` +
          `내일(${tomorrowCtx.todayKst})부터 **${h.name} ${h.days}일 연휴(${sShort}~${eShort})** 대비 자동 증량이 적용됩니다.\n` +
          `• **삼각김밥**: **${kimbapDesc}** (금요일 저온 휴무 제외)\n` +
          `• **저온 핵심 15종**(감동란·훈제대란·바나나맛우유 등): 연휴 대비 목표재고 자동 상향\n` +
          `• 연휴 후반부에는 과발주 방지를 위해 자동 해제됩니다.`,
      });
    } else if (tomorrowCtx.mode === 'WINTER' && todayCtx.mode === 'NORMAL') {
      alerts.push({
        alertKey: `upcoming-winter-${tomorrowCtx.todayKst}`,
        kind: 'UPCOMING_CHANGE',
        title: '겨울 비수기 자동 감량 예고',
        message:
          `📣 **[발주 패턴 변경 예고 · 겨울 비수기 자동 감량]**\n` +
          `내일(${tomorrowCtx.todayKst})부터 **12~2월 겨울 비수기 자동 감량** 모드로 전환됩니다.\n` +
          `• **삼각김밥**: 평일 3종 → **2종**, 목요일 6종 → **4종**\n` +
          `• **저온 핵심 15종**(각얼음 제외): 겨울 목표재고로 자동 하향`,
      });
    } else if (tomorrowCtx.mode === 'NORMAL' && todayCtx.mode === 'WINTER') {
      alerts.push({
        alertKey: `upcoming-normal-${tomorrowCtx.todayKst}`,
        kind: 'UPCOMING_CHANGE',
        title: '평상시 발주 모드 복귀 예고',
        message:
          `📣 **[발주 패턴 변경 예고 · 평상시(3~11월) 복귀]**\n` +
          `내일(${tomorrowCtx.todayKst})부터 겨울 비수기가 종료되어 **평상시 발주 기준**으로 자동 복귀합니다.\n` +
          `• **삼각김밥**: 평일 **3종**, 목요일 **6종**\n` +
          `• **저온 핵심 15종**: 기본 목표재고로 자동 복원`,
      });
    } else if (todayCtx.mode === 'HOLIDAY_BOOST' && todayCtx.holidayInfo) {
      const nextLabel = tomorrowCtx.mode === 'WINTER' ? '❄️ 겨울 비수기(12~2월)' : '📦 평상시(3~11월)';
      alerts.push({
        alertKey: `upcoming-holiday-end-${todayCtx.holidayInfo.startDate}`,
        kind: 'UPCOMING_CHANGE',
        title: `${todayCtx.holidayInfo.name} 연휴 증량 종료 예고`,
        message:
          `📣 **[발주 패턴 변경 예고 · 연휴 증량 종료]**\n` +
          `내일(${tomorrowCtx.todayKst})부터 **${todayCtx.holidayInfo.name} 연휴 자동 증량**이 종료되고 **${nextLabel}** 발주 패턴으로 자동 복귀합니다.`,
      });
    }
  }

  // 2) 오늘(당일) 발주 패턴이 새로 전환된 경우 확정 안내
  if (yesterdayCtx.mode !== todayCtx.mode) {
    if (todayCtx.mode === 'HOLIDAY_BOOST' && todayCtx.holidayInfo) {
      const h = todayCtx.holidayInfo;
      const sShort = h.startDate.slice(5).replace('-', '/');
      const eShort = h.endDate.slice(5).replace('-', '/');
      const kimbapDesc = h.days >= 4 ? '6종 8개 (인기 2종×2)' : '6종 6개';
      alerts.push({
        alertKey: `active-holiday-${h.startDate}`,
        kind: 'ACTIVE_CHANGE',
        title: `${h.name} 연휴 증량 시작`,
        message:
          `🎉 **[발주 패턴 전환 완료 · ${h.name} ${h.days}일 연휴 자동 증량]**\n` +
          `오늘(${todayCtx.todayKst})부터 **${h.name} 연휴(${sShort}~${eShort})** 대비 증량 발주가 적용 중입니다.\n` +
          `• 삼각김밥: **${kimbapDesc}** / 저온 핵심 15종 목표재고 상향 반영`,
      });
    } else if (todayCtx.mode === 'WINTER' && yesterdayCtx.mode === 'NORMAL') {
      alerts.push({
        alertKey: `active-winter-${todayCtx.todayKst}`,
        kind: 'ACTIVE_CHANGE',
        title: '겨울 비수기 감량 시작',
        message:
          `❄️ **[발주 패턴 전환 완료 · 겨울 비수기(12~2월)]**\n` +
          `오늘(${todayCtx.todayKst})부터 삼각김밥(평일 2종/목요일 4종) 및 저온 핵심 15종 겨울 감량 기준이 자동 적용됩니다.`,
      });
    } else if (todayCtx.mode === 'NORMAL' && yesterdayCtx.mode === 'WINTER') {
      alerts.push({
        alertKey: `active-normal-${todayCtx.todayKst}`,
        kind: 'ACTIVE_CHANGE',
        title: '평상시 발주 모드 복귀',
        message:
          `🌸 **[발주 패턴 전환 완료 · 평상시(3~11월) 복귀]**\n` +
          `오늘(${todayCtx.todayKst})부터 삼각김밥(평일 3종/목요일 6종) 및 저온 기본 목표재고로 자동 복귀되었습니다.`,
      });
    } else if (yesterdayCtx.mode === 'HOLIDAY_BOOST' && yesterdayCtx.holidayInfo) {
      const curLabel = todayCtx.mode === 'WINTER' ? '❄️ 겨울 비수기(12~2월)' : '📦 평상시(3~11월)';
      alerts.push({
        alertKey: `active-holiday-end-${yesterdayCtx.holidayInfo.startDate}`,
        kind: 'ACTIVE_CHANGE',
        title: `${yesterdayCtx.holidayInfo.name} 연휴 증량 해제`,
        message:
          `✅ **[발주 패턴 복귀 완료]**\n` +
          `오늘(${todayCtx.todayKst})부터 **${yesterdayCtx.holidayInfo.name} 연휴 자동 증량**이 해제되어 **${curLabel}** 패턴으로 복귀되었습니다.`,
      });
    }
  }

  // 3) 공휴일 달력 만료 사전 예고 (2028년 11~12월, 월 1회) & 미반영 시점 경고 (2029년~, 매월 1회)
  const ym = `${todayCtx.year}-${String(todayCtx.month).padStart(2, '0')}`;
  if (todayCtx.calendarStatus === 'EXPIRING_SOON') {
    alerts.push({
      alertKey: `calendar-expiry-warn-${ym}`,
      kind: 'CALENDAR_EXPIRY',
      title: '공휴일 달력 만료 임박',
      message:
        `⚠️ **[공휴일 달력 갱신 사전 알림]**\n` +
        `현재 긴 연휴 자동 감지 달력은 **${HOLIDAY_CALENDAR_MAX_YEAR}년**까지만 반영되어 있습니다.\n` +
        `${HOLIDAY_CALENDAR_MAX_YEAR + 1}년에도 설날·추석·대체공휴일 자동 증량이 이어지도록 연말 전에 공휴일 데이터 업데이트를 요청해 주세요.`,
    });
  } else if (todayCtx.calendarStatus === 'EXPIRED') {
    alerts.push({
      alertKey: `calendar-expired-${ym}`,
      kind: 'CALENDAR_EXPIRY',
      title: '공휴일 달력 미반영 경고',
      message:
        `🚨 **[긴 연휴 자동 증량 미반영 알림 (${todayCtx.year}년)]**\n` +
        `현재 공휴일 달력은 **${HOLIDAY_CALENDAR_MAX_YEAR}년**까지만 등록되어 있어, **${todayCtx.year}년 3일 이상 긴 연휴 자동 증량이 반영되지 않습니다!**\n` +
        `• (참고) 12~2월 겨울 비수기 감량은 매년 자동으로 정상 작동합니다.\n` +
        `👉 \`seasonCalendar.ts\`에 ${todayCtx.year}년 대한민국 법정 공휴일·대체공휴일 업데이트가 필요합니다.`,
    });
  }

  return alerts;
}
