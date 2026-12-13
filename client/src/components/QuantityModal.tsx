import React, { useMemo, useState } from 'react';
import { Plus, Minus, X } from 'lucide-react';
import { Product } from '../types';
import { cleanWorkerProductName } from '../utils/productNameFormat';
import { ProductThumbnail } from './ProductThumbnail';
import {
  buildStockButtons,
  getStockButtonGridClass,
  isStockInBucket,
} from '../utils/stockBuckets';

interface QuantityModalProps {
  barcode: string;
  product?: Product;
  initialQuantity?: number;
  onSave: (quantity: number) => void;
  onClose: () => void;
}

export const QuantityModal: React.FC<QuantityModalProps> = ({
  barcode,
  product,
  initialQuantity = 1,
  onSave,
  onClose,
}) => {
  const [inputText, setInputText] = useState<string>(String(initialQuantity));
  const [previewImg, setPreviewImg] = useState<{ url: string; name: string } | null>(null);
  const cleanName = product ? cleanWorkerProductName(product.name) : '미등록 상품';

  const parsedQty = inputText.trim() === '' ? null : Math.max(0, parseInt(inputText, 10));
  const isValid = parsedQty !== null && !Number.isNaN(parsedQty);
  const quantity = isValid ? parsedQty : 0;

  const targetStock = product?.targetStock ?? 1;
  const minOrderQty = Math.max(1, product?.minOrderQty ?? 1);
  const shortage = Math.max(0, targetStock - quantity);
  const stockButtons = useMemo(
    () => buildStockButtons(targetStock, minOrderQty),
    [targetStock, minOrderQty]
  );

  const setExactQty = (next: number) => {
    setInputText(String(Math.max(0, next)));
  };

  const handleAdjust = (delta: number) => {
    setExactQty(quantity + delta);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = e.target.value.replace(/[^0-9]/g, '');
    if (cleaned === '') {
      setInputText('');
      return;
    }
    setInputText(cleaned.replace(/^0+(?=\d)/, ''));
  };

  const handleSubmit = () => {
    if (!isValid) return;
    onSave(parsedQty);
  };

  const statusMeta = !isValid
    ? { cls: 'bg-sunken text-ink-faint', text: '수량을 입력해 주세요' }
    : parsedQty === 0
      ? { cls: 'bg-brick-soft text-brick', text: '품절' }
      : shortage > 0
        ? { cls: 'bg-clay-soft text-clay', text: '재고 부족' }
        : { cls: 'bg-sage-50 text-sage-deep', text: '재고 충분' };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/25 backdrop-blur-[2px] p-0 sm:p-4">
      <div className="bg-surface rounded-t-3xl sm:rounded-3xl w-full max-w-sm shadow-xl animate-rise overflow-hidden">
        {/* 상단 상품 정보 (목표 재고 1회만 깔끔하게 표기) */}
        <div className="px-6 pt-6 pb-4 flex justify-between items-start gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <ProductThumbnail
              barcode={product?.barcode || barcode}
              name={cleanName}
              vendor={product?.vendor}
              category={product?.category}
              sizeClass="w-14 h-14"
              onPreview={(url, name) => setPreviewImg({ url, name })}
            />
            <div className="min-w-0">
              <h2 className="text-[17px] font-bold text-ink leading-snug break-keep">
                {cleanName}
              </h2>
              <p className="mt-1 text-[13px] text-ink-faint tabular">
                {product ? `목표 재고 ${targetStock}개` : barcode}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="w-9 h-9 -mr-2 -mt-1 rounded-full text-ink-faint hover:text-ink hover:bg-sunken flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="h-px bg-line/70 mx-6" />

        <div className="px-6 pt-5 pb-6 space-y-5">
          {/* 수량 조절 + 인라인 상태 배지 */}
          <div>
            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => handleAdjust(-1)}
                aria-label="수량 감소"
                className="w-14 h-14 rounded-full bg-sunken hover:bg-line text-ink flex items-center justify-center shrink-0 transition-colors active:scale-95"
              >
                <Minus className="w-5 h-5" />
              </button>

              <div className="text-center min-w-0">
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={inputText}
                  onChange={handleInputChange}
                  placeholder="0"
                  aria-label="현재 재고 수량"
                  className="w-28 text-center text-[52px] leading-none font-bold text-ink bg-transparent focus:outline-none tabular placeholder:text-line-strong"
                />
                <p className="mt-1.5 text-[12px] text-ink-faint">현재 재고</p>
              </div>

              <button
                type="button"
                onClick={() => handleAdjust(1)}
                aria-label="수량 증가"
                className="w-14 h-14 rounded-full bg-sage-50 hover:bg-sage-100 text-sage flex items-center justify-center shrink-0 transition-colors active:scale-95"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-3 flex justify-center">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition-colors ${statusMeta.cls}`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-current" />
                {statusMeta.text}
              </span>
            </div>
          </div>

          {/* 목표 재고 · 발주 단위 기반 순수 숫자/범위 버튼 (목표+1 여유 재고 포함) */}
          <div className={`grid gap-2 ${getStockButtonGridClass(stockButtons.length)}`}>
            {stockButtons.map((btn) => {
              const isSelected = isValid && isStockInBucket(parsedQty, btn);
              const isZeroBucket = btn.minStock === 0;
              return (
                <button
                  key={btn.label}
                  type="button"
                  onClick={() => setExactQty(btn.value)}
                  className={`h-11 rounded-xl text-sm font-bold transition-all tabular active:scale-95 ${
                    isSelected
                      ? 'bg-ink text-white shadow-xs'
                      : isZeroBucket
                        ? 'bg-brick-soft hover:bg-brick/15 text-brick'
                        : 'bg-sunken hover:bg-line text-ink-soft'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          {/* 하단 단일 저장 버튼 (오터치 원천 차단) */}
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!isValid}
            className="w-full py-4 rounded-2xl bg-sage hover:bg-sage-deep disabled:bg-line disabled:text-ink-faint text-white font-bold text-base transition-colors shadow-sm active:scale-[0.99]"
          >
            {!isValid
              ? '수량을 입력해 주세요'
              : parsedQty === 0
                ? '품절 (0개) 저장'
                : `${parsedQty}개 저장`}
          </button>
        </div>
      </div>

      {previewImg && (
        <div
          className="fixed inset-0 z-60 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <div
            className="bg-white rounded-3xl p-4 max-w-xs w-full space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-ink truncate">{previewImg.name}</p>
              <button
                type="button"
                onClick={() => setPreviewImg(null)}
                className="w-8 h-8 rounded-full bg-sunken flex items-center justify-center text-ink-soft"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-square bg-white rounded-2xl overflow-hidden flex items-center justify-center">
              <img src={previewImg.url} alt={previewImg.name} className="w-full h-full object-contain" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
