import React, { useMemo, useState } from 'react';
import {
  Clock,
  Thermometer,
  Package,
  Download,
  Printer,
  Check,
  AlertTriangle,
  X,
  ShieldCheck,
  Copy,
  RefreshCw,
  Smartphone,
  Trash2,
  Plus,
  Pencil,
} from 'lucide-react';
import {
  EQUIPMENT_LIST,
  ShiftAttendanceRecord,
  StoreOpsState,
  WAREHOUSE_ZONES,
  WarehouseAlertTag,
  buildNfcTagUrl,
  generateNfcToken,
} from '../services/storeOpsStorage';
import { cloudSyncService } from '../services/cloudSyncService';
import { storageService } from '../services/storage';
import { getKstDateKey } from '../utils/discordFormat';

interface AdminStoreOpsPanelProps {
  storeOps: StoreOpsState;
  onUpdateStoreOps: (next: StoreOpsState) => void;
}

const TAG_LABELS: Record<WarehouseAlertTag, { label: string; cls: string }> = {
  NOT_DISPLAYED: { label: '🚫 매대 미진열', cls: 'bg-rose-100 text-rose-800' },
  OVERSTOCK: { label: '📦 과다 재고', cls: 'bg-amber-100 text-amber-800' },
  EXPIRY_SOON: { label: '⏳ 기한 임박', cls: 'bg-purple-100 text-purple-800' },
};

