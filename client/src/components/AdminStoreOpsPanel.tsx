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
} from 'lucide-react';
import {
  EQUIPMENT_LIST,
  StoreOpsState,
  WAREHOUSE_ZONES,
  WarehouseAlertTag,
} from '../services/storeOpsStorage';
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

export const AdminStoreOpsPanel: React.FC<AdminStoreOpsPanelProps> = ({
  storeOps,
  onUpdateStoreOps,
}) => {
  const [subTab, setSubTab] = useState<'ATTENDANCE' | 'TEMP' | 'WAREHOUSE'>('WAREHOUSE');
  const [selectedMonth, setSelectedMonth] = useState(() => getKstDateKey().slice(0, 7));
  const [zoomPhoto, setZoomPhoto] = useState<{ src: string; title: string } | null>(null);

  const monthAttendance = useMemo(
    () => storeOps.attendance.filter((r) => r.dateKey.startsWith(selectedMonth)),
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
    const header = ['날짜', '근무자', '출근', '퇴근', '근무시간(분)'];
    const rows = monthAttendance.map((r) => [
      r.dateKey,
      r.workerName,
      formatTimeKst(r.clockInAt),
      r.clockOutAt ? formatTimeKst(r.clockOutAt) : '근무중',
      r.durationMinutes ?? '',
    ]);
    const csv = '\uFEFF' + [header, ...rows].map((row) => row.join(',')).join('\n');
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

      {/* 1. 창고 현황판 */}
      {subTab === 'WAREHOUSE' && (
        <div className="space-y-5">
          {/* ㄱ자 4구역 사진 현황 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {WAREHOUSE_ZONES.map((z) => {
              const snap = storeOps.warehouseSnapshots[z.id];
              return (
                <div key={z.id} className="bg-surface border border-line rounded-3xl p-4 shadow-sm space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-extrabold text-ink">{z.title}</h3>
                      <p className="text-[11px] text-ink-faint">
                        {snap
                          ? `최근 촬영: ${snap.workerName} · ${snap.updatedAt.slice(0, 10)} ${formatTimeKst(snap.updatedAt)}`
                          : '아직 촬영된 사진이 없습니다'}
                      </p>
                    </div>
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                        snap ? 'bg-emerald-50 text-emerald-700' : 'bg-sunken text-ink-faint'
                      }`}
                    >
                      {snap ? `${snap.photos.length}장` : '미촬영'}
                    </span>
                  </div>

                  {snap?.note && (
                    <p className="text-xs bg-canvas px-3 py-2 rounded-xl border border-line/70 text-ink-soft">
                      💬 {snap.note}
                    </p>
                  )}

                  {snap && snap.photos.length > 0 ? (
                    <div className="grid grid-cols-2 gap-2">
                      {snap.photos.map((src, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setZoomPhoto({ src, title: `${z.title} (${idx + 1}번 컷)` })}
                          className="relative aspect-[4/3] rounded-2xl overflow-hidden border border-line hover:opacity-90 transition-opacity"
                        >
                          <img src={src} alt={`${z.title} ${idx + 1}`} className="w-full h-full object-cover" />
                          <span className="absolute bottom-1.5 right-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-ink/70 text-white">
                            {idx + 1}컷
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="h-28 rounded-2xl bg-canvas border border-dashed border-line flex items-center justify-center text-xs text-ink-faint">
                      근무자 앱 [창고 모니터링]에서 촬영 시 여기에 표시됩니다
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
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-ink">{selectedMonth} 근무자별 총 근무시간</h3>
            <button
              type="button"
              onClick={handleExportAttendanceCsv}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              엑셀(CSV) 다운로드
            </button>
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
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {monthAttendance.map((r) => (
                    <tr key={r.id} className="hover:bg-canvas/60">
                      <td className="px-4 py-3 font-bold tabular">{r.dateKey}</td>
                      <td className="px-4 py-3 font-semibold">{r.workerName}</td>
                      <td className="px-4 py-3 tabular">
                        {formatTimeKst(r.clockInAt)} ~ {r.clockOutAt ? formatTimeKst(r.clockOutAt) : '근무 중'}
                      </td>
                      <td className="px-4 py-3 font-extrabold text-indigo-700 tabular">
                        {r.clockOutAt ? formatDuration(r.durationMinutes) : '진행 중'}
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
