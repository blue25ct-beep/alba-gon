export type WarehouseZoneId =
  | 'SHOT_1_LONG_LEFT'
  | 'SHOT_2_LONG_RIGHT'
  | 'SHOT_3_INNER_TOP'
  | 'SHOT_4_INNER_BOTTOM'
  | 'SHOT_5_DEAD_END'
  | 'SHOT_6_ENTRANCE_TOP'
  | 'SHOT_7_ENTRANCE_BOTTOM';

export type WarehouseAlertTag = 'NOT_DISPLAYED' | 'OVERSTOCK' | 'EXPIRY_SOON';

export interface OpenChecklistData {
  posSwitched: boolean;
  locksUnlocked: boolean;
  cashChecked: boolean;
  cashAmount?: number | null;
  note?: string;
}

export interface CloseChecklistData {
  cashAmount?: number | null;
  bankTransferAmount?: number | null;
  withdrawAmount?: number | null;
  cashSeparated: boolean;
  workerSwitched: boolean;
  barcodeReaderPlaced: boolean;
  note?: string;
}

export type AttendanceAuthMethod = 'NFC' | 'PIN_FALLBACK' | 'ADMIN_MANUAL' | 'NORMAL';

export interface ShiftAttendanceRecord {
  id: string;
  dateKey: string; // YYYY-MM-DD (KST)
  workerName: string;
  clockInAt: string; // ISO
  clockOutAt?: string; // ISO
  durationMinutes?: number;
  clockInNfcVerified?: boolean;
  clockOutNfcVerified?: boolean;
  clockInAuthMethod?: AttendanceAuthMethod;
  clockOutAuthMethod?: AttendanceAuthMethod;
  deleted?: boolean;
  openChecklist?: OpenChecklistData;
  closeChecklist?: CloseChecklistData;
  updatedAt: string;
}

export interface NfcAttendanceConfig {
  enabled: boolean; // true: 매장 카운터 NFC 스티커 태그 필수, false: 배송 중 임시 해제
  token: string;    // 스티커에 기록되는 비밀 인증 코드
  updatedAt: number;
}

export type EquipmentKey = 'openShowcase' | 'freezerA' | 'freezerB' | 'iceCream' | 'walkIn';

export interface EquipmentConfig {
  key: EquipmentKey;
  label: string;
  type: 'CHILLED' | 'FROZEN';
  minTemp: number;
  maxTemp: number;
  locationHint: string;
}

export const EQUIPMENT_LIST: EquipmentConfig[] = [
  {
    key: 'openShowcase',
    label: '오픈 쇼케이스',
    type: 'CHILLED',
    minTemp: 0,
    maxTemp: 10,
    locationHint: '기계 좌측 상단 온도계',
  },
  {
    key: 'freezerA',
    label: '수직 냉동고 A',
    type: 'FROZEN',
    minTemp: -30,
    maxTemp: -20,
    locationHint: '기계 하단 중앙 온도계',
  },
  {
    key: 'freezerB',
    label: '수직 냉동고 B',
    type: 'FROZEN',
    minTemp: -30,
    maxTemp: -20,
    locationHint: '기계 하단 중앙 온도계',
  },
  {
    key: 'iceCream',
    label: '아이스크림 냉동고',
    type: 'FROZEN',
    minTemp: -30,
    maxTemp: -20,
    locationHint: '수직 냉동고 맞은편 (비슷한 높이)',
  },
  {
    key: 'walkIn',
    label: '워크인 쿨러',
    type: 'CHILLED',
    minTemp: 0,
    maxTemp: 10,
    locationHint: '창고 안 워크인 출입문 위',
  },
];

export const TEMP_DIFF_ALERT_THRESHOLD = 5; // 직전 정상 기록 대비 ±5℃ 이상 차이 시 경고

export interface TempAnomaly {
  key: EquipmentKey;
  label: string;
  value: number;
  reason: string;
  prevValue?: number;
}

