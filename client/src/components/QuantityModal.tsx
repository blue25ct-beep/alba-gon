import React, { useState } from 'react';
import { Plus, Minus, X } from 'lucide-react';
import { Product } from '../types';
import { cleanWorkerProductName } from '../utils/productNameFormat';
import { ProductThumbnail } from './ProductThumbnail';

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
  const [quantity, setQuantity] = useState<number>(initialQuantity);
  const [previewImg, setPreviewImg] = useState<{ url: string; name: string } | null>(null);
  const cleanName = product ? cleanWorkerProductName(product.name) : '미등록 상품';

  const targetStock = product?.targetStock ?? 1;
  const shortage = Math.max(0, targetStock - quantity);

  const handleAdjust = (delta: number) => {
    setQuantity((prev) => Math.max(0, prev + delta));
  };

  const handleSubmit = () => {
    onSave(quantity);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/25 backdrop-blur-[2px] p-0 sm:p-4">
      <div className="bg-surface rounded-t-3xl sm:rounded-3xl w-full max-w-sm shadow-xl animate-rise">
        <div className="p-6 pb-0 flex justify-between items-start gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <ProductThumbnail
              barcode={product?.barcode || barcode}
              name={cleanName}
              vendor={product?.vendor}
              category={product?.category}
              sizeClass="w-16 h-16"
              onPreview={(url, name) => setPreviewImg({ url, name })}
            />
            <div className="min-w-0">
              <p className="text-[12px] text-ink-faint tabular">{barcode}</p>
              <h2 className="mt-0.5 text-lg font-bold text-ink leading-snug break-keep">
                {cleanName}
              </h2>
              {product && (
                <p className="mt-1 text-[12px] text-ink-faint">
                  목표 재고 {targetStock}개
                </p>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="닫기"
            className="w-9 h-9 -mr-2 -mt-1 rounded-full text-ink-faint hover:text-ink hover:bg-sunken flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {/* 현재 재고 상태 배너 */}
          <div className={`p-3.5 rounded-2xl border text-sm transition-all ${
            quantity === 0
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : shortage > 0
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}>
            <div className="flex justify-between items-center font-bold">
              <span>
                {quantity === 0
                  ? '🔴 품절 (재고 0개)'
                  : shortage > 0
                  ? `🟡 재고 부족 (${shortage}개 부족)`
                  : '🟢 재고 충분'}
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-white/80 border border-current font-semibold">
                목표 {targetStock}개
              </span>
            </div>
          </div>

          {/* 수량 조정 */}
          <div className="flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => handleAdjust(-1)}
              aria-label="수량 감소"
              className="w-14 h-14 rounded-full bg-sunken hover:bg-line text-ink flex items-center justify-center shrink-0 transition-colors"
            >
              <Minus className="w-5 h-5" />
            </button>

            <div className="text-center min-w-0">
              <input
                type="number"
                min="0"
                value={quantity}
                onChange={(e) => setQuantity(Math.max(0, parseInt(e.target.value) || 0))}
                aria-label="재고 수량"
                className="w-28 text-center text-5xl font-semibold text-ink bg-transparent focus:outline-none tabular"
              />
              <p className="mt-1 text-[13px] text-ink-faint">현재 재고 (낱개)</p>
            </div>

            <button
              type="button"
              onClick={() => handleAdjust(1)}
              aria-label="수량 증가"
              className="w-14 h-14 rounded-full bg-sage-50 hover:bg-sage-100 text-sage flex items-center justify-center shrink-0 transition-colors"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>

          {/* 자주 쓰는 값 */}
          <div className="grid grid-cols-4 gap-2">
            {[
              { label: '품절(0)', val: 0, setExact: true },
              { label: '+1', val: 1 },
              { label: '+5', val: 5 },
              { label: '+10', val: 10 },
            ].map((btn) => (
              <button
                key={btn.label}
                type="button"
                onClick={() => (btn.setExact ? setQuantity(0) : handleAdjust(btn.val))}
                className="h-11 rounded-xl bg-sunken hover:bg-line text-sm font-medium text-ink-soft transition-colors tabular"
              >
                {btn.label}
              </button>
            ))}
          </div>

          {/* 원터치 품절 바로 저장 + 수량 저장 */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => onSave(0)}
              className="w-full py-3.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-sm transition-colors shadow-xs active:scale-[0.99]"
            >
              🔴 품절 (0개) 바로 저장
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              className="w-full py-4 rounded-full bg-sage hover:bg-sage-deep text-white font-bold text-base transition-colors shadow-sm"
            >
              {quantity}개 저장하고 다음 스캔
            </button>
          </div>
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