function formatTimeKst(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mm = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatDuration(mins?: number): string {
  if (mins === undefined || mins < 0) return '-';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}시간 ${m}분` : `${m}분`;
}

function getKoreanDayOfWeek(dateKey: string): string {
  try {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
    return ['일', '월', '화', '수', '목', '금', '토'][dt.getUTCDay()] || '';
  } catch {
    return '';
  }
}

export const AdminStoreOpsPanel: React.FC<AdminStoreOpsPanelProps> = ({
  storeOps,
  onUpdateStoreOps,
}) => {
  const [subTab, setSubTab] = useState<'ATTENDANCE' | 'TEMP' | 'WAREHOUSE'>('WAREHOUSE');
  const [selectedMonth, setSelectedMonth] = useState(() => getKstDateKey().slice(0, 7));
  const [zoomPhoto, setZoomPhoto] = useState<{ src: string; title: string } | null>(null);
  const [nfcNotice, setNfcNotice] = useState<string>('');
  const [isWritingNfc, setIsWritingNfc] = useState<boolean>(false);

  // 관리자 출퇴근 수동 추가/수정 모달 상태
  const [attModalOpen, setAttModalOpen] = useState<boolean>(false);
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [formWorkerName, setFormWorkerName] = useState<string>('');
  const [formDateKey, setFormDateKey] = useState<string>(() => getKstDateKey());
  const [formClockIn, setFormClockIn] = useState<string>('09:00');
  const [formClockOut, setFormClockOut] = useState<string>('18:00');

  const registeredWorkerNames = useMemo(() => {
    const fromSettings = (storageService.getSettings().workers || []).map((w) => w.name);
    const fromHistory = storeOps.attendance.filter((r) => !r.deleted).map((r) => r.workerName);
    return Array.from(new Set([...fromSettings, ...fromHistory].filter(Boolean)));
  }, [storeOps.attendance]);

  const openAddAttendanceModal = () => {
    setEditingShiftId(null);
    setFormWorkerName(registeredWorkerNames[0] || '');
    setFormDateKey(getKstDateKey());
    setFormClockIn('09:00');
    setFormClockOut('18:00');
    setAttModalOpen(true);
  };

  const openEditAttendanceModal = (record: ShiftAttendanceRecord) => {
    setEditingShiftId(record.id);
    setFormWorkerName(record.workerName);
    setFormDateKey(record.dateKey);
    setFormClockIn(formatTimeKst(record.clockInAt));
    setFormClockOut(record.clockOutAt ? formatTimeKst(record.clockOutAt) : '');
    setAttModalOpen(true);
  };

  const previewManualDuration = useMemo(() => {
    if (!formDateKey || !formClockIn || !formClockOut) return null;
    try {
      const inMs = new Date(`${formDateKey}T${formClockIn}:00+09:00`).getTime();
      let outMs = new Date(`${formDateKey}T${formClockOut}:00+09:00`).getTime();
      if (Number.isNaN(inMs) || Number.isNaN(outMs)) return null;
      const isNextDay = outMs <= inMs;
      if (isNextDay) outMs += 24 * 60 * 60 * 1000;
      return {
        minutes: Math.max(1, Math.round((outMs - inMs) / 60000)),
        isNextDay,
      };
    } catch {
      return null;
    }
  }, [formDateKey, formClockIn, formClockOut]);

  const handleSaveManualAttendance = (e: React.FormEvent) => {
    e.preventDefault();
    const wName = formWorkerName.trim();
    if (!wName || !formDateKey || !formClockIn) return;

    const inDate = new Date(`${formDateKey}T${formClockIn}:00+09:00`);
    if (Number.isNaN(inDate.getTime())) return;
    const clockInIso = inDate.toISOString();

    let clockOutIso: string | undefined = undefined;
    let durationMinutes: number | undefined = undefined;
    if (formClockOut.trim()) {
      const outDate = new Date(`${formDateKey}T${formClockOut.trim()}:00+09:00`);
      if (!Number.isNaN(outDate.getTime())) {
        let outMs = outDate.getTime();
        if (outMs <= inDate.getTime()) {
          outMs += 24 * 60 * 60 * 1000; // 자정 넘긴 야간 근무 자동 처리
        }
        clockOutIso = new Date(outMs).toISOString();
        durationMinutes = Math.max(1, Math.round((outMs - inDate.getTime()) / 60000));
      }
    }

    const nowIso = new Date().toISOString();
    if (editingShiftId) {
      const nextAttendance = storeOps.attendance.map((r) => {
        if (r.id !== editingShiftId) return r;
        return {
          ...r,
          dateKey: formDateKey,
          workerName: wName,
          clockInAt: clockInIso,
          clockOutAt: clockOutIso,
          durationMinutes,
          clockInAuthMethod: r.clockInAt === clockInIso ? r.clockInAuthMethod : 'ADMIN_MANUAL',
          clockOutAuthMethod: clockOutIso
            ? r.clockOutAt === clockOutIso
              ? r.clockOutAuthMethod
              : 'ADMIN_MANUAL'
            : undefined,
          updatedAt: nowIso,
        };
      });
      onUpdateStoreOps({
        ...storeOps,
        attendance: nextAttendance,
        updatedAt: Date.now(),
      });
    } else {
      const newRecord: ShiftAttendanceRecord = {
        id: `shift_admin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        dateKey: formDateKey,
        workerName: wName,
        clockInAt: clockInIso,
        clockOutAt: clockOutIso,
        durationMinutes,
        clockInNfcVerified: false,
        clockOutNfcVerified: false,
        clockInAuthMethod: 'ADMIN_MANUAL',
        clockOutAuthMethod: clockOutIso ? 'ADMIN_MANUAL' : undefined,
        updatedAt: nowIso,
      };
      onUpdateStoreOps({
        ...storeOps,
        attendance: [newRecord, ...storeOps.attendance],
        updatedAt: Date.now(),
      });
    }
    setAttModalOpen(false);
  };

  const handleDeleteAttendance = (record: ShiftAttendanceRecord) => {
    if (
      !window.confirm(
        `${record.dateKey} ${record.workerName} 님의 출퇴근 기록(${formatTimeKst(record.clockInAt)} ~ ${
          record.clockOutAt ? formatTimeKst(record.clockOutAt) : '근무 중'
        })을 삭제할까요?`
      )
    ) {
      return;
    }
    const nowIso = new Date().toISOString();
    onUpdateStoreOps({
      ...storeOps,
      attendance: storeOps.attendance.map((r) =>
        r.id === record.id ? { ...r, deleted: true, updatedAt: nowIso } : r
      ),
      updatedAt: Date.now(),
    });
  };

  const supportsWebNfc = typeof window !== 'undefined' && 'NDEFReader' in window;
  const nfcConfig =
    storeOps.nfcConfig && storeOps.nfcConfig.updatedAt > 0
      ? storeOps.nfcConfig
      : { enabled: true, token: storeOps.nfcConfig?.token || '', updatedAt: 0 };
  const nfcTagUrl = nfcConfig.token ? buildNfcTagUrl(nfcConfig.token) : '';

  const handleToggleNfcEnabled = () => {
    const nextEnabled = !nfcConfig.enabled;
    const token = nfcConfig.token || generateNfcToken();
    onUpdateStoreOps({
      ...storeOps,
      nfcConfig: {
        enabled: nextEnabled,
        token,
        updatedAt: Date.now(),
      },
      updatedAt: Date.now(),
    });
    setNfcNotice(
      nextEnabled
        ? '✅ 매장 NFC 출퇴근 인증이 활성화되었습니다. (카운터 스티커 태그 필수)'
        : '🔓 NFC 출퇴근 인증이 임시 해제되었습니다. (스티커 배송·교체 중)'
    );
  };

  const handleReissueNfcToken = () => {
    if (
      nfcConfig.token &&
      !window.confirm(
        '새 인증 코드를 발급하면 기존 NFC 스티커는 즉시 무효화됩니다.\n새 코드를 발급할까요?'
      )
    ) {
      return;
    }
    const nextToken = generateNfcToken();
    onUpdateStoreOps({
      ...storeOps,
      nfcConfig: {
        enabled: nfcConfig.enabled,
        token: nextToken,
        updatedAt: Date.now(),
      },
      updatedAt: Date.now(),
    });
    setNfcNotice('🔄 새 NFC 인증 코드가 발급되었습니다. 아래 URL을 스티커에 기록해 주세요.');
  };

  const handleCopyNfcUrl = async () => {
    const token = nfcConfig.token || generateNfcToken();
    if (!nfcConfig.token) {
      onUpdateStoreOps({
        ...storeOps,
        nfcConfig: { enabled: nfcConfig.enabled, token, updatedAt: Date.now() },
        updatedAt: Date.now(),
      });
    }
    const url = buildNfcTagUrl(token);
    try {
      await navigator.clipboard.writeText(url);
      setNfcNotice('📋 NFC 스티커 기록용 URL을 복사했습니다! (NFC Tools 앱 → 쓰기 → URL에 붙여넣기)');
    } catch {
      window.prompt('아래 URL을 복사해 NFC 스티커에 기록하세요:', url);
    }
  };

  const handleWriteWebNfc = async () => {
    if (!supportsWebNfc) return;
    const token = nfcConfig.token || generateNfcToken();
    if (!nfcConfig.token) {
      onUpdateStoreOps({
        ...storeOps,
        nfcConfig: { enabled: nfcConfig.enabled, token, updatedAt: Date.now() },
        updatedAt: Date.now(),
      });
    }
    const url = buildNfcTagUrl(token);
    try {
      setIsWritingNfc(true);
      setNfcNotice('📡 안드로이드 폰 뒷면을 새 NFC 스티커에 가까이 대주세요...');
      const NDEFReaderCtor = (window as any).NDEFReader;
      const ndef = new NDEFReaderCtor();
      await ndef.write({
        records: [{ recordType: 'url', data: url }],
      });
      setNfcNotice('✅ NFC 스티커 기록 완료! 이제 NFC Tools 앱에서 비밀번호 쓰기 잠금을 설정하시면 안전합니다.');
    } catch (e: any) {
      setNfcNotice(`❌ 스티커 기록 실패: ${e?.message || 'NFC 기본 모드 및 권한을 확인해 주세요.'}`);
    } finally {
      setIsWritingNfc(false);
    }
  };

  const monthAttendance = useMemo(
    () => storeOps.attendance.filter((r) => !r.deleted && r.dateKey.startsWith(selectedMonth)),
    [storeOps.attendance, selectedMonth]
  );

  const workerSummaries = useMemo(() => {
    const map = new Map<string, { workerName: string; shifts: number; totalMinutes: number }>();
    monthAttendance.forEach((r) => {
      const ex = map.get(r.workerName) || { workerName: r.workerName, shifts: 0, totalMinutes: 0 };
      ex.shifts += 1;
      if (typeof r.durationMinutes === 'number' && r.durationMinutes > 0) {
        ex.totalMinutes += r.durationMinutes;
      }
      map.set(r.workerName, ex);
    });
    return Array.from(map.values()).sort((a, b) => b.totalMinutes - a.totalMinutes);
  }, [monthAttendance]);

  const monthTempLogs = useMemo(
    () => storeOps.tempLogs.filter((t) => t.dateKey.startsWith(selectedMonth)),
    [storeOps.tempLogs, selectedMonth]
  );

  const activeAlerts = useMemo(
    () => storeOps.warehouseAlerts.filter((a) => !a.resolvedAt),
    [storeOps.warehouseAlerts]
  );

  const handleExportAttendanceCsv = () => {
    const summaryTitle = [`[${selectedMonth} 근무자별 총 근무시간 집계]`];
    const summaryHeader = ['근무자', '총 근무일수(회)', '총 근무시간', '총 근무시간(시간)', '총 근무시간(분)'];
    const summaryRows = workerSummaries.map((w) => [
      w.workerName,
      `${w.shifts}회`,
      formatDuration(w.totalMinutes),
      `${(w.totalMinutes / 60).toFixed(2)}시간`,
      `${w.totalMinutes}분`,
    ]);

    const detailTitle = [`[${selectedMonth} 상세 출퇴근 기록]`];
    const detailHeader = ['날짜', '요일', '근무자', '출근 시각', '퇴근 시각', '근무시간', '근무시간(분)', '인증 방식'];
    const sortedMonth = [...monthAttendance].sort((a, b) => a.clockInAt.localeCompare(b.clockInAt));
    const detailRows = sortedMonth.map((r) => {
      const authLabel =
        r.clockInAuthMethod === 'ADMIN_MANUAL' || r.clockOutAuthMethod === 'ADMIN_MANUAL'
          ? '관리자 수동'
          : r.clockInAuthMethod === 'PIN_FALLBACK' || r.clockOutAuthMethod === 'PIN_FALLBACK'
          ? '비밀번호 대체'
          : r.clockInNfcVerified && r.clockOutNfcVerified
          ? '출퇴근 NFC'
          : r.clockInNfcVerified
          ? '출근 NFC'
          : r.clockOutNfcVerified
          ? '퇴근 NFC'
          : '일반 기록';
      return [
        r.dateKey,
        getKoreanDayOfWeek(r.dateKey),
        r.workerName,
        formatTimeKst(r.clockInAt),
        r.clockOutAt ? formatTimeKst(r.clockOutAt) : '근무중',
        r.clockOutAt ? formatDuration(r.durationMinutes) : '진행중',
        r.durationMinutes ?? '',
        authLabel,
      ];
    });

    const allRows = [
      summaryTitle,
      summaryHeader,
      ...summaryRows,
      [''],
      detailTitle,
      detailHeader,
      ...detailRows,
    ];
    const csv = '\uFEFF' + allRows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `근무시간_${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* 상단 3개 서브탭 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-2xl bg-sunken border border-line gap-1">
          <button
            type="button"
            onClick={() => setSubTab('WAREHOUSE')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all ${
              subTab === 'WAREHOUSE' ? 'bg-white text-sage-deep shadow-xs' : 'text-ink-soft hover:text-ink'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>창고 현황판 ({activeAlerts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('ATTENDANCE')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all ${
              subTab === 'ATTENDANCE' ? 'bg-white text-indigo-700 shadow-xs' : 'text-ink-soft hover:text-ink'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>출퇴근 · 급여 집계</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('TEMP')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all ${
              subTab === 'TEMP' ? 'bg-white text-cyan-800 shadow-xs' : 'text-ink-soft hover:text-ink'
            }`}
          >
            <Thermometer className="w-4 h-4" />
            <span>설비 온도 일지</span>
          </button>
        </div>

        {subTab !== 'WAREHOUSE' && (
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="h-9 px-3 rounded-xl bg-white border border-line text-xs font-bold text-ink"
          />
        )}
      </div>

      {/* 1. 창고 현황판 (7컷 전체 현황) */}
      {subTab === 'WAREHOUSE' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-ink">ㄱ자 창고 7컷 현황</h3>
            <button
              type="button"
              onClick={() => {
                if (!window.confirm('현재 표시된 창고 사진을 모두 비울까요?')) return;
                cloudSyncService.clearStoreOpsPhotos();
              }}
              className="px-3 py-1.5 rounded-xl bg-sunken hover:bg-rose-50 hover:text-rose-700 border border-line text-xs font-bold text-ink-soft flex items-center gap-1 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              사진 전체 비우기
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {WAREHOUSE_ZONES.map((z) => {
              const snap = storeOps.warehouseSnapshots[z.id];
              const latestPhoto = snap?.photos?.[0];
              return (
                <div key={z.id} className="bg-surface border border-line rounded-3xl p-4 shadow-sm space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-ink text-white tabular">
                          {z.stepNumber}번
                        </span>
                        <h3 className="text-sm font-extrabold text-ink truncate">{z.title}</h3>
                      </div>
                      <p className="text-[11px] text-ink-faint mt-0.5">
                        {snap
                          ? `${snap.workerName} · ${snap.updatedAt.slice(0, 10)} ${formatTimeKst(snap.updatedAt)}`
                          : '아직 촬영된 사진이 없습니다'}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
                        z.orientation === 'PORTRAIT'
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {z.orientation === 'PORTRAIT' ? '↕️ 세로' : '↔️ 가로'}
                    </span>
                  </div>

                  {snap?.note && (
                    <p className="text-xs bg-canvas px-3 py-1.5 rounded-xl border border-line/70 text-ink-soft truncate">
                      💬 {snap.note}
                    </p>
                  )}

                  {latestPhoto ? (
                    <button
                      type="button"
                      onClick={() => setZoomPhoto({ src: latestPhoto, title: `${z.stepNumber}번 · ${z.title}` })}
                      className="w-full relative aspect-[4/3] rounded-2xl overflow-hidden border border-line hover:opacity-90 transition-opacity bg-ink/5"
                    >
                      <img src={latestPhoto} alt={z.title} className="w-full h-full object-cover" />
                      <span className="absolute bottom-1.5 right-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-ink/70 text-white">
                        확대 보기
                      </span>
                    </button>
                  ) : (
                    <div className="h-28 rounded-2xl bg-canvas border border-dashed border-line flex items-center justify-center text-xs text-ink-faint text-center px-3">
                      근무자 앱 [창고 7컷 촬영]에서 전송 시 표시됩니다
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* 창고 주의 재고 목록 */}
          <div className="bg-surface border border-line rounded-3xl p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <h3 className="text-sm font-extrabold text-ink">
                창고 주의 재고 목록 ({activeAlerts.length}건 · 발주 화면 경고 연동)
              </h3>
            </div>
            {activeAlerts.length === 0 ? (
              <p className="text-xs text-ink-faint py-4 text-center">현재 미해결 주의 재고가 없습니다.</p>
            ) : (
              <div className="divide-y divide-line">
                {activeAlerts.map((item) => (
                  <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${TAG_LABELS[item.tag].cls}`}>
                          {TAG_LABELS[item.tag].label}
                        </span>
                        <span className="text-sm font-bold text-ink">{item.productName}</span>
                        {item.barcode && <span className="text-[11px] font-mono text-ink-faint">{item.barcode}</span>}
                      </div>
                      {item.memo && <p className="text-xs text-ink-soft">{item.memo}</p>}
                      <p className="text-[10px] text-ink-faint">
                        등록: {item.workerName} · {item.createdAt.slice(0, 10)} {formatTimeKst(item.createdAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateStoreOps({
                          ...storeOps,
                          warehouseAlerts: storeOps.warehouseAlerts.map((a) =>
                            a.id === item.id ? { ...a, resolvedAt: new Date().toISOString() } : a
                          ),
                          updatedAt: Date.now(),
                        })
                      }
                      className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold shrink-0 flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      해결 완료
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. 출퇴근 · 급여 집계 */}
      {subTab === 'ATTENDANCE' && (
        <div className="space-y-4">
          {/* 매장 카운터 NFC 출퇴근 인증 설정 카드 */}
          <div className="bg-surface border border-line rounded-3xl p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-2xl flex items-center justify-center ${
                    nfcConfig.enabled ? 'bg-emerald-600 text-white' : 'bg-sunken text-ink-soft'
                  }`}
                >
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-ink">
                    매장 카운터 NFC 출퇴근 인증
                  </h3>
                  <p className="text-[11px] text-ink-faint">
                    {nfcConfig.enabled
                      ? 'ON · 카운터 NFC 스티커 태그 없이는 출퇴근 불가 (집에서 출퇴근 차단)'
                      : 'OFF · 스티커 배송 중 임시 해제 상태 (부착 후 ON으로 전환하세요)'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleToggleNfcEnabled}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold transition-colors ${
                  nfcConfig.enabled
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-sunken hover:bg-line text-ink-soft'
                }`}
              >
                {nfcConfig.enabled ? '🟢 NFC 필수 ON' : '⚪ NFC 필수 OFF'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-line/70">
              <span className="text-[11px] font-mono bg-canvas border border-line px-2.5 py-1.5 rounded-xl text-ink-soft">
                인증코드: <strong className="text-ink">{nfcConfig.token || '미발급'}</strong>
              </span>
              <button
                type="button"
                onClick={handleReissueNfcToken}
                className="px-3 py-1.5 rounded-xl bg-canvas hover:bg-sunken border border-line text-xs font-bold text-ink flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {nfcConfig.token ? '코드 재발급' : '코드 발급'}
              </button>
              <button
                type="button"
                onClick={handleCopyNfcUrl}
                className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center gap-1"
              >
                <Copy className="w-3.5 h-3.5" />
                스티커용 URL 복사
              </button>
              {supportsWebNfc && (
                <button
                  type="button"
                  onClick={handleWriteWebNfc}
                  disabled={isWritingNfc}
                  className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold flex items-center gap-1 disabled:opacity-60"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  {isWritingNfc ? '스티커 대기 중...' : '안드로이드 NFC 바로 쓰기'}
                </button>
              )}
            </div>

            {nfcTagUrl && (
              <p className="text-[10px] text-ink-faint break-all">
                * URL 태그 접속 시 주소창의 <code className="font-mono">?nfc=...</code> 코드는 즉시 자동 숨김 처리됩니다. (아이폰/안드로이드 공용)
              </p>
            )}
            {nfcNotice && (
              <p className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2">
                {nfcNotice}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-ink">{selectedMonth} 근무자별 총 근무시간</h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={openAddAttendanceModal}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                출퇴근 수동 추가
              </button>
              <button
                type="button"
                onClick={handleExportAttendanceCsv}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                엑셀(CSV) 다운로드
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {workerSummaries.length === 0 ? (
              <div className="col-span-full bg-surface border border-line rounded-2xl p-6 text-center text-xs text-ink-faint">
                해당 월의 출퇴근 기록이 없습니다.
              </div>
            ) : (
              workerSummaries.map((w) => (
                <div key={w.workerName} className="bg-surface border border-line rounded-2xl p-4 shadow-xs">
                  <p className="text-xs font-bold text-ink-soft">{w.workerName}</p>
                  <p className="text-lg font-extrabold text-indigo-700 mt-1 tabular">
                    {formatDuration(w.totalMinutes)}
                  </p>
                  <p className="text-[11px] text-ink-faint mt-0.5">총 {w.shifts}회 근무</p>
                </div>
              ))
            )}
          </div>

          <div className="bg-surface border border-line rounded-3xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-canvas border-b border-line text-ink-soft font-bold">
                  <tr>
                    <th className="px-4 py-3">날짜</th>
                    <th className="px-4 py-3">근무자</th>
                    <th className="px-4 py-3">출근 ~ 퇴근</th>
                    <th className="px-4 py-3">근무시간</th>
                    <th className="px-4 py-3">인증</th>
                    <th className="px-4 py-3 text-right">관리</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {monthAttendance.map((r) => (
                    <tr key={r.id} className="hover:bg-canvas/60">
                      <td className="px-4 py-3 font-bold tabular">{r.dateKey} ({getKoreanDayOfWeek(r.dateKey)})</td>
                      <td className="px-4 py-3 font-semibold">{r.workerName}</td>
                      <td className="px-4 py-3 tabular">
                        {formatTimeKst(r.clockInAt)} ~ {r.clockOutAt ? formatTimeKst(r.clockOutAt) : '근무 중'}
                      </td>
                      <td className="px-4 py-3 font-extrabold text-indigo-700 tabular">
                        {r.clockOutAt ? formatDuration(r.durationMinutes) : '진행 중'}
                      </td>
                      <td className="px-4 py-3">
                        {r.clockInAuthMethod === 'ADMIN_MANUAL' || r.clockOutAuthMethod === 'ADMIN_MANUAL' ? (
                          <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[10px] font-extrabold">
                            🛠️ 관리자
                          </span>
                        ) : r.clockInAuthMethod === 'PIN_FALLBACK' || r.clockOutAuthMethod === 'PIN_FALLBACK' ? (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold">
                            🔑 비밀번호
                          </span>
                        ) : r.clockInNfcVerified || r.clockOutNfcVerified ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-extrabold">
                            🏷️ NFC
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-sunken text-ink-faint text-[10px] font-bold">
                            일반
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditAttendanceModal(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sunken hover:bg-indigo-50 hover:text-indigo-700 text-[11px] font-bold text-ink-soft mr-1"
                        >
                          <Pencil className="w-3 h-3" />
                          수정
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAttendance(r)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sunken hover:bg-rose-50 hover:text-rose-700 text-[11px] font-bold text-ink-faint"
                          title="삭제"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. 설비 온도 일지 */}
      {subTab === 'TEMP' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-ink">블루25 시타딘호텔점 온도 체크 일지 ({selectedMonth})</h3>
              <p className="text-[11px] text-ink-faint">냉장 적정온도: 0~10℃ / 냉동 적정온도: -30~-20℃</p>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold flex items-center gap-1.5 print:hidden"
            >
              <Printer className="w-3.5 h-3.5" />
              A4 일지 인쇄
            </button>
          </div>

          <div className="bg-surface border border-line rounded-3xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-center">
                <thead className="bg-canvas border-b border-line text-ink-soft font-bold">
                  <tr>
                    <th className="px-3 py-3 text-left">날짜 / 시각</th>
                    <th className="px-3 py-3">근무자</th>
                    {EQUIPMENT_LIST.map((eq) => (
                      <th key={eq.key} className="px-3 py-3 whitespace-nowrap">
                        {eq.label}
                      </th>
                    ))}
                    <th className="px-3 py-3">상태</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {monthTempLogs.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-ink-faint">
                        해당 월의 온도 체크 기록이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    monthTempLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-canvas/60">
                        <td className="px-3 py-2.5 text-left font-bold tabular whitespace-nowrap">
                          {log.dateKey} {formatTimeKst(log.checkedAt)}
                        </td>
                        <td className="px-3 py-2.5 font-semibold">{log.workerName}</td>
                        {EQUIPMENT_LIST.map((eq) => {
                          const v = log.readings[eq.key];
                          const isAnom = log.anomalies?.some((a) => a.key === eq.key);
                          const isUnreadable = log.unreadableKeys?.includes(eq.key);
                          return (
                            <td
                              key={eq.key}
                              className={`px-3 py-2.5 font-bold tabular ${
                                isAnom
                                  ? 'bg-rose-50 text-rose-700'
                                  : isUnreadable
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'text-ink'
                              }`}
                            >
                              {isUnreadable ? '안 뜸' : typeof v === 'number' ? `${v}℃` : '-'}
                            </td>
                          );
                        })}
                        <td className="px-3 py-2.5">
                          {log.anomalies && log.anomalies.length > 0 ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-extrabold">
                              이상 {log.anomalies.length}
                            </span>
                          ) : log.unreadableKeys && log.unreadableKeys.length > 0 ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[10px] font-extrabold">
                              재체크
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-extrabold">
                              정상
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 관리자 출퇴근 수동 추가/수정 모달 */}
      {attModalOpen && (
        <div
          className="fixed inset-0 z-[90] bg-ink/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setAttModalOpen(false)}
        >
          <form
            onSubmit={handleSaveManualAttendance}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-line space-y-4 animate-rise"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-ink">
                {editingShiftId ? '🛠️ 출퇴근 기록 수정' : '➕ 출퇴근 기록 수동 추가'}
              </h3>
              <button
                type="button"
                onClick={() => setAttModalOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-sunken flex items-center justify-center text-ink-faint"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-ink-soft mb-1">근무자</label>
                {registeredWorkerNames.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-1.5">
                    {registeredWorkerNames.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => setFormWorkerName(name)}
                        className={`px-2.5 py-1 rounded-lg font-bold border transition-colors ${
                          formWorkerName === name
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-canvas text-ink-soft border-line hover:bg-sunken'
                        }`}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  type="text"
                  required
                  placeholder="근무자 이름 직접 입력"
                  value={formWorkerName}
                  onChange={(e) => setFormWorkerName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-canvas border border-line font-bold text-ink focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-bold text-ink-soft mb-1">근무 날짜</label>
                <input
                  type="date"
                  required
                  value={formDateKey}
                  onChange={(e) => setFormDateKey(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-canvas border border-line font-bold text-ink tabular focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-ink-soft mb-1">출근 시각</label>
                  <input
                    type="time"
                    required
                    value={formClockIn}
                    onChange={(e) => setFormClockIn(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-canvas border border-line font-bold text-ink tabular focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-ink-soft mb-1">퇴근 시각 (비우면 근무중)</label>
                  <input
                    type="time"
                    value={formClockOut}
                    onChange={(e) => setFormClockOut(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-canvas border border-line font-bold text-ink tabular focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {previewManualDuration && (
                <div className="px-3.5 py-2.5 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-between text-indigo-900 font-bold">
                  <span>예상 근무시간{previewManualDuration.isNextDay ? ' (익일 퇴근)' : ''}</span>
                  <span className="font-extrabold tabular">{formatDuration(previewManualDuration.minutes)}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAttModalOpen(false)}
                className="h-11 rounded-2xl bg-sunken hover:bg-line/70 text-ink-soft font-extrabold text-xs"
              >
                취소
              </button>
              <button
                type="submit"
                className="h-11 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs"
              >
                {editingShiftId ? '수정 저장' : '기록 추가'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 사진 확대 모달 */}
      {zoomPhoto && (
        <div
          className="fixed inset-0 z-[90] bg-ink/80 flex items-center justify-center p-4"
          onClick={() => setZoomPhoto(null)}
        >
          <div
            className="max-w-2xl w-full bg-white rounded-3xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-line flex items-center justify-between">
              <span className="text-sm font-extrabold text-ink">{zoomPhoto.title}</span>
              <button
                type="button"
                onClick={() => setZoomPhoto(null)}
                className="w-8 h-8 rounded-full hover:bg-sunken flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={zoomPhoto.src} alt={zoomPhoto.title} className="w-full max-h-[75vh] object-contain bg-black" />
          </div>
        </div>
      )}
    </div>
  );
};