export interface TempLogEntry {
  id: string;
  dateKey: string; // YYYY-MM-DD (KST)
  checkedAt: string; // ISO
  workerName: string;
  readings: Partial<Record<EquipmentKey, number | null>>;
  unreadableKeys?: EquipmentKey[];
  anomalies?: TempAnomaly[];
  recheckDueAt?: string; // ISO (30분 뒤 재체크 예정)
  note?: string;
}

export interface WarehouseZoneConfig {
  id: WarehouseZoneId;
  stepNumber: number;
  shortLabel: string;
  title: string;
  orientation: 'PORTRAIT' | 'LANDSCAPE';
  standPosition: string;
  description: string;
}

export const WAREHOUSE_ZONES: WarehouseZoneConfig[] = [
  {
    id: 'SHOT_1_LONG_LEFT',
    stepNumber: 1,
    shortLabel: '긴 벽 · 왼쪽',
    title: '긴 벽 선반 · 왼쪽',
    orientation: 'PORTRAIT',
    standPosition: '창고 출입구 바로 앞',
    description: '출입구 바로 앞에서 정면 긴 벽 왼쪽 칸을 위아래로 한 번에 찍어주세요',
  },
  {
    id: 'SHOT_2_LONG_RIGHT',
    stepNumber: 2,
    shortLabel: '긴 벽 · 오른쪽',
    title: '긴 벽 선반 · 오른쪽',
    orientation: 'PORTRAIT',
    standPosition: 'ㄱ자 꺾이는 코너 (입구 왼쪽 선반 앞)',
    description: 'ㄱ자 꺾이는 코너에 서서 긴 벽 오른쪽 칸을 위아래로 찍어주세요',
  },
  {
    id: 'SHOT_3_INNER_TOP',
    stepNumber: 3,
    shortLabel: '안쪽 벽 · 상단',
    title: '안쪽 벽 선반 · 상단',
    orientation: 'LANDSCAPE',
    standPosition: 'ㄱ자 바깥쪽 모서리',
    description: '바깥쪽 모서리에 서서 안쪽 벽 선반 위쪽 절반을 가로로 찍어주세요',
  },
  {
    id: 'SHOT_4_INNER_BOTTOM',
    stepNumber: 4,
    shortLabel: '안쪽 벽 · 하단',
    title: '안쪽 벽 선반 · 하단',
    orientation: 'LANDSCAPE',
    standPosition: '같은 자리 (ㄱ자 바깥쪽 모서리)',
    description: '같은 자리에서 안쪽 벽 선반 아래쪽 절반을 가로로 찍어주세요',
  },
  {
    id: 'SHOT_5_DEAD_END',
    stepNumber: 5,
    shortLabel: '막다른 끝 벽',
    title: '막다른 끝 벽 선반',
    orientation: 'PORTRAIT',
    standPosition: '안쪽 좁은 통로 중앙',
    description: '안쪽 좁은 통로로 들어가 정면 막다른 끝 벽면을 위아래로 찍어주세요',
  },
  {
    id: 'SHOT_6_ENTRANCE_TOP',
    stepNumber: 6,
    shortLabel: '입구 왼쪽 · 상단',
    title: '출입구 왼쪽 선반 · 상단',
    orientation: 'LANDSCAPE',
    standPosition: '같은 자리 (안쪽 좁은 통로)',
    description: '안쪽 통로에서 출입구 쪽을 보며 왼쪽 선반 위쪽 절반을 가로로 찍어주세요',
  },
  {
    id: 'SHOT_7_ENTRANCE_BOTTOM',
    stepNumber: 7,
    shortLabel: '입구 왼쪽 · 하단',
    title: '출입구 왼쪽 선반 · 하단',
    orientation: 'LANDSCAPE',
    standPosition: '같은 자리 (찍고 바로 나오면 완료!)',
    description: '같은 자리에서 왼쪽 선반 아래쪽 절반을 가로로 찍어주세요',
  },
];

export interface WarehouseZoneSnapshot {
  zoneId: WarehouseZoneId;
  photos: string[]; // 압축 썸네일 (최대 4장)
  workerName: string;
  updatedAt: string; // ISO
  note?: string;
}

