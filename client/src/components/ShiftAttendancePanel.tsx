import React, { useMemo } from 'react';
import { Sun, Moon, Clock, Thermometer, ChevronRight } from 'lucide-react';
import {
  ShiftAttendanceRecord,
  StoreOpsState,
} from '../services/storeOpsStorage';
import { formatKstDateTime, getKstDateKey } from '../utils/discordFormat';
import { soundManager } from '../services/sound';

interface ShiftAttendancePanelProps {
  workerName: string;
  storeOps: StoreOpsState;
  onUpdateStoreOps: (next: StoreOpsState) => void;
  onSendDiscord: (message: string) => void;
  onOpenTempCheck: () => void;
  onToast: (text: string, sub?: string) => void;
}

function formatTimeOnly(iso: string): string {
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

export const ShiftAttendancePanel: React.FC<ShiftAttendancePanelProps> = ({
  workerName,
  storeOps,
  onUpdateStoreOps,
  onSendDiscord,
  onOpenTempCheck,
  onToast,
}) => {
  const todayKey = getKstDateKey();

  const activeShift = useMemo(() => {
    return storeOps.attendance.find(
      (r) => r.workerName === workerName && !r.clockOutAt
    );
  }, [storeOps.attendance, workerName]);

  const todayTempChecked = useMemo(() => {
    return storeOps.tempLogs.some((t) => t.dateKey === todayKey);
  }, [storeOps.tempLogs, todayKey]);

  const recentMyShifts = useMemo(() => {
    return storeOps.attendance
      .filter((r) => r.workerName === workerName)
      .slice(0, 10);
  }, [storeOps.attendance, workerName]);

  const handleClockIn = () => {
    const nowIso = new Date().toISOString();
    const newRecord: ShiftAttendanceRecord = {
      id: `shift_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dateKey: getKstDateKey(),
      workerName: workerName || '근무자',
      clockInAt: nowIso,
      updatedAt: nowIso,
    };

    onUpdateStoreOps({
      ...storeOps,
      attendance: [newRecord, ...storeOps.attendance],
      updatedAt: Date.now(),
    });
    soundManager.playSaveSuccess();

    onSendDiscord(
      `☀️ **[출근 기록]** — ${formatKstDateTime()}\n• **근무자**: ${workerName}\n• **출근 시각**: ${formatTimeOnly(nowIso)}`
    );
    onToast('☀️ 출근 기록 완료!', `${formatTimeOnly(nowIso)} 자동 기록됨`);
  };

  const handleClockOut = () => {
    if (!activeShift) return;
    const nowIso = new Date().toISOString();
    const durationMinutes = Math.max(
      1,
      Math.round((new Date(nowIso).getTime() - new Date(activeShift.clockInAt).getTime()) / 60000)
    );

    const updatedRecord: ShiftAttendanceRecord = {
      ...activeShift,
      clockOutAt: nowIso,
      durationMinutes,
      updatedAt: nowIso,
    };

    onUpdateStoreOps({
      ...storeOps,
      attendance: storeOps.attendance.map((r) => (r.id === activeShift.id ? updatedRecord : r)),
      updatedAt: Date.now(),
    });
    soundManager.playSaveSuccess();

    onSendDiscord(
      `🌙 **[퇴근 기록]** — ${formatKstDateTime()}\n• **근무자**: ${workerName}\n• **근무 시간**: ${formatTimeOnly(activeShift.clockInAt)} ~ ${formatTimeOnly(nowIso)} (**${formatDuration(durationMinutes)}**)`
    );
    onToast('🌙 퇴근 기록 완료!', `총 근무 ${formatDuration(durationMinutes)}`);
  };

  return (
    <div className="space-y-4">
      {/* 원터치 출퇴근 카드 */}
      <div
        className={`rounded-3xl p-6 border shadow-sm space-y-5 ${
          activeShift
            ? 'bg-indigo-50/70 border-indigo-200'
            : 'bg-amber-50/70 border-amber-200'
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center ${
                activeShift ? 'bg-indigo-600 text-white' : 'bg-amber-500 text-white'
              }`}
            >
              {activeShift ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
            </div>
            <div>
              <p className="text-xs font-bold text-ink-soft">{workerName} 님</p>
              <h2 className="text-lg font-extrabold text-ink">
                {activeShift ? '현재 근무 중' : '출근 전'}
              </h2>
            </div>
          </div>
          <span className="text-sm font-extrabold px-3 py-1.5 rounded-full bg-white/90 border border-line text-ink tabular">
            <Clock className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
            {formatTimeOnly(new Date().toISOString())}
          </span>
        </div>

        {activeShift && (
          <div className="text-xs font-semibold text-indigo-900 bg-white/85 rounded-2xl px-4 py-3 border border-indigo-100 flex items-center justify-between">
            <span>오늘 출근 시각</span>
            <strong className="text-sm tabular">{formatTimeOnly(activeShift.clockInAt)}</strong>
          </div>
        )}

        {activeShift && !todayTempChecked && (
          <button
            type="button"
            onClick={onOpenTempCheck}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-rose-50 border border-rose-200 text-left hover:bg-rose-100/70 transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Thermometer className="w-4 h-4 text-rose-600 shrink-0" />
              <span className="text-xs font-bold text-rose-800 truncate">
                오늘 설비 온도 체크 미완료 · 바로가기
              </span>
            </div>
            <ChevronRight className="w-4 h-4 text-rose-500 shrink-0" />
          </button>
        )}

        {!activeShift ? (
          <button
            type="button"
            onClick={handleClockIn}
            className="w-full h-14 rounded-2xl bg-amber-500 hover:bg-amber-600 active:scale-[0.99] text-white font-extrabold text-base shadow-sm transition-all"
          >
            ☀️ 출근하기 (현재 시각 자동 기록)
          </button>
        ) : (
          <button
            type="button"
            onClick={handleClockOut}
            className="w-full h-14 rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white font-extrabold text-base shadow-sm transition-all"
          >
            🌙 퇴근하기 (현재 시각 자동 기록)
          </button>
        )}
      </div>

      {/* 최근 내 출퇴근 기록 */}
      <div className="bg-surface border border-line rounded-3xl p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-extrabold text-ink-soft">최근 내 출퇴근 기록</h3>
          <span className="text-[11px] text-ink-faint">현재 시각(KST) 자동 기록</span>
        </div>
        {recentMyShifts.length === 0 ? (
          <p className="text-xs text-ink-faint py-4 text-center">아직 기록된 출퇴근 내역이 없습니다.</p>
        ) : (
          <div className="space-y-2">
            {recentMyShifts.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-canvas border border-line/70 text-xs"
              >
                <div>
                  <span className="font-bold text-ink tabular">{s.dateKey}</span>
                  <span className="ml-2 text-ink-soft tabular">
                    {formatTimeOnly(s.clockInAt)} ~ {s.clockOutAt ? formatTimeOnly(s.clockOutAt) : '근무 중'}
                  </span>
                </div>
                <span
                  className={`font-extrabold tabular ${
                    s.clockOutAt ? 'text-sage-deep' : 'text-amber-600'
                  }`}
                >
                  {s.clockOutAt ? formatDuration(s.durationMinutes) : '진행 중'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
