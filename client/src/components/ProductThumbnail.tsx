import React, { useState, useEffect } from 'react';
import { Package } from 'lucide-react';

interface ProductThumbnailProps {
  barcode: string;
  name: string;
  vendor?: string;
  category?: string;
  preferFolder?: 'chilled' | 'ambient' | 'liquor';
  sizeClass?: string;
  onPreview?: (url: string, name: string) => void;
}

/**
 * 저온(chilled)·상온(ambient)·주류(liquor) 공용 단품 사진 썸네일
 * - 깨진 이미지 아이콘 없이 자동 폴백(chilled <-> ambient <-> liquor -> 기본 아이콘)
 * - loading="lazy" + decoding="async"로 모바일 목록 스크롤 최적화
 */
export const ProductThumbnail: React.FC<ProductThumbnailProps> = ({
  barcode,
  name,
  vendor,
  category,
  preferFolder,
  sizeClass = 'w-12 h-12',
  onPreview,
}) => {
  const isLiquor = vendor === 'spchain' || category === '주류';
  const isChilled =
    vendor === 'chilled' ||
    Boolean(category && (category.includes('저온') || category.includes('냉장') || category.includes('냉동')));

  const folderOrder: ('chilled' | 'ambient' | 'liquor')[] =
    preferFolder === 'chilled'
      ? ['chilled', 'ambient', 'liquor']
      : preferFolder === 'liquor' || (!preferFolder && isLiquor)
        ? ['liquor', 'ambient', 'chilled']
        : preferFolder === 'ambient'
          ? ['ambient', 'chilled', 'liquor']
          : isChilled
            ? ['chilled', 'ambient', 'liquor']
            : ['ambient', 'chilled', 'liquor'];

  const urls = folderOrder.map((folder) =>
    folder === 'chilled'
      ? `./images/chilled/${barcode}.jpg?v=5`
      : folder === 'liquor'
        ? `./images/liquor/${barcode}.jpg?v=2`
        : `./images/${folder}/${barcode}.jpg`
  );

  const [stage, setStage] = useState<number>(0);

  useEffect(() => {
    setStage(0);
  }, [barcode, preferFolder, isLiquor, isChilled]);

  const currentUrl = stage < urls.length ? urls[stage] : '';

  if (!barcode || stage >= urls.length) {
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
      onError={() => setStage((s) => s + 1)}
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
        className={`${sizeClass} rounded-xl bg-white border border-line overflow-hidden shrink-0 flex items-center justify-center hover:ring-2 hover:ring-slate-400/50 transition-all`}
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