export interface WarehouseAlertItem {
  id: string;
  barcode?: string;
  productName: string;
  tag: WarehouseAlertTag;
  memo?: string;
  photoUrl?: string;
  workerName: string;
  createdAt: string; // ISO
  resolvedAt?: string; // ISO
}

export interface StoreOpsState {
  attendance: ShiftAttendanceRecord[];
  tempLogs: TempLogEntry[];
  warehouseSnapshots: Partial<Record<WarehouseZoneId, WarehouseZoneSnapshot>>;
  warehouseAlerts: WarehouseAlertItem[];
  nfcConfig?: NfcAttendanceConfig;
  photosClearedAt?: number;
  updatedAt: number;
}

const STORAGE_KEY = 'albagom_store_ops_v1';
const NFC_SESSION_KEY = 'albagom_nfc_session_v1';
export const NFC_SESSION_TTL_MS = 5 * 60 * 1000; // 태그 후 5분간 출퇴근 인증 유효

export function generateNfcToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 12; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `BL25-${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

export function buildNfcTagUrl(token: string): string {
  if (typeof window === 'undefined') return `?nfc=${encodeURIComponent(token)}`;
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}?nfc=${encodeURIComponent(token)}`;
}

export function saveNfcSessionToken(token: string): void {
  if (!token || typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(
      NFC_SESSION_KEY,
      JSON.stringify({ token: token.trim(), capturedAt: Date.now() })
    );
  } catch {}
}

/**
 * 아이폰/안드로이드 NFC URL 태그로 접속 시 ?nfc=... 파라미터를 세션에 저장하고
 * 주소창에서 인증 코드를 즉시 숨깁니다 (URL 복사·집에서 재사용 방지).
 */
export function captureNfcTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const token = url.searchParams.get('nfc');
    if (token && token.trim()) {
      const cleaned = token.trim();
      saveNfcSessionToken(cleaned);
      url.searchParams.delete('nfc');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, '', nextUrl);
      return cleaned;
    }
  } catch {}
  return null;
}

export function getValidNfcSession(
  requiredToken?: string,
  nowMs: number = Date.now()
): { verified: boolean; remainingSeconds: number } {
  if (!requiredToken || typeof window === 'undefined') {
    return { verified: false, remainingSeconds: 0 };
  }
  try {
    const raw = sessionStorage.getItem(NFC_SESSION_KEY);
    if (!raw) return { verified: false, remainingSeconds: 0 };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.token !== 'string' || typeof parsed.capturedAt !== 'number') {
      return { verified: false, remainingSeconds: 0 };
    }
    const elapsed = nowMs - parsed.capturedAt;
    if (parsed.token.trim() === requiredToken.trim() && elapsed >= 0 && elapsed < NFC_SESSION_TTL_MS) {
      return {
        verified: true,
        remainingSeconds: Math.max(1, Math.ceil((NFC_SESSION_TTL_MS - elapsed) / 1000)),
      };
    }
  } catch {}
  return { verified: false, remainingSeconds: 0 };
}

export function clearNfcSessionToken(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(NFC_SESSION_KEY);
  } catch {}
}

export function getEmptyStoreOpsState(): StoreOpsState {
  return {
    attendance: [],
    tempLogs: [],
    warehouseSnapshots: {},
    warehouseAlerts: [],
    nfcConfig: {
      enabled: true,
      token: '',
      updatedAt: 0,
    },
    photosClearedAt: 0,
    updatedAt: 0,
  };
}

export function readStoreOpsState(): StoreOpsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getEmptyStoreOpsState();
    const parsed = JSON.parse(raw);
    return {
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      tempLogs: Array.isArray(parsed.tempLogs) ? parsed.tempLogs : [],
      warehouseSnapshots: parsed.warehouseSnapshots && typeof parsed.warehouseSnapshots === 'object' ? parsed.warehouseSnapshots : {},
      warehouseAlerts: Array.isArray(parsed.warehouseAlerts) ? parsed.warehouseAlerts : [],
      nfcConfig:
        parsed.nfcConfig && typeof parsed.nfcConfig === 'object'
          ? {
              enabled:
                typeof parsed.nfcConfig.enabled === 'boolean' && parsed.nfcConfig.updatedAt > 0
                  ? parsed.nfcConfig.enabled
                  : true,
              token: typeof parsed.nfcConfig.token === 'string' ? parsed.nfcConfig.token : '',
              updatedAt: typeof parsed.nfcConfig.updatedAt === 'number' ? parsed.nfcConfig.updatedAt : 0,
            }
          : { enabled: true, token: '', updatedAt: 0 },
      photosClearedAt: typeof parsed.photosClearedAt === 'number' ? parsed.photosClearedAt : 0,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return getEmptyStoreOpsState();
  }
}

