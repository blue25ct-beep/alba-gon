import React, { useState, useEffect } from 'react';
import { Package } from 'lucide-react';

interface ProductThumbnailProps {
  barcode: string;
  name: string;
  vendor?: string;
  category?: string;
  sizeClass?: string;
  onPreview?: (url: string, name: string) => void;
}

/**
 * 상온(ambient)·주류(liquor) 공용 단품 사진 썸네일
 * - 깨진 이미지 아이콘 없이 자동 폴백(상온 <-> 주류 -> 기본 아이콘)
 * - loading="lazy" + decoding="async"로 모바일 목록 스크롤 최적화
 */
export const ProductThumbnail: React.FC<ProductThumbnailProps> = ({
  barcode,
  name,
  vendor,
  category,
  sizeClass = 'w-12 h-12',
  onPreview,
}) => {
  const isLiquor = vendor === 'spchain' || category === '주류';
  const primaryUrl = isLiquor
    ? `./images/liquor/${barcode}.jpg?v=2`
    : `./images/ambient/${barcode}.jpg`;
  const secondaryUrl = isLiquor
    ? `./images/ambient/${barcode}.jpg`
    : `./images/liquor/${barcode}.jpg?v=2`;

  const [stage, setStage] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    setStage(0);
  }, [barcode, isLiquor]);

  const currentUrl = stage === 0 ? primaryUrl : stage === 1 ? secondaryUrl : '';

  if (!barcode || stage >= 2) {
    return (
      <div
        className={`${sizeClass} rounded-xl bg-sunken border border-line/70 flex items-center justify-center shrink-0 text-ink-faint`}
        aria-hidden
      >
        <Package className="w-5 h-5 opacity-60" />
      </div>
    );
  }

  const imgEl = (
    <img
      src={currentUrl}
      alt={name}
      loading="lazy"
      decoding="async"
      onError={() => setStage((s) => (s === 0 ? 1 : 2))}
      className="w-full h-full object-contain p-0.5"
    />
  );

  if (onPreview) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onPreview(currentUrl, name);
        }}
        title="사진 크게 보기"
        className={`${sizeClass} rounded-xl bg-white border border-line overflow-hidden shrink-0 flex items-center justify-center hover:ring-2 hover:ring-sage/50 transition-all`}
      >
        {imgEl}
      </button>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-xl bg-white border border-line overflow-hidden shrink-0 flex items-center justify-center`}
    >
      {imgEl}
    </div>
  );
};
