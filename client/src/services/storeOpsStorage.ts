export type WarehouseZoneId = 'SHELF_A_SHORT' | 'SHELF_B_LONG' | 'FLOOR_BOX' | 'WALKIN_INSIDE';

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

export interface ShiftAttendanceRecord {
  id: string;
  dateKey: string; // YYYY-MM-DD (KST)
  workerName: string;
  clockInAt: string; // ISO
  clockOutAt?: string; // ISO
  durationMinutes?: number;
  openChecklist?: OpenChecklistData;
  closeChecklist?: CloseChecklistData;
  updatedAt: string;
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
  shortLabel: string;
  title: string;
  description: string;
}

export const WAREHOUSE_ZONES: WarehouseZoneConfig[] = [
  {
    id: 'SHELF_A_SHORT',
    shortLabel: 'ㄱ자 선반 A',
    title: 'ㄱ자 선반 A (입구 · 짧은쪽)',
    description: '좁은 통로이므로 상단 → 중단 → 하단 2~3장 나눠 촬영하세요',
  },
  {
    id: 'SHELF_B_LONG',
    shortLabel: 'ㄱ자 선반 B',
    title: 'ㄱ자 선반 B (안쪽 · 긴쪽)',
    description: '선반이 길고 높으므로 좌/우·상/하 2~4장 나눠 촬영하세요',
  },
  {
    id: 'FLOOR_BOX',
    shortLabel: '바닥 · 박스',
    title: '바닥 · 생수 · 박스 구역',
    description: '생수 번들, 입고 박스, 바닥 적재 재고 상태 촬영',
  },
  {
    id: 'WALKIN_INSIDE',
    shortLabel: '워크인 내부',
    title: '워크인 쿨러 내부 (음료 · 주류)',
    description: '음료/주류 재고 박스 및 내부 선반 상태 촬영',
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
  updatedAt: number;
}

const STORAGE_KEY = 'albagom_store_ops_v1';

export function getEmptyStoreOpsState(): StoreOpsState {
  return {
    attendance: [],
    tempLogs: [],
    warehouseSnapshots: {},
    warehouseAlerts: [],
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
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return getEmptyStoreOpsState();
  }
}

export function writeStoreOpsState(state: StoreOpsState): void {
  try {
    // MQTT/localStorage 용량 관리를 위해 최근 120건 출퇴근, 120건 온도, 80건 창고알림 보관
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
      updatedAt: state.updatedAt || Date.now(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch (e) {
    console.error('[StoreOps] localStorage save error:', e);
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