/**
 * MQTT(실시간 동기화)용 초경량 슬라이스:
 * PC 봇(store_ops_backup.json)에는 전체 기간을 영구 누적 보관하고,
 * 휴대폰 간 실시간 통신에는 최근 기록(출퇴근 45건 · 온도 45건 · 주의재고 60건)만 보내
 * 1년 이상 장기 운영 시에도 통신 용량(~15KB)이 커지지 않도록 보장합니다.
 */
export function trimStoreOpsForSync(state: StoreOpsState): StoreOpsState {
  return {
    attendance: [...state.attendance]
      .sort((a, b) => new Date(b.clockInAt).getTime() - new Date(a.clockInAt).getTime())
      .slice(0, 45),
    tempLogs: [...state.tempLogs]
      .sort((a, b) => new Date(b.checkedAt).getTime() - new Date(a.checkedAt).getTime())
      .slice(0, 45),
    warehouseSnapshots: {},
    warehouseAlerts: [...state.warehouseAlerts]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 60),
    nfcConfig: state.nfcConfig || { enabled: true, token: '', updatedAt: 0 },
    photosClearedAt: state.photosClearedAt || 0,
    updatedAt: state.updatedAt || Date.now(),
  };
}

export function writeStoreOpsState(state: StoreOpsState): void {
  const trimmed: StoreOpsState = {
    attendance: [...state.attendance]
      .sort((a, b) => new Date(b.clockInAt).getTime() - new Date(a.clockInAt).getTime())
      .slice(0, 120),
    tempLogs: [...state.tempLogs]
      .sort((a, b) => new Date(b.checkedAt).getTime() - new Date(a.checkedAt).getTime())
      .slice(0, 120),
    warehouseSnapshots: state.warehouseSnapshots || {},
    warehouseAlerts: [...state.warehouseAlerts]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 80),
    nfcConfig: state.nfcConfig || { enabled: true, token: '', updatedAt: 0 },
    photosClearedAt: state.photosClearedAt || 0,
    updatedAt: state.updatedAt || Date.now(),
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch (e) {
    // 브라우저 저장공간(5MB) 만석 시 창고 사진 캐시만 비우고 출퇴근·온도·NFC 기록을 최우선 보호 저장
    try {
      const textOnly: StoreOpsState = {
        ...trimmed,
        warehouseSnapshots: {},
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(textOnly));
      console.warn('[StoreOps] 저장공간 부족으로 창고 사진 캐시를 비우고 출퇴근·온도 기록을 안전하게 저장했습니다.');
    } catch (fallbackErr) {
      console.error('[StoreOps] localStorage save error:', fallbackErr);
    }
  }
}

