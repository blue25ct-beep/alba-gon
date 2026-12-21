import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Thermometer, Clock, CheckCircle2, Send } from 'lucide-react';
import {
  EQUIPMENT_LIST,
  EquipmentKey,
  StoreOpsState,
  TempLogEntry,
  evaluateTempAnomalies,
  getLatestValidReading,
} from '../services/storeOpsStorage';
import { formatKstDateTime, getKstDateKey, sendDiscordChunked } from '../utils/discordFormat';
import { storageService } from '../services/storage';
import { soundManager } from '../services/sound';

interface TemperatureCheckPanelProps {
  workerName: string;
  storeOps: StoreOpsState;
  onUpdateStoreOps: (next: StoreOpsState) => void;
  onSendDiscord: (message: string) => void;
  onToast: (text: string, sub?: string) => void;
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mm = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function maskWorkerName(name: string): string {
  const trimmed = (name || '').trim();
  if (trimmed.length <= 1) return trimmed;
  if (trimmed.length === 2) return `${trimmed[0]}*`;
  return `${trimmed[0]}${'*'.repeat(trimmed.length - 2)}${trimmed[trimmed.length - 1]}`;
}

export const TemperatureCheckPanel: React.FC<TemperatureCheckPanelProps> = ({
  workerName,
  storeOps,
  onUpdateStoreOps,
  onSendDiscord,
  onToast,
}) => {
  const [inputs, setInputs] = useState<Record<EquipmentKey, string>>({
    openShowcase: '',
    freezerA: '',
    freezerB: '',
    iceCream: '',
    walkIn: '',
  });
  const [unreadable, setUnreadable] = useState<Record<EquipmentKey, boolean>>({
    openShowcase: false,
    freezerA: false,
    freezerB: false,
    iceCream: false,
    walkIn: false,
  });
  // 냉동고에서 사용자가 명시적으로 '+' 버튼을 눌렀을 때만 양수 입력 유지 (기본은 숫자 입력 시 자동 '-')
  const [explicitPlus, setExplicitPlus] = useState<Record<EquipmentKey, boolean>>({
    openShowcase: false,
    freezerA: false,
    freezerB: false,
    iceCream: false,
    walkIn: false,
  });
  const [note, setNote] = useState('');
  const inputRefs = useRef<Partial<Record<EquipmentKey, HTMLInputElement | null>>>({});
  const warningRef = useRef<HTMLDivElement | null>(null);
  const [lastSubmittedWarning, setLastSubmittedWarning] = useState<{
    recheckTime: string;
    reasons: string[];
  } | null>(null);

  useEffect(() => {
    if (lastSubmittedWarning) {
      warningRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [lastSubmittedWarning]);

  const handleSetSign = (key: EquipmentKey, sign: '+' | '-') => {
    if (unreadable[key]) return;
    soundManager.playScanSuccess();
    setExplicitPlus((prev) => ({ ...prev, [key]: sign === '+' }));
    setInputs((prevMap) => {
      const cur = prevMap[key];
      const unsigned = cur.replace(/^-+/, '');
      return {
        ...prevMap,
        [key]: sign === '-' ? `-${unsigned}` : unsigned,
      };
    });
    inputRefs.current[key]?.focus();
  };

  const prevReadings = useMemo(() => {
    const map: Partial<Record<EquipmentKey, number>> = {};
    EQUIPMENT_LIST.forEach((eq) => {
      const prev = getLatestValidReading(storeOps.tempLogs, eq.key);
      if (prev !== undefined) map[eq.key] = prev;
    });
    return map;
  }, [storeOps.tempLogs]);

  const parsedReadings = useMemo(() => {
    const out: Partial<Record<EquipmentKey, number | null>> = {};
    EQUIPMENT_LIST.forEach((eq) => {
      if (unreadable[eq.key]) {
        out[eq.key] = null;
        return;
      }
      const raw = inputs[eq.key].trim();
      if (raw === '' || raw === '-') {
        out[eq.key] = null;
        return;
      }
      const num = Number(raw);
      out[eq.key] = Number.isNaN(num) ? null : num;
    });
    return out;
  }, [inputs, unreadable]);

  const liveAnomalies = useMemo(() => {
    return evaluateTempAnomalies(parsedReadings, storeOps.tempLogs);
  }, [parsedReadings, storeOps.tempLogs]);

  const unreadableList = useMemo(
    () => EQUIPMENT_LIST.filter((eq) => unreadable[eq.key]).map((eq) => eq.key),
    [unreadable]
  );

  const filledCount = useMemo(() => {
    return EQUIPMENT_LIST.filter(
      (eq) => unreadable[eq.key] || typeof parsedReadings[eq.key] === 'number'
    ).length;
  }, [parsedReadings, unreadable]);

  const todayLogs = useMemo(() => {
    const todayKey = getKstDateKey();
    return storeOps.tempLogs.filter((l) => l.dateKey === todayKey);
  }, [storeOps.tempLogs]);

  const handleSubmit = () => {
    if (filledCount === 0) return;

    const now = new Date();
    const nowIso = now.toISOString();
    const needRecheck = liveAnomalies.length > 0 || unreadableList.length > 0;
    const recheckDueIso = needRecheck
      ? new Date(now.getTime() + 30 * 60 * 1000).toISOString()
      : undefined;

    const entry: TempLogEntry = {
      id: `temp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dateKey: getKstDateKey(now),
      checkedAt: nowIso,
      workerName: workerName || '근무자',
      readings: parsedReadings,
      unreadableKeys: unreadableList.length > 0 ? unreadableList : undefined,
      anomalies: liveAnomalies.length > 0 ? liveAnomalies : undefined,
      recheckDueAt: recheckDueIso,
      note: note.trim() || undefined,
    };

    onUpdateStoreOps({
      ...storeOps,
      tempLogs: [entry, ...storeOps.tempLogs],
      updatedAt: Date.now(),
    });

    const readingLines = EQUIPMENT_LIST.map((eq) => {
      if (unreadable[eq.key]) {
        return `- ${eq.label}: ⏳ **미표시 (30분 뒤 재체크 예정)**`;
      }
      const val = parsedReadings[eq.key];
      if (typeof val !== 'number') return `- ${eq.label}: 미입력`;
      const anom = liveAnomalies.find((a) => a.key === eq.key);
      const prev = prevReadings[eq.key];
      const prevTxt = prev !== undefined ? ` (직전 ${prev}℃)` : '';
      return anom
        ? `- 🔔 **${eq.label}: ${val}℃**${prevTxt} (${anom.reason})`
        : `- ✅ ${eq.label}: **${val}℃**${prevTxt}`;
    });

    const sendTempResultDiscord = (message: string) => {
      const tempWebhook = (storageService.getSettings().tempDiscordWebhookUrl || '').trim();
      if (tempWebhook) {
        sendDiscordChunked(tempWebhook, message);
      } else {
        onSendDiscord(message);
      }
    };

    if (needRecheck) {
      soundManager.playSaveSuccess();
      const recheckTimeStr = formatTimeShort(recheckDueIso!);
      const warnMsg = [
        `🌡️ **[설비 온도 재확인 알림]** — ${formatKstDateTime(now)}`,
        `• **근무자**: ${workerName} (30분 뒤 ${recheckTimeStr} 재체크 안내됨)`,
        `────────────────────────`,
        ...readingLines,
        note.trim() ? `\n• **메모**: ${note.trim()}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      sendTempResultDiscord(warnMsg);

      setLastSubmittedWarning({
        recheckTime: recheckTimeStr,
        reasons: [
          ...liveAnomalies.map((a) => `${a.label} (${a.value}℃ · ${a.reason})`),
          ...unreadableList.map(
            (k) => `${EQUIPMENT_LIST.find((e) => e.key === k)?.label || k} (온도계 미표시)`
          ),
        ],
      });
      onToast('🌡️ 온도 기록 완료!', `30분 뒤(${recheckTimeStr}) 한 번 더 확인해 주세요`);
    } else {
      soundManager.playSaveSuccess();
      const normalMsg = [
        `🌡️ **[설비 온도 체크 완료 · 정상]** — ${formatKstDateTime(now)}`,
        `• **근무자**: ${workerName}`,
        `────────────────────────`,
        ...readingLines,
        note.trim() ? `\n• **메모**: ${note.trim()}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      sendTempResultDiscord(normalMsg);
      setLastSubmittedWarning(null);
      onToast('✅ 설비 온도 체크 완료!', '정상 범위 · 일지 및 디스코드 전송됨');
    }

    setInputs({
      openShowcase: '',
      freezerA: '',
      freezerB: '',
      iceCream: '',
      walkIn: '',
    });
    setUnreadable({
      openShowcase: false,
      freezerA: false,
      freezerB: false,
      iceCream: false,
      walkIn: false,
    });
    setExplicitPlus({
      openShowcase: false,
      freezerA: false,
      freezerB: false,
      iceCream: false,
      walkIn: false,
    });
    setNote('');
  };

  return (
    <div className="space-y-4">
      {/* 기준 온도 안내 배너 */}
      <div className="bg-cyan-50 border border-cyan-200 rounded-3xl p-4 flex items-center gap-3">
        <div className="w-10 h-10 rounded-2xl bg-cyan-600 text-white flex items-center justify-center shrink-0">
          <Thermometer className="w-5 h-5" />
        </div>
        <div className="text-xs leading-relaxed">
          <p className="font-extrabold text-cyan-950">적정 온도 기준</p>
          <p className="text-cyan-800 font-semibold">
            냉장: <strong>0 ~ 10℃</strong> · 냉동: <strong>-30 ~ -20℃</strong>
          </p>
          <p className="text-[11px] text-cyan-700">
            온도계가 안 뜨거나 기존과 차이가 크면 <strong>30분 뒤 재체크</strong>해 주세요.
          </p>
        </div>
      </div>

      {/* 5개 설비 입력 카드 (입력 중에는 거부감 없도록 평소와 동일한 차분한 스타일 유지) */}
      <div className="bg-surface border border-line rounded-3xl p-4 sm:p-5 shadow-sm space-y-3.5">
        {EQUIPMENT_LIST.map((eq) => {
          const valStr = inputs[eq.key];
          const isUnreadable = unreadable[eq.key];
          const prev = prevReadings[eq.key];

          return (
            <div
              key={eq.key}
              className="p-3.5 rounded-2xl border bg-canvas border-line/80 transition-colors"
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-extrabold text-ink">{eq.label}</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        eq.type === 'FROZEN'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {eq.minTemp}~{eq.maxTemp}℃
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-faint mt-0.5">📍 {eq.locationHint}</p>
                </div>

                {prev !== undefined && (
                  <span className="text-[11px] font-semibold text-ink-soft bg-white px-2 py-1 rounded-lg border border-line shrink-0 tabular">
                    직전 {prev}℃
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {/* 상시 노출 부호(- / +) 버튼 — 모바일 숫자 키패드에 마이너스가 없어도 즉시 입력 가능 */}
                <div className="inline-flex rounded-xl border border-line overflow-hidden shrink-0 bg-white">
                  <button
                    type="button"
                    disabled={isUnreadable}
                    aria-label={`${eq.label} 영하(-) 부호`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSetSign(eq.key, '-')}
                    className={`w-10 h-11 text-lg font-black flex items-center justify-center transition-colors border-r border-line ${
                      isUnreadable
                        ? 'bg-sunken text-ink-faint cursor-not-allowed'
                        : valStr.startsWith('-')
                          ? 'bg-blue-600 text-white'
                          : 'bg-white text-blue-700 hover:bg-blue-50 active:bg-blue-100'
                    }`}
                  >
                    −
                  </button>
                  <button
                    type="button"
                    disabled={isUnreadable}
                    aria-label={`${eq.label} 영상(+) 부호`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSetSign(eq.key, '+')}
                    className={`w-10 h-11 text-lg font-black flex items-center justify-center transition-colors ${
                      isUnreadable
                        ? 'bg-sunken text-ink-faint cursor-not-allowed'
                        : valStr !== '' && !valStr.startsWith('-')
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white text-emerald-700 hover:bg-emerald-50 active:bg-emerald-100'
                    }`}
                  >
                    +
                  </button>
                </div>

                <div className="relative flex-1 min-w-0">
                  <input
                    ref={(el) => {
                      inputRefs.current[eq.key] = el;
                    }}
                    type="text"
                    inputMode="decimal"
                    disabled={isUnreadable}
                    placeholder={eq.type === 'FROZEN' ? '예: -24' : '예: 5.5'}
                    value={isUnreadable ? '' : valStr}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^0-9.\-]/g, '');
                      const isNeg = raw.startsWith('-');
                      const unsigned = raw.replace(/-/g, '');
                      const dotIdx = unsigned.indexOf('.');
                      const cleanedUnsigned =
                        dotIdx === -1
                          ? unsigned
                          : unsigned.slice(0, dotIdx + 1) +
                            unsigned.slice(dotIdx + 1).replace(/\./g, '');
                      if (isNeg && explicitPlus[eq.key]) {
                        setExplicitPlus((prev) => ({ ...prev, [eq.key]: false }));
                      }
                      const shouldBeNeg =
                        cleanedUnsigned === ''
                          ? isNeg
                          : isNeg || (eq.type === 'FROZEN' && !explicitPlus[eq.key]);
                      const nextVal = (shouldBeNeg ? '-' : '') + cleanedUnsigned;
                      setInputs((prevMap) => ({ ...prevMap, [eq.key]: nextVal }));
                    }}
                    className={`w-full h-11 pl-3 pr-8 rounded-xl border text-base font-extrabold tabular focus:outline-none focus:ring-2 ${
                      isUnreadable
                        ? 'bg-sunken border-line text-ink-faint'
                        : 'bg-white border-line text-ink focus:ring-cyan-500'
                    }`}
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-ink-faint">
                    ℃
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    soundManager.playScanSuccess();
                    setUnreadable((p) => ({ ...p, [eq.key]: !p[eq.key] }));
                  }}
                  className={`h-11 px-2.5 rounded-xl text-xs font-bold border transition-colors shrink-0 ${
                    isUnreadable
                      ? 'bg-slate-600 text-white border-slate-600'
                      : 'bg-white text-ink-soft border-line hover:bg-sunken'
                  }`}
                >
                  {isUnreadable ? '안 뜸 ✓' : '안 뜸'}
                </button>
              </div>
            </div>
          );
        })}

        <div>
          <label className="block text-xs font-bold text-ink-soft mb-1">특이사항 메모 (선택)</label>
          <input
            type="text"
            placeholder="예: 오픈쇼케이스 제상 중이라 30분 뒤 재확인 예정"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full h-10 px-3.5 rounded-xl bg-sunken text-xs text-ink focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:bg-white"
          />
        </div>

        <button
          type="button"
          disabled={filledCount === 0}
          onClick={handleSubmit}
          className={`w-full h-13 rounded-2xl font-extrabold text-sm shadow-sm flex items-center justify-center gap-2 transition-all ${
            filledCount === 0
              ? 'bg-sunken text-ink-faint cursor-not-allowed'
              : 'bg-cyan-600 hover:bg-cyan-700 text-white'
          }`}
        >
          <Send className="w-4 h-4" />
          <span>{`🌡️ 설비 온도 기록 및 저장 (${filledCount}/5)`}</span>
        </button>

        {/* 방금 제출 시 버튼 바로 아래에 재확인 안내 배너 표시 */}
        {lastSubmittedWarning && (
          <div
            ref={warningRef}
            className="bg-rose-50/90 border border-rose-200 rounded-2xl p-4 space-y-2.5"
          >
            <div className="flex items-center gap-2 text-rose-800 font-extrabold text-sm">
              <Clock className="w-5 h-5 text-rose-500 shrink-0" />
              <span>온도 재확인 안내</span>
            </div>
            <ul className="text-xs text-rose-800/90 space-y-1 pl-1">
              {lastSubmittedWarning.reasons.map((r, idx) => (
                <li key={idx}>• {r}</li>
              ))}
            </ul>
            <div className="bg-white rounded-xl px-3.5 py-2.5 border border-rose-200/80 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-ink">
                  🕒 30분 뒤 한 번 더 체크해 주세요!
                </span>
                <span className="font-extrabold text-rose-700 bg-rose-100/80 px-2 py-0.5 rounded-lg tabular shrink-0">
                  예정 {lastSubmittedWarning.recheckTime}
                </span>
              </div>
              <p className="text-[11px] font-semibold text-ink-soft leading-relaxed">
                📞 30분 뒤 재체크 때도 계속 이상하면 점장님께 전화나 카톡으로 연락해 주세요.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 오늘 기록된 온도 내역 */}
      {todayLogs.length > 0 && (
        <div className="bg-surface border border-line rounded-3xl p-4 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-700">
            <CheckCircle2 className="w-4 h-4" />
            <span>오늘 온도 체크 기록 ({todayLogs.length}회)</span>
          </div>
          {todayLogs.map((log) => (
            <div
              key={log.id}
              className="p-3 rounded-2xl bg-canvas border border-line/70 text-xs space-y-1"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-ink tabular">
                  {formatTimeShort(log.checkedAt)} · {maskWorkerName(log.workerName)}
                </span>
                {log.anomalies && log.anomalies.length > 0 ? (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                    재확인 {log.anomalies.length}건
                  </span>
                ) : (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                    정상
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-soft tabular">
                {EQUIPMENT_LIST.map((eq) => {
                  const v = log.readings[eq.key];
                  return (
                    <span key={eq.key}>
                      {eq.label.replace(' 냉동고', '').replace(' 쿨러', '')}:{' '}
                      <strong className="text-ink">{typeof v === 'number' ? `${v}℃` : '-'}</strong>
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
