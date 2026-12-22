import React, { useEffect, useMemo, useState } from 'react';
import {
  Sun,
  Moon,
  Clock,
  CheckCircle2,
  ShieldCheck,
  Smartphone,
  AlertTriangle,
  History,
  X,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  AttendanceAuthMethod,
  ShiftAttendanceRecord,
  StoreOpsState,
  clearNfcSessionToken,
  getValidNfcSession,
  saveNfcSessionToken,
} from '../services/storeOpsStorage';
import { storageService } from '../services/storage';
import { formatKstDateTime, getKstDateKey } from '../utils/discordFormat';
import { soundManager } from '../services/sound';

interface QuickAttendanceCardProps {
  workerName: string;
  workerPin?: string;
  storeOps: StoreOpsState;
  onUpdateStoreOps: (next: StoreOpsState) => void;
  onSendDiscord: (message: string) => void;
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

function formatRemainingSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}분 ${String(s).padStart(2, '0')}초` : `${s}초`;
}

function extractTokenFromNdefPayload(text: string): string {
  const trimmed = (text || '').trim();
  if (!trimmed) return '';
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const q = url.searchParams.get('nfc');
      if (q) return q.trim();
    }
  } catch {}
  return trimmed;
}

export const QuickAttendanceCard: React.FC<QuickAttendanceCardProps> = ({
  workerName,
  workerPin,
  storeOps,
  onUpdateStoreOps,
  onSendDiscord,
  onToast,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [confirmAction, setConfirmAction] = useState<null | 'IN' | 'OUT'>(null);
  const [pendingAuthMethod, setPendingAuthMethod] = useState<AttendanceAuthMethod>('NORMAL');
  const [showNfcGuide, setShowNfcGuide] = useState(false);
  const [pendingNfcAction, setPendingNfcAction] = useState<'IN' | 'OUT'>('IN');
  const [isScanningNfc, setIsScanningNfc] = useState(false);
  const [nfcError, setNfcError] = useState('');
  const [showPinFallback, setShowPinFallback] = useState(false);
  const [fallbackPinInput, setFallbackPinInput] = useState('');
  const [fallbackPinError, setFallbackPinError] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [justCompletedMsg, setJustCompletedMsg] = useState<string | null>(null);

  const supportsWebNfc = typeof window !== 'undefined' && 'NDEFReader' in window;

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);

  const todayKey = getKstDateKey();

  const activeShift = useMemo(() => {
    return storeOps.attendance.find(
      (r) => !r.deleted && r.workerName === workerName && !r.clockOutAt
    );
  }, [storeOps.attendance, workerName]);

  const todayCompletedShift = useMemo(() => {
    if (activeShift) return undefined;
    return storeOps.attendance.find(
      (r) => !r.deleted && r.workerName === workerName && r.dateKey === todayKey && Boolean(r.clockOutAt)
    );
  }, [storeOps.attendance, workerName, todayKey, activeShift]);

  const recentMyShifts = useMemo(() => {
    return storeOps.attendance
      .filter((r) => !r.deleted && r.workerName === workerName)
      .slice(0, 6);
  }, [storeOps.attendance, workerName]);

  const nfcRequired =
    storeOps.nfcConfig && storeOps.nfcConfig.updatedAt > 0
      ? Boolean(storeOps.nfcConfig.enabled)
      : true;
  const nfcSession = useMemo(
    () => getValidNfcSession(storeOps.nfcConfig?.token, nowMs),
    [storeOps.nfcConfig?.token, nowMs]
  );

  const elapsedMinutes = useMemo(() => {
    if (!activeShift) return 0;
    return Math.max(0, Math.floor((nowMs - new Date(activeShift.clockInAt).getTime()) / 60000));
  }, [activeShift, nowMs]);

  const handleStartWebNfcScan = async (autoOpenAction?: 'IN' | 'OUT') => {
    setNfcError('');
    if (!supportsWebNfc) {
      setNfcError('이 브라우저는 웹 NFC 스캔을 지원하지 않습니다. 휴대폰을 카운터 스티커에 직접 대주세요.');
      return;
    }
    try {
      setIsScanningNfc(true);
      const NDEFReaderCtor = (window as any).NDEFReader;
      const ndef = new NDEFReaderCtor();
      await ndef.scan();
      ndef.onreading = (event: any) => {
        try {
          const decoder = new TextDecoder();
          let matchedToken = '';
          for (const record of event.message?.records || []) {
            const raw = decoder.decode(record.data);
            const candidate = extractTokenFromNdefPayload(raw);
            if (candidate && candidate === (storeOps.nfcConfig?.token || '').trim()) {
              matchedToken = candidate;
              break;
            }
          }
          if (matchedToken) {
            saveNfcSessionToken(matchedToken);
            setNowMs(Date.now());
            setIsScanningNfc(false);
            setShowNfcGuide(false);
            setNfcError('');
            soundManager.playScanSuccess();
            onToast('✅ 매장 NFC 태그 인증 완료!', '5분 이내에 출퇴근을 기록해 주세요.');
            if (autoOpenAction) {
              setPendingAuthMethod('NFC');
              setConfirmAction(autoOpenAction);
            }
          } else {
            setIsScanningNfc(false);
            setNfcError('매장 출퇴근용 NFC 스티커가 아니거나 만료된 스티커입니다.');
          }
        } catch {
          setIsScanningNfc(false);
          setNfcError('NFC 태그 읽기에 실패했습니다. 다시 대주세요.');
        }
      };
      ndef.onreadingerror = () => {
        setIsScanningNfc(false);
        setNfcError('NFC 태그를 인식하지 못했습니다. 스티커 중앙에 가까이 대주세요.');
      };
    } catch (e: any) {
      setIsScanningNfc(false);
      setNfcError(
        e?.name === 'NotAllowedError'
          ? 'NFC 권한이 거부되었습니다. 브라우저 권한 및 휴대폰 NFC(기본 모드)를 확인해 주세요.'
          : 'NFC 스캔을 시작할 수 없습니다. 휴대폰 상단바에서 NFC를 켜주세요.'
      );
    }
  };

  const handleRequestAction = (action: 'IN' | 'OUT') => {
    setNfcError('');
    setFallbackPinError('');
    setFallbackPinInput('');
    setShowPinFallback(false);
    if (nfcRequired && !nfcSession.verified) {
      setPendingNfcAction(action);
      setShowNfcGuide(true);
      return;
    }
    setPendingAuthMethod(nfcRequired && nfcSession.verified ? 'NFC' : 'NORMAL');
    setConfirmAction(action);
  };

  const handlePinFallbackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = fallbackPinInput.trim().replace(/[^0-9]/g, '');
    if (!cleaned) return;

    const settings = storageService.getSettings();
    const managerPin = String(settings.managerPin || '1180').trim();
    const matchedWorker = (settings.workers || []).find(
      (w: any) => w.name === workerName && String(w.id || '').trim().replace(/[^0-9]/g, '') === cleaned
    );
    const directPinMatch = workerPin && cleaned === workerPin.trim().replace(/[^0-9]/g, '');
    const anyWorkerMatch =
      !workerPin &&
      !(settings.workers || []).some((w: any) => w.name === workerName) &&
      (settings.workers || []).some(
        (w: any) => String(w.id || '').trim().replace(/[^0-9]/g, '') === cleaned
      );

    if (directPinMatch || matchedWorker || anyWorkerMatch || cleaned === managerPin) {
      setShowNfcGuide(false);
      setShowPinFallback(false);
      setFallbackPinInput('');
      setFallbackPinError('');
      setPendingAuthMethod('PIN_FALLBACK');
      setConfirmAction(pendingNfcAction);
      soundManager.playScanSuccess();
    } else {
      setFallbackPinError('비밀번호가 일치하지 않습니다. 본인 전화번호 뒷자리 4자리를 입력해 주세요.');
      setFallbackPinInput('');
    }
  };

  const executeClockIn = () => {
    const nowIso = new Date().toISOString();
    const nfcOk = pendingAuthMethod === 'NFC';
    const newRecord: ShiftAttendanceRecord = {
      id: `shift_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dateKey: getKstDateKey(),
      workerName: workerName || '근무자',
      clockInAt: nowIso,
      clockInNfcVerified: nfcOk,
      clockInAuthMethod: pendingAuthMethod,
      updatedAt: nowIso,
    };

    onUpdateStoreOps({
      ...storeOps,
      attendance: [newRecord, ...storeOps.attendance],
      updatedAt: Date.now(),
    });
    if (nfcRequired && nfcOk) {
      clearNfcSessionToken();
    }
    setConfirmAction(null);
    setJustCompletedMsg(`✅ ${formatTimeOnly(nowIso)} 출근이 정상 기록되었습니다!`);
    setTimeout(() => setJustCompletedMsg(null), 6000);
    soundManager.playSaveSuccess();

    const authTag =
      pendingAuthMethod === 'NFC'
        ? ' · 🏷️ 매장 NFC 인증'
        : pendingAuthMethod === 'PIN_FALLBACK'
        ? ' · 🔑 비밀번호 대체 인증'
        : '';
    onSendDiscord(
      `☀️ **[출근 기록]** — ${formatKstDateTime()}\n• **근무자**: ${workerName}\n• **출근 시각**: ${formatTimeOnly(nowIso)}${authTag}`
    );
    onToast('☀️ 출근 기록 완료!', `${formatTimeOnly(nowIso)} 정상 저장됨`);
  };

  const executeClockOut = () => {
    if (!activeShift) return;
    const nowIso = new Date().toISOString();
    const nfcOk = pendingAuthMethod === 'NFC';
    const durationMinutes = Math.max(
      1,
      Math.round((new Date(nowIso).getTime() - new Date(activeShift.clockInAt).getTime()) / 60000)
    );

    const updatedRecord: ShiftAttendanceRecord = {
      ...activeShift,
      clockOutAt: nowIso,
      durationMinutes,
      clockOutNfcVerified: nfcOk,
      clockOutAuthMethod: pendingAuthMethod,
      updatedAt: nowIso,
    };

    onUpdateStoreOps({
      ...storeOps,
      attendance: storeOps.attendance.map((r) => (r.id === activeShift.id ? updatedRecord : r)),
      updatedAt: Date.now(),
    });
    if (nfcRequired && nfcOk) {
      clearNfcSessionToken();
    }
    setConfirmAction(null);
    setJustCompletedMsg(
      `✅ ${formatTimeOnly(nowIso)} 퇴근 기록 완료! (총 ${formatDuration(durationMinutes)})`
    );
    setTimeout(() => setJustCompletedMsg(null), 8000);
    soundManager.playSaveSuccess();

    const authTag =
      pendingAuthMethod === 'NFC'
        ? ' · 🏷️ 매장 NFC 인증'
        : pendingAuthMethod === 'PIN_FALLBACK'
        ? ' · 🔑 비밀번호 대체 인증'
        : '';
    onSendDiscord(
      `🌙 **[퇴근 기록]** — ${formatKstDateTime()}\n• **근무자**: ${workerName}\n• **근무 시간**: ${formatTimeOnly(activeShift.clockInAt)} ~ ${formatTimeOnly(nowIso)} (**${formatDuration(durationMinutes)}**)${authTag}`
    );
    onToast('🌙 퇴근 기록 완료!', `총 근무 ${formatDuration(durationMinutes)}`);
  };

  return (
    <div
      className={`rounded-3xl p-4 border shadow-sm space-y-3 transition-all ${
        activeShift
          ? 'bg-emerald-50/75 border-emerald-300'
          : 'bg-amber-50/70 border-amber-200'
      }`}
    >
      {/* 상단 상태 헤더 */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
              activeShift ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white'
            }`}
          >
            {activeShift ? <CheckCircle2 className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-sm font-extrabold text-ink">
                {activeShift ? '출근 완료 · 근무 중' : '출퇴근 기록'}
              </span>
              {activeShift ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  기록됨
                </span>
              ) : (
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900">
                  출근 전
                </span>
              )}
            </div>
            <p className="text-[11px] font-semibold text-ink-soft truncate mt-0.5 tabular">
              {activeShift
                ? `출근 ${formatTimeOnly(activeShift.clockInAt)} · 경과 ${formatDuration(elapsedMinutes)}`
                : todayCompletedShift
                ? `오늘 근무 완료 (${formatTimeOnly(todayCompletedShift.clockInAt)} ~ ${formatTimeOnly(todayCompletedShift.clockOutAt!)} · ${formatDuration(todayCompletedShift.durationMinutes)})`
                : `현재 시각 ${formatTimeOnly(new Date(nowMs).toISOString())} (KST)`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          className="px-2.5 py-1.5 rounded-xl bg-white/85 hover:bg-white border border-line text-[11px] font-bold text-ink-soft flex items-center gap-1 shrink-0"
        >
          <History className="w-3.5 h-3.5" />
          <span>기록</span>
          {showHistory ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      </div>

      {/* 방금 출근/퇴근 완료 시 명확한 확인 배너 */}
      {justCompletedMsg && (
        <div className="px-3.5 py-2.5 rounded-2xl bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-2 shadow-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{justCompletedMsg}</span>
        </div>
      )}

      {/* NFC 인증 상태 배지 */}
      {nfcRequired && (
        <div
          className={`px-3 py-2 rounded-2xl text-[11px] font-bold flex items-center justify-between gap-2 border ${
            nfcSession.verified
              ? 'bg-emerald-100/80 border-emerald-300 text-emerald-900'
              : 'bg-white/90 border-amber-300 text-amber-900'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            {nfcSession.verified
              ? `매장 NFC 인증됨 (${formatRemainingSec(nfcSession.remainingSeconds)} 유효)`
              : '매장 카운터 NFC 스티커 태그 필요'}
          </span>
          {!nfcSession.verified && supportsWebNfc && (
            <button
              type="button"
              onClick={() => handleStartWebNfcScan(activeShift ? 'OUT' : 'IN')}
              disabled={isScanningNfc}
              className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[10px] font-extrabold shrink-0"
            >
              {isScanningNfc ? '스캔 중...' : 'NFC 태그'}
            </button>
          )}
        </div>
      )}

      {/* 메인 원터치 출근/퇴근 버튼 (오클릭 방지 확인 모달 연결) */}
      {!activeShift ? (
        <button
          type="button"
          onClick={() => handleRequestAction('IN')}
          className="w-full h-13 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 active:scale-[0.99] text-white font-extrabold text-base shadow-sm transition-all flex items-center justify-center gap-2"
        >
          <Sun className="w-5 h-5" />
          <span>
            {nfcRequired && !nfcSession.verified
              ? 'NFC 태그 후 출근하기'
              : '출근하기 (현재 시각 기록)'}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => handleRequestAction('OUT')}
          className="w-full h-13 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white font-extrabold text-base shadow-sm transition-all flex items-center justify-center gap-2"
        >
          <Moon className="w-5 h-5" />
          <span>
            {nfcRequired && !nfcSession.verified
              ? 'NFC 태그 후 퇴근하기'
              : '퇴근하기 (근무 종료 기록)'}
          </span>
        </button>
      )}

      {/* 최근 내 출퇴근 기록 접이식 목록 */}
      {showHistory && (
        <div className="pt-2 border-t border-line/70 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-bold text-ink-soft px-1">
            <span>내 최근 출퇴근 기록</span>
            <span className="text-[10px] text-ink-faint">최근 6건</span>
          </div>
          {recentMyShifts.length === 0 ? (
            <p className="text-xs text-ink-faint py-3 text-center bg-white/60 rounded-2xl">
              아직 기록된 출퇴근 내역이 없습니다.
            </p>
          ) : (
            <div className="space-y-1.5">
              {recentMyShifts.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/85 border border-line/70 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-ink tabular">{s.dateKey}</span>
                    <span className="text-ink-soft tabular">
                      {formatTimeOnly(s.clockInAt)} ~ {s.clockOutAt ? formatTimeOnly(s.clockOutAt) : '근무 중'}
                    </span>
                  </div>
                  <span
                    className={`font-extrabold tabular shrink-0 ${
                      s.clockOutAt ? 'text-emerald-700' : 'text-amber-600'
                    }`}
                  >
                    {s.clockOutAt ? formatDuration(s.durationMinutes) : '진행 중'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 실수(오클릭) 방지 2단계 확인 모달 */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-[80] bg-ink/55 backdrop-blur-[2px] flex items-center justify-center p-5"
          onClick={() => setConfirmAction(null)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-line space-y-4 animate-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
                  confirmAction === 'IN' ? 'bg-amber-100 text-amber-600' : 'bg-indigo-100 text-indigo-600'
                }`}
              >
                {confirmAction === 'IN' ? <Sun className="w-6 h-6" /> : <Moon className="w-6 h-6" />}
              </div>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="w-8 h-8 rounded-full hover:bg-sunken flex items-center justify-center text-ink-faint"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <h3 className="text-lg font-extrabold text-ink">
                {confirmAction === 'IN' ? '정말 출근을 기록할까요?' : '정말 퇴근을 기록할까요?'}
              </h3>
              <p className="text-xs text-ink-soft mt-1">
                실수로 누르신 경우 아래 [취소]를 눌러주세요.
              </p>
            </div>

            <div className="bg-canvas rounded-2xl p-3.5 border border-line space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-ink-soft">근무자</span>
                <strong className="text-ink font-extrabold">{workerName} 님</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-soft">
                  {confirmAction === 'IN' ? '출근 기록 시각' : '퇴근 기록 시각'}
                </span>
                <strong className="text-ink font-extrabold tabular">
                  <Clock className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
                  {formatTimeOnly(new Date().toISOString())} (KST)
                </strong>
              </div>
              {confirmAction === 'OUT' && activeShift && (
                <div className="flex items-center justify-between pt-1.5 border-t border-line/70">
                  <span className="text-ink-soft">총 근무시간</span>
                  <strong className="text-indigo-700 font-extrabold tabular">
                    {formatTimeOnly(activeShift.clockInAt)} ~ {formatTimeOnly(new Date().toISOString())} ({formatDuration(Math.max(1, elapsedMinutes))})
                  </strong>
                </div>
              )}
              {pendingAuthMethod === 'NFC' && (
                <div className="flex items-center justify-between pt-1.5 border-t border-line/70 text-emerald-700 font-bold">
                  <span>인증 방식</span>
                  <span>✅ 매장 NFC 스티커 인증</span>
                </div>
              )}
              {pendingAuthMethod === 'PIN_FALLBACK' && (
                <div className="flex items-center justify-between pt-1.5 border-t border-line/70 text-amber-700 font-bold">
                  <span>인증 방식</span>
                  <span>🔑 근무자 비밀번호 대체 인증</span>
                </div>
              )}
            </div>

            {/* 출근 후 5분 이내 실수 퇴근 경고 */}
            {confirmAction === 'OUT' && elapsedMinutes < 5 && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>
                  출근하신 지 {elapsedMinutes}분밖에 지나지 않았습니다! 실수로 퇴근 버튼을 누르신 게 아닌지 꼭 확인해 주세요.
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="h-12 rounded-2xl bg-sunken hover:bg-line/70 text-ink-soft font-extrabold text-sm"
              >
                취소
              </button>
              <button
                type="button"
                onClick={confirmAction === 'IN' ? executeClockIn : executeClockOut}
                className={`h-12 rounded-2xl text-white font-extrabold text-sm shadow-sm ${
                  confirmAction === 'IN'
                    ? 'bg-amber-500 hover:bg-amber-600'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {confirmAction === 'IN' ? '✅ 출근 기록' : '✅ 퇴근 기록'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* NFC 태그 안내 모달 (NFC 필수 모드일 때 미인증 상태에서 버튼 클릭 시) */}
      {showNfcGuide && (
        <div
          className="fixed inset-0 z-[80] bg-ink/55 backdrop-blur-[2px] flex items-center justify-center p-5"
          onClick={() => {
            setShowNfcGuide(false);
            setIsScanningNfc(false);
          }}
        >
          <div
            className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-line space-y-4 animate-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Smartphone className="w-6 h-6" />
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowNfcGuide(false);
                  setIsScanningNfc(false);
                }}
                className="w-8 h-8 rounded-full hover:bg-sunken flex items-center justify-center text-ink-faint"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <h3 className="text-lg font-extrabold text-ink">매장 카운터 NFC 태그 필요</h3>
              <p className="text-xs text-ink-soft mt-1.5 leading-relaxed break-keep">
                출근과 퇴근 모두 <strong>매장 카운터 NFC 스티커</strong>에 휴대폰을 태그해야 기록할 수 있습니다.
              </p>
            </div>

            <div className="bg-canvas rounded-2xl p-3.5 border border-line space-y-2 text-xs text-ink-soft">
              <p>
                <strong className="text-ink">🍎 아이폰:</strong> 화면을 켠 상태로 휴대폰 상단을 카운터 NFC 스티커에 대고, 상단 알림을 눌러 접속해 주세요.
              </p>
              <p>
                <strong className="text-ink">🤖 안드로이드:</strong> 상단바에서 NFC를 <strong>기본 모드</strong>로 켠 뒤 아래 스캔 버튼을 누르거나 스티커에 바로 대주세요.
              </p>
            </div>

            {nfcError && (
              <p className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {nfcError}
              </p>
            )}

            <div className="space-y-2">
              {supportsWebNfc && (
                <button
                  type="button"
                  onClick={() => handleStartWebNfcScan(pendingNfcAction)}
                  disabled={isScanningNfc}
                  className="w-full h-12 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm disabled:opacity-60"
                >
                  {isScanningNfc ? '📡 스티커에 휴대폰을 대주세요...' : '📲 안드로이드 NFC 스캔 시작'}
                </button>
              )}

              {/* NFC 미인식 대비: 근무자 비밀번호 대체 인증 서브 기능 */}
              <div className="pt-2 border-t border-line/70">
                {!showPinFallback ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowPinFallback(true);
                      setFallbackPinError('');
                    }}
                    className="w-full py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-extrabold transition-colors"
                  >
                    🔑 NFC가 안 먹나요? 비밀번호로 출퇴근하기
                  </button>
                ) : (
                  <form onSubmit={handlePinFallbackSubmit} className="space-y-2 bg-amber-50/70 border border-amber-200 rounded-2xl p-3">
                    <p className="text-[11px] font-bold text-amber-900">
                      🔑 본인 근무자 비밀번호(전화번호 뒷자리 4자리) 입력
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="password"
                        pattern="[0-9]*"
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="4자리"
                        value={fallbackPinInput}
                        onChange={(e) => {
                          setFallbackPinInput(e.target.value);
                          setFallbackPinError('');
                        }}
                        className="flex-1 h-10 px-3 rounded-xl bg-white border border-amber-300 text-center font-mono text-base tracking-[0.35em] focus:outline-none focus:ring-2 focus:ring-amber-400"
                        autoFocus
                      />
                      <button
                        type="submit"
                        disabled={!fallbackPinInput.trim()}
                        className="px-4 h-10 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold disabled:opacity-50 shrink-0"
                      >
                        확인
                      </button>
                    </div>
                    {fallbackPinError && (
                      <p className="text-[11px] font-bold text-rose-600">{fallbackPinError}</p>
                    )}
                  </form>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowNfcGuide(false);
                  setIsScanningNfc(false);
                  setShowPinFallback(false);
                }}
                className="w-full h-11 rounded-2xl bg-sunken hover:bg-line/70 text-ink-soft font-bold text-sm"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// 하위 호환용 래퍼
export const ShiftAttendancePanel: React.FC<
  QuickAttendanceCardProps & { onOpenTempCheck?: () => void }
> = (props) => <QuickAttendanceCard {...props} />;
