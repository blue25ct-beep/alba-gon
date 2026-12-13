import React, { useEffect, useMemo, useState } from 'react';
import { Check, RotateCcw, Send, Droplets, AlertCircle } from 'lucide-react';
import {
  MON_THU_CHECK_ITEMS,
  MON_THU_GROUPS,
  MonThuCheckItem,
  getMonThuSlotForDay,
  getWeekMondayKey,
  resolveMonThuTargetCount,
} from '../data/monThuCheckConfig';
import { Product } from '../types';
import { getBusinessDateKey, getBusinessDateParts } from '../utils/businessDay';
import { soundManager } from '../services/sound';
import { ProductThumbnail } from './ProductThumbnail';

const MON_THU_DRAFT_KEY = 'albagom_mon_thu_draft_v1';

interface MonThuDraft {
  dateKey: string;
  waterRestockedConfirmed: boolean;
  counts: Record<string, number>;
}

function readDraft(): MonThuDraft {
  const today = getBusinessDateKey();
  try {
    const raw = localStorage.getItem(MON_THU_DRAFT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MonThuDraft;
      if (parsed && parsed.dateKey === today && typeof parsed.counts === 'object') {
        return {
          dateKey: today,
          waterRestockedConfirmed: Boolean(parsed.waterRestockedConfirmed),
          counts: parsed.counts || {},
        };
      }
    }
  } catch {}
  return { dateKey: today, waterRestockedConfirmed: false, counts: {} };
}

function writeDraft(draft: MonThuDraft): void {
  try {
    localStorage.setItem(MON_THU_DRAFT_KEY, JSON.stringify(draft));
  } catch {}
}

export function clearMonThuDraft(): void {
  try {
    localStorage.removeItem(MON_THU_DRAFT_KEY);
  } catch {}
}

interface MonThuCheckPanelProps {
  products?: Product[];
  onSubmitMonThuCheck: (payload: {
    counts: Record<string, number>;
    waterRestockedConfirmed: boolean;
    slot: 'monday' | 'thursday';
    weekKey: string;
    dateKey: string;
    dayOfWeek: number;
  }) => void;
  onPreviewImage?: (url: string, name: string) => void;
  alreadySubmittedToday?: boolean;
}

/**
 * 상온(YOUNME) 내 월·목 정기체크 패널 (생수 5 + 팬티 13 + 삼선슬리퍼 6 = 24종)
 * - 절대 블라인드 원칙: 이전(월요일) 입력 숫자는 근무자 화면에 일절 노출하지 않음
 * - 생수 체크 전 "워크인 쿨러(낱개) 및 상온 진열대(낱개) 보충 완료" 체크박스 필수 확인
 */
