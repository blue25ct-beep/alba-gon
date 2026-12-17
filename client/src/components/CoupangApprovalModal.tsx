import React, { useState, useEffect } from 'react';
import { X, AlertTriangle, ShoppingCart, ExternalLink, CheckCircle2, Truck } from 'lucide-react';
import { CoupangCandidate, CoupangCheckResponse } from '../types';

interface CoupangApprovalModalProps {
  isOpen: boolean;
  data: CoupangCheckResponse | null;
  orderQty: number;
  isSubmitting: boolean;
  onClose: () => void;
  onApprove: (payload: {
    candidate: CoupangCandidate;
    newCost: number;
    updateCost: boolean;
    packQty: number;
  }) => void;
  onOpenDirectSearch: (url: string) => void;
}

export const CoupangApprovalModal: React.FC<CoupangApprovalModalProps> = ({
  isOpen,
  data,
  orderQty,
  isSubmitting,
  onClose,
  onApprove,
  onOpenDirectSearch,
}) => {
  const candidates = data?.candidates || [];
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [newCostInput, setNewCostInput] = useState<string>('');
  const [packQtyInput, setPackQtyInput] = useState<number>(1);

  useEffect(() => {
    if (isOpen && candidates.length > 0) {
      setSelectedIdx(0);
      setNewCostInput(String(candidates[0].effectiveUnitCost));
      setPackQtyInput(candidates[0].packQty || 1);
    }
  }, [isOpen, data]);

  if (!isOpen || !data) return null;

  const selected = candidates[selectedIdx] || data.best || null;
  const prevCost = data.targetCost || 0;
  const parsedNewCost = Math.max(0, Math.round(Number(newCostInput) || 0));
  const isUnregistered = data.reason === 'UNREGISTERED_COST' || prevCost <= 0;
  const diffAmount = selected && prevCost > 0 ? selected.effectiveUnitCost - prevCost : 0;
  const diffPct =
    selected && prevCost > 0
      ? Number((((selected.effectiveUnitCost - prevCost) / prevCost) * 100).toFixed(1))
      : null;

  const handleSelectCandidate = (idx: number) => {
    setSelectedIdx(idx);
    const c = candidates[idx];
    if (c) {
      setNewCostInput(String(c.effectiveUnitCost));
      setPackQtyInput(c.packQty || 1);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50 backdrop-blur-sm animate-fade-in">
      <div className="bg-canvas border border-ink/10 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-ink/10 flex items-start justify-between gap-3 bg-amber-50/70">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-ink text-base">
                {isUnregistered
                  ? '쿠팡 입고가 최초 등록 결재 요청'
                  : '쿠팡 입고가 인상 감지 — 사장님 결재 필요'}
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">
                {data.productName} (발주 수량 {orderQty}개 · 자동 담기 허용 한도 +3%)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-lg text-ink-faint hover:bg-ink/5 hover:text-ink"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Price Comparison Summary */}
          {selected && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-xl border border-ink/10 bg-canvas-subtle">
                <p className="text-[11px] text-ink-faint">기존 우리 입고가 (개당)</p>
                <p className="text-lg font-bold text-ink mt-0.5 tabular">
                  {prevCost > 0 ? `${prevCost.toLocaleString()}원` : '미등록/오류'}
                </p>
                {prevCost > 0 && (
                  <p className="text-[11px] text-ink-faint mt-0.5">
                    +3% 자동 한도: {Math.floor(prevCost * 1.03).toLocaleString()}원
                  </p>
                )}
              </div>

              <div className="p-3 rounded-xl border border-rose-200 bg-rose-50/60">
                <p className="text-[11px] text-rose-700 font-medium">
                  쿠팡 실입고가 (배송비 포함)
                </p>
                <p className="text-lg font-bold text-rose-700 mt-0.5 tabular">
                  {selected.effectiveUnitCost.toLocaleString()}원
                </p>
                <p className="text-[11px] text-rose-600 mt-0.5">
                  상품 {selected.productUnitPrice.toLocaleString()}원
                  {selected.shippingFee > 0
                    ? ` + 배송비 분담 ${selected.shippingPerUnit.toLocaleString()}원`
                    : ' (무료배송)'}
                </p>
              </div>

              <div className="p-3 rounded-xl border border-ink/10 bg-canvas-subtle">
                <p className="text-[11px] text-ink-faint">입고가 대비 변동</p>
                <p className="text-lg font-bold text-amber-700 mt-0.5 tabular">
                  {diffPct !== null
                    ? `${diffAmount >= 0 ? '+' : ''}${diffAmount.toLocaleString()}원 (${
                        diffPct >= 0 ? '+' : ''
                      }${diffPct}%)`
                    : '신규 등록'}
                </p>
                <p className="text-[11px] text-ink-faint mt-0.5">
                  총 결제 예상: {selected.totalOrderCost.toLocaleString()}원 ({selected.totalUnits}개)
                </p>
              </div>
            </div>
          )}

          {/* Candidate List */}
          <div>
            <p className="text-xs font-semibold text-ink-muted mb-2">
              쿠팡 최저 실입고가 후보 (배송비 포함 개당 단가순)
            </p>
            <div className="space-y-2">
              {candidates.map((c, idx) => {
                const isSelected = idx === selectedIdx;
                return (
                  <div
                    key={`${c.url}_${idx}`}
                    onClick={() => handleSelectCandidate(idx)}
                    className={`p-3 rounded-xl border cursor-pointer transition-all ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/50 ring-1 ring-blue-500/30'
                        : 'border-ink/10 bg-canvas hover:bg-canvas-subtle'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                              c.isRocket
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-stone-100 text-stone-700'
                            }`}
                          >
                            {c.isRocket ? '로켓배송 · 무료' : '일반배송'}
                          </span>
                          {!c.isRocket && c.shippingFee > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                              <Truck className="w-3 h-3" />
                              배송비 {c.shippingFee.toLocaleString()}원 포함
                            </span>
                          )}
                          <span className="text-[11px] text-ink-faint">
                            {c.packSize}개입 × {c.packQty}세트 = 총 {c.totalUnits}개
                          </span>
                        </div>
                        <p className="text-sm font-medium text-ink mt-1 line-clamp-2">{c.title}</p>
                        <div className="flex items-center gap-3 mt-1 text-xs text-ink-muted">
                          <span>팩 가격: {c.packPrice.toLocaleString()}원</span>
                          <span>총액: {c.totalOrderCost.toLocaleString()}원</span>
                          <a
                            href={c.url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-0.5 text-blue-600 hover:underline"
                          >
                            상품 보기 <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-base font-bold text-ink tabular">
                          {c.effectiveUnitCost.toLocaleString()}원
                        </p>
                        <p className="text-[10px] text-ink-faint">개당 실입고가</p>
                        {isSelected && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] text-blue-600 font-semibold mt-1">
                            <CheckCircle2 className="w-3.5 h-3.5" /> 선택됨
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Approval Cost & Pack Qty Input */}
          {selected && (
            <div className="p-3.5 rounded-xl border border-ink/10 bg-canvas-subtle grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                  반영할 새 입고가 (개당, 원)
                </label>
                <input
                  type="number"
                  min={0}
                  value={newCostInput}
                  onChange={(e) => setNewCostInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-ink/15 bg-canvas text-sm font-bold text-ink tabular focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <p className="text-[11px] text-ink-faint mt-1">
                  배송비 분담분({selected.shippingPerUnit.toLocaleString()}원)이 이미 포함된 개당 실입고가입니다.
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink mb-1">
                  쿠팡 장바구니 담을 세트 수 ({selected.packSize}개입 기준)
                </label>
                <input
                  type="number"
                  min={1}
                  value={packQtyInput}
                  onChange={(e) => setPackQtyInput(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  className="w-full px-3 py-2 rounded-lg border border-ink/15 bg-canvas text-sm font-bold text-ink tabular focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <p className="text-[11px] text-ink-faint mt-1">
                  총 {(selected.packSize * packQtyInput).toLocaleString()}개 담김 (필요 수량 {orderQty}개)
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-ink/10 bg-canvas-subtle flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => data.searchUrl && onOpenDirectSearch(data.searchUrl)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-ink-muted hover:bg-ink/5 border border-ink/10"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            보류 (쿠팡 직접 열기)
          </button>

          <div className="flex items-center gap-2">
            {selected && !isUnregistered && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() =>
                  onApprove({
                    candidate: selected,
                    newCost: prevCost,
                    updateCost: false,
                    packQty: packQtyInput,
                  })
                }
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-ink bg-canvas border border-ink/15 hover:bg-ink/5 disabled:opacity-50"
              >
                입고가 유지 · 이번만 담기
              </button>
            )}

            {selected && (
              <button
                type="button"
                disabled={isSubmitting || parsedNewCost <= 0}
                onClick={() =>
                  onApprove({
                    candidate: selected,
                    newCost: parsedNewCost,
                    updateCost: true,
                    packQty: packQtyInput,
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-sm disabled:opacity-50"
              >
                <ShoppingCart className="w-4 h-4" />
                {isSubmitting
                  ? '장바구니 담는 중...'
                  : `결재 승인 · ${parsedNewCost.toLocaleString()}원으로 수정 후 담기`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
