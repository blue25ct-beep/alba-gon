import React, { useMemo, useState } from 'react';
import { Search, X, Check, ChevronRight, Droplets } from 'lucide-react';
import { Product, AuditItem } from '../types';
import { cleanWorkerProductName } from '../utils/productNameFormat';
import { ProductThumbnail } from './ProductThumbnail';
import { DEFAULT_CHILLED_CHECKLIST_BARCODES } from './ChilledChecklistPanel';
import { DEFAULT_LIQUOR_CHECKLIST_BARCODES } from './LiquorChecklistPanel';
import { MON_THU_CHECK_ITEMS } from '../data/monThuCheckConfig';

// 월·목체크 번들 전용 생수 바코드 (사진검색에서 낱개 오입력 방지)
const BUNDLE_WATER_BARCODES = new Set<string>([
  ...MON_THU_CHECK_ITEMS.filter((it) => it.section === 'WATER').map((it) => it.barcode),
  '8808244101109', // 광동]삼다수무라벨500ml
]);

type QuickFilterId = 'POPULAR' | 'DRINK' | 'RAMEN' | 'SNACK' | 'DAILY' | 'ALL';

const QUICK_FILTERS: { id: QuickFilterId; label: string }[] = [
  { id: 'POPULAR', label: '🔥 최근 발주' },
  { id: 'DRINK', label: '🥤 음료·생수' },
  { id: 'RAMEN', label: '🍜 라면·간편식' },
  { id: 'SNACK', label: '🍪 과자·초코·사탕' },
  { id: 'DAILY', label: '🪥 생활·잡화' },
  { id: 'ALL', label: '📦 전체' },
];

function matchesQuickFilter(p: Product, filter: QuickFilterId): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'POPULAR') return Boolean(p.lastOrderDate);

  const cat = p.category || '';
  const name = p.name || '';
  if (filter === 'DRINK') {
    return (
      cat.includes('음료') ||
      /(?:펫|캔|병|생수|삼다수|아이시스|용암수|사이다|콜라|주스|에이드|커피|라떼|아메리카노|티|차|우유|두유|비타|박카스|레드불|몬스터|파워오투|포카리|게토레이|토레타|ml|ML|L\b)/i.test(
        name
      )
    );
  }
  if (filter === 'RAMEN') {
    return (
      cat.includes('라면') ||
      cat.includes('면류') ||
      /(?:라면|우동|짜장|짜파|불닭|비빔면|쌀국수|국수|소컵|큰사발|용기|봉지|햇반|컵밥|컵반|죽|스프|카레|참치|스팸|소시지)/i.test(
        name
      )
    );
  }
  if (filter === 'SNACK') {
    return (
      cat.includes('과자') ||
      cat.includes('간식') ||
      cat.includes('빵') ||
      /(?:칩|스낵|쿠키|비스킷|초코|파이|웨하스|크래커|캔디|사탕|젤리|껌|초콜릿|멘토스|하리보|새우깡|감자|팝콘|양갱|육포|오징어|땅콩|아몬드|빵|카스테라|케익)/i.test(
        name
      )
    );
  }
  if (filter === 'DAILY') {
    return (
      cat.includes('잡화') ||
      cat.includes('생활') ||
      cat.includes('문구') ||
      /(?:칫솔|치솔|치약|면봉|면도기|휴지|티슈|물티슈|생리대|오버나이트|콘돔|가그린|립밤|마스크|선크림|클렌징|샴푸|린스|바디|로션|건전지|충전|케이블|플러그|볼펜|테이프|라이타|우산|슬리퍼|양말|종이컵|다회용컵|호일|랩|위생팩|밴드)/i.test(
        name
      )
    );
  }
  return true;
}

interface AmbientQuickSearchProps {
  products: Product[];
  existingAudits: AuditItem[];
  onSelectForQuantity: (barcode: string) => void;
  onPreviewImage: (url: string, name: string) => void;
  onOpenMonThuCheck?: () => void;
}