export function mergeStoreOpsStates(local: StoreOpsState, remote: StoreOpsState): StoreOpsState {
  const attMap = new Map<string, ShiftAttendanceRecord>();
  local.attendance.forEach((r) => attMap.set(r.id, r));
  remote.attendance.forEach((r) => {
    const ex = attMap.get(r.id);
    if (!ex || new Date(r.updatedAt).getTime() >= new Date(ex.updatedAt).getTime()) {
      attMap.set(r.id, r);
    }
  });

  const tempMap = new Map<string, TempLogEntry>();
  local.tempLogs.forEach((t) => tempMap.set(t.id, t));
  remote.tempLogs.forEach((t) => {
    const ex = tempMap.get(t.id);
    if (!ex || new Date(t.checkedAt).getTime() >= new Date(ex.checkedAt).getTime()) {
      tempMap.set(t.id, t);
    }
  });

  const photosClearedAt = Math.max(local.photosClearedAt || 0, remote.photosClearedAt || 0);

  const snapMerged: Partial<Record<WarehouseZoneId, WarehouseZoneSnapshot>> = {
    ...local.warehouseSnapshots,
  };
  (Object.keys(remote.warehouseSnapshots || {}) as WarehouseZoneId[]).forEach((zId) => {
    const rSnap = remote.warehouseSnapshots[zId];
    const lSnap = snapMerged[zId];
    if (rSnap && (!lSnap || new Date(rSnap.updatedAt).getTime() >= new Date(lSnap.updatedAt).getTime())) {
      snapMerged[zId] = rSnap;
    }
  });
  if (photosClearedAt > 0) {
    (Object.keys(snapMerged) as WarehouseZoneId[]).forEach((zId) => {
      const snap = snapMerged[zId];
      const snapTs = snap ? new Date(snap.updatedAt || 0).getTime() : 0;
      if (!snap || Number.isNaN(snapTs) || snapTs <= photosClearedAt) {
        delete snapMerged[zId];
      }
    });
  }

  const alertMap = new Map<string, WarehouseAlertItem>();
  local.warehouseAlerts.forEach((a) => alertMap.set(a.id, a));
  remote.warehouseAlerts.forEach((a) => {
    const ex = alertMap.get(a.id);
    if (!ex) {
      alertMap.set(a.id, a);
    } else if (a.resolvedAt && !ex.resolvedAt) {
      alertMap.set(a.id, a);
    }
  });

  const localNfc = local.nfcConfig;
  const remoteNfc = remote.nfcConfig;
  let mergedNfc = localNfc || { enabled: true, token: '', updatedAt: 0 };
  if (remoteNfc && (remoteNfc.updatedAt || 0) >= (mergedNfc.updatedAt || 0)) {
    mergedNfc = remoteNfc;
  }

  return {
    attendance: Array.from(attMap.values()).sort(
      (a, b) => new Date(b.clockInAt).getTime() - new Date(a.clockInAt).getTime()
    ),
    tempLogs: Array.from(tempMap.values()).sort(
      (a, b) => new Date(b.checkedAt).getTime() - new Date(a.checkedAt).getTime()
    ),
    warehouseSnapshots: snapMerged,
    warehouseAlerts: Array.from(alertMap.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    ),
    nfcConfig: mergedNfc,
    photosClearedAt,
    updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0),
  };
}

export function getLatestValidReading(
  tempLogs: TempLogEntry[],
  key: EquipmentKey
): number | undefined {
  const sorted = [...tempLogs].sort(
    (a, b) => new Date(b.checkedAt).getTime() - new Date(a.checkedAt).getTime()
  );
  for (const log of sorted) {
    const val = log.readings?.[key];
    if (typeof val === 'number' && !Number.isNaN(val)) {
      return val;
    }
  }
  return undefined;
}

export function evaluateTempAnomalies(
  readings: Partial<Record<EquipmentKey, number | null>>,
  previousLogs: TempLogEntry[]
): TempAnomaly[] {
  const anomalies: TempAnomaly[] = [];
  for (const eq of EQUIPMENT_LIST) {
    const val = readings[eq.key];
    if (typeof val !== 'number' || Number.isNaN(val)) continue;
    const prev = getLatestValidReading(previousLogs, eq.key);
    const reasons: string[] = [];

    if (val < eq.minTemp || val > eq.maxTemp) {
      reasons.push(`적정 범위(${eq.minTemp}~${eq.maxTemp}℃) 이탈`);
    }
    if (prev !== undefined && Math.abs(val - prev) >= TEMP_DIFF_ALERT_THRESHOLD) {
      reasons.push(`직전(${prev}℃) 대비 ${val > prev ? '+' : ''}${(val - prev).toFixed(1)}℃ 급변`);
    }

    if (reasons.length > 0) {
      anomalies.push({
        key: eq.key,
        label: eq.label,
        value: val,
        reason: reasons.join(' · '),
        prevValue: prev,
      });
    }
  }
  return anomalies;
}