export const MonThuCheckPanel: React.FC<MonThuCheckPanelProps> = ({
  products,
  onSubmitMonThuCheck,
  onPreviewImage,
  alreadySubmittedToday = false,
}) => {
  const biz = useMemo(() => getBusinessDateParts(), []);
  const slot = getMonThuSlotForDay(biz.dayOfWeek);
  const weekKey = getWeekMondayKey();
  const isMonOrThu = biz.dayOfWeek === 1 || biz.dayOfWeek === 4;
  const dowLabels = ['일', '월', '화', '수', '목', '금', '토'];

  const initialDraft = useMemo(() => readDraft(), []);
  const [waterRestockedConfirmed, setWaterRestockedConfirmed] = useState<boolean>(
    initialDraft.waterRestockedConfirmed
  );
  const [counts, setCounts] = useState<Record<string, number>>(initialDraft.counts);

  useEffect(() => {
    writeDraft({
      dateKey: biz.dateKey,
      waterRestockedConfirmed,
      counts,
    });
  }, [biz.dateKey, waterRestockedConfirmed, counts]);

  const checkedCount = useMemo(
    () => MON_THU_CHECK_ITEMS.filter((it) => counts[it.barcode] !== undefined).length,
    [counts]
  );
  const totalCount = MON_THU_CHECK_ITEMS.length;
  const allChecked = checkedCount === totalCount && waterRestockedConfirmed;

  const groupedItems = useMemo(() => {
    const map: Record<string, MonThuCheckItem[]> = {};
    for (const g of MON_THU_GROUPS) map[g.id] = [];
    for (const baseItem of MON_THU_CHECK_ITEMS) {
      const targetCount = resolveMonThuTargetCount(baseItem, products);
      map[baseItem.group].push({
        ...baseItem,
        targetCount,
        buttonMax: targetCount + 1,
      });
    }
    return map;
  }, [products]);

  const handleSelectCount = (barcode: string, val: number) => {
    soundManager.playScanSuccess();
    setCounts((prev) => ({ ...prev, [barcode]: val }));
  };

  const handleReset = () => {
    if (!confirm('입력 중인 정기체크 숫자를 모두 초기화할까요?')) return;
    setCounts({});
    setWaterRestockedConfirmed(false);
    clearMonThuDraft();
  };

  const handleSubmit = () => {
    if (!waterRestockedConfirmed) {
      alert('생수 체크 전 "워크인 쿨러(낱개) 및 상온 진열대(낱개) 보충 완료"를 먼저 체크해 주세요.');
      return;
    }
    const missing = MON_THU_CHECK_ITEMS.filter((it) => counts[it.barcode] === undefined);
    if (missing.length > 0) {
      alert(`아직 체크하지 않은 항목이 ${missing.length}개 있습니다.\n모든 항목(생수·팬티·슬리퍼)을 입력한 뒤 제출해 주세요.`);
      return;
    }

    onSubmitMonThuCheck({
      counts: { ...counts },
      waterRestockedConfirmed,
      slot,
      weekKey,
      dateKey: biz.dateKey,
      dayOfWeek: biz.dayOfWeek,
    });
  };

  return (
    <div className="space-y-4">
      {/* 상단 안내 카드 (블라인드 원칙: 이전 월요일 수치는 절대 노출하지 않음) */}
      <div
        className={`rounded-2xl p-4 border space-y-2 ${
          isMonOrThu
            ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
            : 'bg-surface border-line text-ink'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full ${
                slot === 'monday'
                  ? 'bg-blue-600 text-white'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {slot === 'monday' ? '1차 체크 (월)' : '2차 체크 (목)'}
            </span>
            <span className="font-extrabold text-sm">
              생수 · 팬티 · 삼선슬리퍼 정기체크
            </span>
          </div>
          <span className="text-xs font-bold tabular text-ink-soft">
            {checkedCount}/{totalCount}
          </span>
        </div>

        <p className="text-xs leading-relaxed opacity-90 break-keep">
          오늘({biz.month}/{biz.day} {dowLabels[biz.dayOfWeek]}요일) 기준 현재 매장 재고만 정확히 세어 눌러주세요.
          {!isMonOrThu && (
            <span className="block mt-1 text-amber-700 font-semibold">
              ※ 정기체크는 매주 <strong>월요일·목요일</strong> 진행 항목입니다. (필요 시 오늘도 입력 가능)
            </span>
          )}
        </p>

        {alreadySubmittedToday && (
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 bg-white/80 border border-emerald-200 rounded-xl px-3 py-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>오늘 정기체크 전송 완료됨 (수정 후 다시 전송 가능)</span>
          </div>
        )}
      </div>

      {/* 1. 생수 보충 필수 확인 게이트 */}
      <div className="bg-sky-50 border border-sky-200 rounded-2xl p-4 space-y-3">
        <div className="flex items-start gap-2.5">
          <Droplets className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-sky-950">생수 재고 확인 전 필수 보충</p>
            <p className="text-xs text-sky-900/80 mt-0.5 leading-relaxed break-keep">
              생수는 <strong>번들(묶음) 개수만</strong> 입력합니다. 먼저 <strong>워크인 쿨러(낱개)</strong>와 <strong>상온 진열대(낱개)</strong>를 가득 보충한 뒤 남은 번들을 세어 주세요!
            </p>
          </div>
        </div>

        <label
          className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all select-none ${
            waterRestockedConfirmed
              ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
              : 'bg-white text-sky-950 border-sky-300 hover:bg-sky-100/50'
          }`}
        >
          <input
            type="checkbox"
            checked={waterRestockedConfirmed}
            onChange={(e) => {
              soundManager.playScanSuccess();
              setWaterRestockedConfirmed(e.target.checked);
            }}
            className="w-5 h-5 accent-sky-600 rounded shrink-0"
          />
          <span className="text-xs font-extrabold leading-snug break-keep">
            워크인 쿨러(낱개) 및 상온 진열대(낱개) 보충을 완료했습니다
          </span>
        </label>
      </div>

      {/* 2. 그룹별 원터치 입력 카드 (생수 -> 팬티 4그룹 -> 삼선슬리퍼) */}
      {MON_THU_GROUPS.map((group) => {
        const items = groupedItems[group.id] || [];
        const isWaterLocked = group.section === 'WATER' && !waterRestockedConfirmed;
        const doneInGroup = items.filter((it) => counts[it.barcode] !== undefined).length;

        return (
          <div
            key={group.id}
            className={`bg-surface border border-line rounded-2xl overflow-hidden shadow-xs transition-opacity ${
              isWaterLocked ? 'opacity-55' : 'opacity-100'
            }`}
          >
            <div className="bg-sunken/70 px-4 py-2.5 border-b border-line flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="font-extrabold text-sm text-ink">{group.title}</h4>
                {group.subtitle && (
                  <p className="text-[11px] text-ink-faint mt-0.5">{group.subtitle}</p>
                )}
              </div>
              <span
                className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full tabular shrink-0 ${
                  doneInGroup === items.length
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    : 'bg-white text-ink-soft border border-line'
                }`}
              >
                {doneInGroup}/{items.length}
              </span>
            </div>

            {isWaterLocked && (
              <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs font-bold text-amber-800 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>위 보충 완료 체크박스를 먼저 눌러주세요</span>
              </div>
            )}

            <div className="divide-y divide-line">
              {items.map((item) => {
                const selected = counts[item.barcode];
                const values = Array.from({ length: item.buttonMax + 1 }, (_, i) => i);
                return (
                  <div key={item.barcode} className="p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ProductThumbnail
                          barcode={item.barcode}
                          name={item.fullName}
                          sizeClass="w-10 h-10"
                          onPreview={onPreviewImage}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-ink truncate">
                            {group.section === 'WATER' ? item.label : `${item.label}`}
                          </p>
                          <p className="text-[11px] text-ink-faint tabular">
                            목표 {item.targetCount}
                            {item.unitLabel}
                            {item.unitMultiplier > 1 ? ` (1번들=${item.unitMultiplier}병)` : ''}
                          </p>
                        </div>
                      </div>

                      {selected !== undefined && (
                        <span
                          className={`text-xs font-extrabold px-2.5 py-1 rounded-full tabular shrink-0 ${
                            selected < item.targetCount
                              ? 'bg-rose-100 text-rose-700 border border-rose-200'
                              : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {selected === item.buttonMax ? `${selected}${item.unitLabel}+` : `${selected}${item.unitLabel}`}
                        </span>
                      )}
                    </div>

                    <div
                      className="grid gap-1.5"
                      style={{ gridTemplateColumns: `repeat(${values.length}, minmax(0, 1fr))` }}
                    >
                      {values.map((v) => {
                        const isSelected = selected === v;
                        const isSufficient = v >= item.targetCount;
                        const label =
                          v === item.buttonMax
                            ? `${v}${item.section === 'WATER' ? '+' : '+'}`
                            : `${v}${item.section === 'WATER' ? '번들' : '개'}`;
                        return (
                          <button
                            key={v}
                            type="button"
                            disabled={isWaterLocked}
                            onClick={() => handleSelectCount(item.barcode, v)}
                            className={`h-10 rounded-xl text-xs font-extrabold border transition-all active:scale-95 disabled:cursor-not-allowed ${
                              isSelected
                                ? isSufficient
                                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                  : 'bg-rose-600 text-white border-rose-600 shadow-xs'
                                : isSufficient
                                  ? 'bg-emerald-50/60 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-rose-50/50 text-rose-700 border-rose-200 hover:bg-rose-100'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* 3. 하단 제출 / 초기화 바 */}
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={handleReset}
          className="h-12 px-4 rounded-2xl bg-sunken hover:bg-line text-ink-soft text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <RotateCcw className="w-4 h-4" />
          <span>초기화</span>
        </button>

        <button
          type="button"
          onClick={handleSubmit}
          className={`flex-1 h-12 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.99] ${
            allChecked
              ? 'bg-sage hover:bg-sage-deep text-white'
              : 'bg-ink/80 hover:bg-ink text-white'
          }`}
        >
          <Send className="w-4 h-4" />
          <span>
            {slot === 'monday'
              ? `생수 발주 + 월요일 1차 전송 (${checkedCount}/${totalCount})`
              : `생수 발주 + 목요일 2차 전송 (${checkedCount}/${totalCount})`}
          </span>
        </button>
      </div>
    </div>
  );
};