export const AmbientQuickSearch: React.FC<AmbientQuickSearchProps> = ({
  products,
  existingAudits,
  onSelectForQuantity,
  onPreviewImage,
  onOpenMonThuCheck,
}) => {
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<QuickFilterId>('POPULAR');
  const [visibleLimit, setVisibleLimit] = useState(40);

  const auditMap = useMemo(() => {
    const m = new Map<string, AuditItem>();
    existingAudits.forEach((a) => m.set(a.barcode, a));
    return m;
  }, [existingAudits]);

  // 순수 상온(YOUNME) 상품만 추출 (주류·저온 체크리스트 및 번들 전용 생수 제외)
  const ambientProducts = useMemo(() => {
    return products
      .filter((p) => {
        if (!p.barcode || !p.name) return false;
        if (BUNDLE_WATER_BARCODES.has(p.barcode)) return false;
        if (DEFAULT_LIQUOR_CHECKLIST_BARCODES[p.barcode]) return false;
        if (DEFAULT_CHILLED_CHECKLIST_BARCODES[p.barcode]) return false;
        if (p.vendor === 'spchain' || p.category === '주류') return false;
        if (
          p.vendor === 'chilled' ||
          Boolean(p.category && (p.category.includes('저온') || p.category.includes('냉장') || p.category.includes('냉동')))
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aHas = a.lastOrderDate ? 1 : 0;
        const bHas = b.lastOrderDate ? 1 : 0;
        if (bHas !== aHas) return bHas - aHas;
        return cleanWorkerProductName(a.name).localeCompare(cleanWorkerProductName(b.name), 'ko');
      });
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    return ambientProducts.filter((p) => {
      if (tokens.length > 0) {
        if (p.barcode.includes(q)) return true;
        const searchable = `${cleanWorkerProductName(p.name)} ${p.name}`.toLowerCase();
        return tokens.every((tok) => searchable.includes(tok));
      }
      return matchesQuickFilter(p, activeFilter);
    });
  }, [ambientProducts, query, activeFilter]);

  const displayed = filteredProducts.slice(0, visibleLimit);

  return (
    <div className="space-y-3">
      {/* 다중 키워드 검색 입력 */}
      <div className="relative">
        <Search className="w-4 h-4 text-ink-faint absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setVisibleLimit(40);
          }}
          placeholder="빈칸 상품명 검색 (예: 포카칩 치즈, 신라면 컵, 바코드 뒷자리)"
          aria-label="빈칸 상온 상품 빠른 검색"
          className="w-full h-12 pl-10 pr-10 rounded-2xl bg-surface border border-line text-[15px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-sage-400 focus:ring-2 focus:ring-sage/15 transition-all"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="검색어 지우기"
            className="w-8 h-8 rounded-full text-ink-faint hover:text-ink hover:bg-sunken flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* 검색어가 비어있을 때 빠른 카테고리 필터 칩 */}
      {!query.trim() && (
        <div className="flex flex-wrap gap-1.5">
          {QUICK_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setActiveFilter(f.id);
                setVisibleLimit(40);
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${
                activeFilter === f.id
                  ? 'bg-sage text-white border-sage shadow-xs'
                  : 'bg-surface text-ink-soft border-line hover:bg-sunken'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {/* 생수 월·목체크 이동 안내 배너 (번들 전용 생수 낱개 오입력 방지) */}
      {onOpenMonThuCheck &&
        (!query.trim() || /삼다수|아이시스|용암수|생수/.test(query.trim())) && (
          <div className="bg-sky-50 border border-sky-200 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Droplets className="w-4 h-4 text-sky-600 shrink-0" />
              <span className="text-xs font-bold text-sky-900 truncate">
                생수는 월·목체크에서 번들로 확인
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenMonThuCheck}
              className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-extrabold shrink-0 transition-colors"
            >
              이동 ›
            </button>
          </div>
        )}

      {/* 결과 개수 안내 */}
      <div className="flex items-center justify-between text-xs text-ink-faint px-1">
        <span>
          {query.trim()
            ? `"${query.trim()}" 검색 결과`
            : `${QUICK_FILTERS.find((f) => f.id === activeFilter)?.label} 목록`}
        </span>
        <span className="tabular font-semibold text-ink-soft">{filteredProducts.length}종</span>
      </div>

      {/* 단품 사진 + 원터치 0개(품절) 카드 리스트 */}
      {displayed.length === 0 ? (
        <div className="py-10 text-center bg-surface border border-line rounded-2xl px-4">
          <p className="text-sm font-medium text-ink-soft">일치하는 상온 상품이 없습니다</p>
          <p className="text-xs text-ink-faint mt-1">
            띄어쓰기를 줄이거나 바코드 뒷자리 4자리로 검색해 보세요
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {displayed.map((p) => {
            const cleanName = cleanWorkerProductName(p.name);
            const audited = auditMap.get(p.barcode);
            return (
              <div
                key={p.barcode}
                onClick={() => onSelectForQuantity(p.barcode)}
                className={`p-2.5 rounded-2xl border flex items-center gap-3 cursor-pointer hover:bg-sunken/60 transition-colors ${
                  audited
                    ? audited.stockCount === 0
                      ? 'bg-rose-50/70 border-rose-200'
                      : audited.stockCount < (p.targetStock || 1)
                        ? 'bg-amber-50/70 border-amber-200'
                        : 'bg-emerald-50/60 border-emerald-200'
                    : 'bg-surface border-line'
                }`}
              >
                <div onClick={(e) => e.stopPropagation()}>
                  <ProductThumbnail
                    barcode={p.barcode}
                    name={cleanName}
                    vendor={p.vendor}
                    category={p.category}
                    sizeClass="w-14 h-14"
                    onPreview={onPreviewImage}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink leading-snug break-keep">
                    {cleanName}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-faint tabular">
                    <span>목표 {p.targetStock || 1}개</span>
                    <span>·</span>
                    <span>{p.barcode.slice(-6)}</span>
                    {audited && (
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full font-bold ${
                          audited.stockCount === 0
                            ? 'bg-rose-600 text-white'
                            : audited.stockCount < (p.targetStock || 1)
                              ? 'bg-amber-500 text-white'
                              : 'bg-emerald-600 text-white'
                        }`}
                      >
                        <Check className="w-2.5 h-2.5" />
                        현재 {audited.stockCount}개
                      </span>
                    )}
                  </div>
                </div>

                <ChevronRight className="w-4 h-4 text-ink-faint shrink-0 mr-1" />
              </div>
            );
          })}

          {filteredProducts.length > visibleLimit && (
            <button
              type="button"
              onClick={() => setVisibleLimit((v) => v + 40)}
              className="w-full py-3 rounded-2xl bg-surface border border-line text-xs font-bold text-ink-soft hover:bg-sunken transition-colors"
            >
              더 보기 ({filteredProducts.length - visibleLimit}종 남음)
            </button>
          )}
        </div>
      )}
    </div>
  );
};
