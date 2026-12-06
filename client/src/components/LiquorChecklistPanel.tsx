import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Product, AuditItem } from '../types';
import { Check, Plus, Minus, Send, X, ChevronDown, ChevronUp, RotateCcw, Wine } from 'lucide-react';
import { soundManager } from '../services/sound';

export interface LiquorChecklistEntry {
  targetStock: number;
  minOrderQty?: number;
  zone: string;
  subLabel?: string;
  displayName?: string;
  buttons?: { label: string; value: number }[];
}

const LIQUOR_GROUPS = {
  FRIDGE_A: {
    label: '🍺 주류 냉장고 A',
    sub: '왼쪽 문 (수입 · 500ml 캔)',
    zones: ['🍺 주류 냉장고 A'],
  },
  FRIDGE_B: {
    label: '🍶 주류 냉장고 B',
    sub: '오른쪽 문 (소캔 · 국산 · 소주)',
    zones: ['🍶 주류 냉장고 B', '📦 기타 등록 주류'],
  },
} as const;

// 매장 실사진 5장 기준 주류 냉장고 A(왼쪽 문 7단) · B(오른쪽 문 7단) 진열 순서
export const DEFAULT_LIQUOR_CHECKLIST_ENTRIES: [string, LiquorChecklistEntry][] = [
  // === 1. 주류 냉장고 A (왼쪽 문 · 1단 ~ 7단) ===
  // 1단
  ['8809556110001', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '1단' }], // 제주위트에일캔-500ML
  ['4902335060215', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '1단' }], // 블루문캔-500ml
  ['6922384911137', { targetStock: 6, minOrderQty: 12, zone: '🍺 주류 냉장고 A', subLabel: '1단' }], // 하얼빈캔맥주-500ml
  ['8809556112258', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '1단' }], // 제주)곰표밀맥주캔-500ml
  ['8809363881286', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '1단' }], // 대표밀맥주캔-500ml
  // 2단
  ['4891032840421', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '2단' }], // 산미구엘페일펠젠캔-500ML
  ['8410793336125', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '2단' }], // 이네딧담캔-500ml
  ['8801021213217', { targetStock: 10, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '2단' }], // 오비]버드와이저(대캔)500ml
  ['8801021229423', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '2단' }], // 버드와이저0.0캔-500ml
  ['8801100133818', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '2단' }], // 톡소다자두캔5%-500ml
  // 3단
  ['8594404115115', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '3단' }], // 필스너우르켈500캔
  ['8801030951582', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '3단' }], // 레몬진7.0캔-500ml
  ['8801022915677', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '3단' }], // 순하리상그리아진7.0캔-500ml
  ['8801022026083', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '3단' }], // 자몽진9.0캔-500ml
  ['8801022915684', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '3단' }], // 롯데주류]순하리유자진캔500ml(4.5)
  ['8410793286123', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '3단' }], // 에스트렐라담바르셀로나캔500ml
  // 4단
  ['8934822470135', { targetStock: 10, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '4단' }], // 하이네켄]하이네켄(대캔)500ml
  ['8712000057190', { targetStock: 7, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '4단' }], // 하이네켄실버캔-500ml
  ['4901777153325', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '4단' }], // 산토리캔-500ml
  ['8593868006847', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '4단' }], // 신)밀러캔-500ml
  ['6901035607230', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '4단' }], // 칭타오퓨어생캔-500ml
  ['6901035603232', { targetStock: 10, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '4단' }], // 비어케이]칭타오(대캔)500ml
  // 5단
  ['8594404008042', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '5단' }], // 코젤다크캔500ml
  ['8888017200215', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '5단' }], // 타이거포멜로캔-500ml
  ['8934822520137', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '5단', displayName: '신)타이거라들러레몬캔-500ml' }], // 신)타이거라들러레몬캔-500ml
  ['8809311399818', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '5단' }], // H)타이거캔-500ml
  ['4066600292821', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '5단' }], // 파울라너바이스캔-500ml
  ['4066600211822', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '5단' }], // 파울라너뮌헨라거캔-500ml
  // 6단
  ['5740700987502', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '6단' }], // 써머스비애플캔4.5%-500ml
  ['4962656135016', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '6단' }], // 오리온더드래프트캔-500ml
  ['8809311399184', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '6단' }], // 에델바이스캔-500ml
  ['3080216031811', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '6단' }], // 1664블랑캔-500ml
  // 7단
  ['8801119197054', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '7단', displayName: '국산)기린이치방캔5%-500ml' }], // 기린이치방500캔
  ['4901004039026', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '7단' }], // 아사히스타일프리캔-500ml
  ['4901004058379', { targetStock: 10, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '7단' }], // 아사히생캔-485ml
  ['4901004006813', { targetStock: 10, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '7단', displayName: '아사히캔슈퍼드라이-500ml' }], // 아사히캔슈퍼드라이-500ml
  ['4901880211431', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '7단' }], // 삿포로생맥주70캔-500ml
  ['4901880851446', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '7단' }], // 삿포로맥주(캔)-500ml
  ['5000213030622', { targetStock: 8, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '7단' }], // 기네스스타우드캔-440ml
  ['8801027884961', { targetStock: 6, minOrderQty: 24, zone: '🍺 주류 냉장고 A', subLabel: '7단' }], // 기네스논알콜캔-440ml

  // === 2. 주류 냉장고 B (오른쪽 문 · 1단 ~ 7단) ===
  // 1단 (소캔 · 하이볼)
  ['8934822470111', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '1단' }], // 신)하이네켄(캔)-330ml
  ['5010278103735', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '1단' }], // 짐빔하이볼레몬캔350ml
  ['5010278105746', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '1단' }], // 짐빔하이볼진저캔-350ml
  ['5010278103759', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '1단' }], // 짐빔하이볼자몽캔350ml
  ['4901004006714', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '1단' }], // 아사히캔슈퍼드라이-350ml
  ['4901004061690', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '1단' }], // 아사히생쇼쿠사이캔-340ml
  ['4904230075905', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '1단' }], // 아사히레몬하이볼캔-350ml
  // 2단 (국산 소캔 · 호로요이)
  ['8801119834409', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '2단' }], // 하이트캔맥주-355ml
  ['8801119740014', { targetStock: 10, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '2단' }], // 진로]테라(소캔)355ml
  ['8801858011017', { targetStock: 7, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '2단' }], // 오비]카스(소캔)355ml
  ['8801119241412', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '2단' }], // 필라이트후레쉬캔355ML
  ['6901035605274', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '2단' }], // 칭타오캔330ml
  ['4901777196698', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '2단' }], // 호로요이피치-350ml
  ['4901777251977', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '2단' }], // 호로요이화이트샤워-350ml
  // 3단 (국산 대캔)
  ['8801119834201', { targetStock: 10, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '3단' }], // 하이트캔맥주-500ml
  ['8801119740113', { targetStock: 12, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '3단' }], // 진로]테라(대캔)500ml
  ['8801858042769', { targetStock: 10, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '3단' }], // 오비]카스라이트(대캔)500ml
  ['8801119381019', { targetStock: 10, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '3단' }], // 진로]켈리(대캔)500ml
  ['8801022915271', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '3단', displayName: '클라크러시캔-470ml' }], // 클라크러시캔-470ml
  ['8801858011024', { targetStock: 12, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '3단' }], // 오비]카스(대캔)500ml
  ['8801030998075', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '3단', displayName: '클라우드캔500ml' }], // 클라우드캔500ml
  // 4단 (청하 · 복분자 · 칼스버그)
  ['8801030995470', { targetStock: 6, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '4단' }], // 신)청하-300ml(지)
  ['8801030951483', { targetStock: 6, minOrderQty: 12, zone: '🍶 주류 냉장고 B', subLabel: '4단' }], // 별빛청하-295ml
  ['8801048232000', { targetStock: 6, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '4단', displayName: '진로복분자-300ml' }], // 진로복분자-300ml
  ['5740700992896', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '4단' }], // 칼스버그500캔
  ['8690582702403', { targetStock: 8, minOrderQty: 24, zone: '🍶 주류 냉장고 B', subLabel: '4단' }], // 칼스버그루나호핑캔-500ml
  // 5단 (진로 · 새로 · 과일소주 · 바나나막걸리)
  ['8801048101023', { targetStock: 10, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '5단' }], // 진로]뉴트로이즈백(병)360ml
  ['8801048121007', { targetStock: 8, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '5단' }], // 진로골드제로15.5-360ml
  ['8801100130473', { targetStock: 8, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '5단' }], // 좋은데이깔라만시12.5-360ml
  ['8801022023679', { targetStock: 8, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '5단', displayName: '새로살구-360ml' }], // 새로살구-360ml
  ['8801152136676', { targetStock: 10, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '5단' }], // 새로15.7%-360ml
  ['8801022025277', { targetStock: 8, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '5단', displayName: '새로다래-360ml' }], // 새로다래-360ml
  ['8802521894760', { targetStock: 6, minOrderQty: 12, zone: '🍶 주류 냉장고 B', subLabel: '5단' }], // 국순당)쌀바나나막걸리-750ml
  // 6단 (페트 소주 + 병 소주)
  ['8801100149727', { targetStock: 10, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '6단' }], // 좋은데이패트15.7%-360ml
  ['8801100159733', { targetStock: 10, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '6단' }], // 무학]좋은데이(패트)640ml
  ['8801048101115', { targetStock: 10, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '6단' }], // 진로패트640ml
  ['8801137140537', { targetStock: 10, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '6단' }], // 대선패트15.9%-640ML
  ['8801048941025', { targetStock: 10, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '6단', displayName: '신)참이슬클20.1-360ml (빨강)' }], // 참이슬 오리지널
  ['8801048951017', { targetStock: 12, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '6단' }], // 진로]참이슬후레쉬(병)360ml
  ['8801137520018', { targetStock: 10, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '6단' }], // 대선]대선소주(병)360ml
  ['8801100129378', { targetStock: 10, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '6단' }], // 무학]좋은데이(병)360ml
  ['8801137510019', { targetStock: 10, minOrderQty: 20, zone: '🍶 주류 냉장고 B', subLabel: '6단' }], // 시원소주지18%-360ml
  // 7단 (피쳐 · 막걸리)
  ['8801119730015', { targetStock: 3, minOrderQty: 6, zone: '🍶 주류 냉장고 B', subLabel: '7단(바닥)' }], // 진로]테라(피쳐)1.6L
  ['8801022023181', { targetStock: 3, minOrderQty: 6, zone: '🍶 주류 냉장고 B', subLabel: '7단(바닥)', displayName: '클라크러시패트-1.6L' }], // 클라크러시패트-1.6L
  ['8802521122221', { targetStock: 6, minOrderQty: 12, zone: '🍶 주류 냉장고 B', subLabel: '7단(바닥)' }], // 국순당쌀막걸리750pet
  ['8801147120703', { targetStock: 6, minOrderQty: 12, zone: '🍶 주류 냉장고 B', subLabel: '7단(바닥)' }], // 순희막걸리750PET
];

export const DEFAULT_LIQUOR_CHECKLIST_BARCODES: Record<string, LiquorChecklistEntry> = Object.fromEntries(
  DEFAULT_LIQUOR_CHECKLIST_ENTRIES
);

export const LIQUOR_DRAFT_STORAGE_KEY = 'albagom_liquor_draft_v1';

const getTodayKstDateKey = () =>
  new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

export const clearLiquorDraftStorage = () => {
  try {
    localStorage.removeItem(LIQUOR_DRAFT_STORAGE_KEY);
  } catch {}
};

const readLiquorDraft = (): Record<string, number> => {
  try {
    const raw = localStorage.getItem(LIQUOR_DRAFT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.date !== getTodayKstDateKey() || typeof parsed.stocks !== 'object') {
      localStorage.removeItem(LIQUOR_DRAFT_STORAGE_KEY);
      return {};
    }
    return parsed.stocks || {};
  } catch {
    return {};
  }
};

const writeLiquorDraft = (stocks: Record<string, number | null>) => {
  try {
    const clean: Record<string, number> = {};
    Object.entries(stocks).forEach(([bc, val]) => {
      if (val !== undefined && val !== null) clean[bc] = val;
    });
    if (Object.keys(clean).length === 0) {
      localStorage.removeItem(LIQUOR_DRAFT_STORAGE_KEY);
    } else {
      localStorage.setItem(
        LIQUOR_DRAFT_STORAGE_KEY,
        JSON.stringify({ date: getTodayKstDateKey(), stocks: clean })
      );
    }
  } catch {}
};

export interface SubmittedLiquorItem {
  barcode: string;
  productName: string;
  stockCount: number;
  targetStock: number;
  minOrderQty: number;
  vendor: 'spchain';
  category: string;
}

interface LiquorChecklistPanelProps {
  products: Product[];
  existingAudits: AuditItem[];
  onSubmitChecklist: (items: SubmittedLiquorItem[]) => void;
  onAutoSaveChecklist?: (items: SubmittedLiquorItem[]) => void;
  onRemoveAuditBarcodes?: (barcodes: string[]) => void;
  onFirstCheck?: () => void;
}

const buildLiquorButtons = (target: number): { label: string; value: number }[] => {
  if (target >= 10) {
    const q1 = Math.max(1, Math.round(target * 0.3));
    const q2 = Math.max(q1 + 1, Math.round(target * 0.6));
    return [
      { label: '0개', value: 0 },
      { label: `${q1}개`, value: q1 },
      { label: `${q2}개`, value: q2 },
      { label: `${target}개+(충분)`, value: target },
    ];
  }
  if (target >= 6) {
    const step = Math.max(1, Math.round(target / 4));
    return [
      { label: '0개', value: 0 },
      { label: `${step}개`, value: step },
      { label: `${step * 2}개`, value: step * 2 },
      { label: `${step * 3}개`, value: step * 3 },
      { label: `${target}개+(충분)`, value: target },
    ];
  }
  if (target >= 4) {
    return [
      { label: '0개', value: 0 },
      { label: '1개', value: 1 },
      { label: '2개', value: 2 },
      { label: `${target - 1}개`, value: target - 1 },
      { label: `${target}개+(충분)`, value: target },
    ];
  }
  if (target === 3) {
    return [
      { label: '0개', value: 0 },
      { label: '1개', value: 1 },
      { label: '2개', value: 2 },
      { label: '3개+(충분)', value: 3 },
    ];
  }
  if (target === 2) {
    return [
      { label: '0개(품절)', value: 0 },
      { label: '1개', value: 1 },
      { label: '2개+(충분)', value: 2 },
    ];
  }
  return [
    { label: '0개(품절)', value: 0 },
    { label: '1개+(충분)', value: 1 },
  ];
};

const LiquorThumbnail: React.FC<{ barcode: string; name: string; onPreview: (url: string, name: string) => void }> = ({
  barcode,
  name,
  onPreview,
}) => {
  const [failed, setFailed] = useState(false);
  const src = `${import.meta.env.BASE_URL}images/liquor/${barcode}.jpg`;

  if (failed) {
    return (
      <div className="w-16 h-16 rounded-2xl bg-blue-50/70 border border-blue-100 flex items-center justify-center shrink-0 text-blue-300">
        <Wine className="w-7 h-7" />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onPreview(src, name)}
      className="w-16 h-16 rounded-2xl bg-white border border-line overflow-hidden shrink-0 flex items-center justify-center shadow-xs hover:ring-2 hover:ring-blue-300 transition-all"
      title="사진 크게 보기"
    >
      <img
        src={src}
        alt={name}
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain p-0.5"
      />
    </button>
  );
};

export const LiquorChecklistPanel: React.FC<LiquorChecklistPanelProps> = ({
  products,
  existingAudits,
  onSubmitChecklist,
  onAutoSaveChecklist,
  onRemoveAuditBarcodes,
  onFirstCheck,
}) => {
  const [activeGroup, setActiveGroup] = useState<'FRIDGE_A' | 'FRIDGE_B'>('FRIDGE_A');
  const [openZones, setOpenZones] = useState<Record<string, boolean>>({
    '🍺 주류 냉장고 A': true,
    '🍶 주류 냉장고 B': true,
    '📦 기타 등록 주류': false,
  });
  const [previewImg, setPreviewImg] = useState<{ url: string; name: string } | null>(null);
  const [selectedStocks, setSelectedStocks] = useState<Record<string, number | null>>(() => {
    const draft = readLiquorDraft();
    const initial: Record<string, number | null> = { ...draft };
    existingAudits.forEach((a) => {
      if (initial[a.barcode] === undefined) {
        initial[a.barcode] = a.stockCount;
      }
    });
    return initial;
  });
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const isDirtyRef = useRef(false);
  const dirtyCountRef = useRef(0);
  const latestStocksRef = useRef(selectedStocks);
  latestStocksRef.current = selectedStocks;
  const onAutoSaveRef = useRef(onAutoSaveChecklist);
  onAutoSaveRef.current = onAutoSaveChecklist;
  const prevExistingCountRef = useRef(existingAudits.length);

  const checklistItems = useMemo(() => {
    const prodMap = new Map(products.map((p) => [p.barcode, p]));
    const list: {
      barcode: string;
      name: string;
      targetStock: number;
      minOrderQty: number;
      zone: string;
      subLabel?: string;
      buttons: { label: string; value: number }[];
    }[] = [];

    DEFAULT_LIQUOR_CHECKLIST_ENTRIES.forEach(([barcode, cfg]) => {
      const p = prodMap.get(barcode);
      const isReviewed = Boolean(p && (p.reviewStatus || p.updatedAt));
      const target =
        isReviewed && p ? Math.max(1, p.targetStock) : cfg.targetStock;
      const minQty = Math.max(1, p?.minOrderQty || cfg.minOrderQty || 1);
      const name = cfg.displayName || p?.name || barcode;
      const buttons = cfg.buttons || buildLiquorButtons(target);
      list.push({ barcode, name, targetStock: target, minOrderQty: minQty, zone: cfg.zone, subLabel: cfg.subLabel, buttons });
    });

    // 마스터 DB의 나머지 주류(쌀국수 오분류 제외)도 누락 없이 기타 등록 주류로 표시
    products.forEach((p) => {
      const isLiquor = p.vendor === 'spchain' || String(p.category || '').includes('주류');
      if (!isLiquor || p.name.includes('쌀국수') || p.name === 'Unknown' || p.name === 'Set') return;
      if (DEFAULT_LIQUOR_CHECKLIST_BARCODES[p.barcode]) return;
      const target = Math.max(1, p.targetStock || 6);
      list.push({
        barcode: p.barcode,
        name: p.name,
        targetStock: target,
        minOrderQty: Math.max(1, p.minOrderQty || 1),
        zone: '📦 기타 등록 주류',
        buttons: buildLiquorButtons(target),
      });
    });

    return list;
  }, [products]);

  const groupedChecklist = useMemo(() => {
    const groups: Record<string, typeof checklistItems> = {};
    checklistItems.forEach((it) => {
      if (!groups[it.zone]) groups[it.zone] = [];
      groups[it.zone].push(it);
    });
    return groups;
  }, [checklistItems]);

  const latestChecklistItemsRef = useRef(checklistItems);
  latestChecklistItemsRef.current = checklistItems;

  const buildPayloadFromStocks = (stocks: Record<string, number | null>): SubmittedLiquorItem[] => {
    const payload: SubmittedLiquorItem[] = [];
    latestChecklistItemsRef.current.forEach((it) => {
      const stock = stocks[it.barcode];
      if (stock !== undefined && stock !== null) {
        payload.push({
          barcode: it.barcode,
          productName: it.name,
          stockCount: stock,
          targetStock: it.targetStock,
          minOrderQty: it.minOrderQty,
          vendor: 'spchain',
          category: '주류',
        });
      }
    });
    return payload;
  };

  const flushAutoSaveToCloud = (overrideStocks?: Record<string, number | null>) => {
    if (!isDirtyRef.current || !onAutoSaveRef.current) return;
    const payload = buildPayloadFromStocks(overrideStocks || latestStocksRef.current);
    isDirtyRef.current = false;
    dirtyCountRef.current = 0;
    if (payload.length > 0) {
      onAutoSaveRef.current(payload);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      writeLiquorDraft(selectedStocks);
    }, 300);
    return () => clearTimeout(timer);
  }, [selectedStocks]);

  useEffect(() => {
    const handleBackgroundFlush = () => {
      writeLiquorDraft(latestStocksRef.current);
      if (document.visibilityState === 'hidden') flushAutoSaveToCloud();
    };
    const handlePageHide = () => {
      writeLiquorDraft(latestStocksRef.current);
      flushAutoSaveToCloud();
    };
    document.addEventListener('visibilitychange', handleBackgroundFlush);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleBackgroundFlush);
      window.removeEventListener('pagehide', handlePageHide);
      writeLiquorDraft(latestStocksRef.current);
      flushAutoSaveToCloud();
    };
  }, []);

  useEffect(() => {
    if (existingAudits.length === 0 && prevExistingCountRef.current > 0) {
      const draft = readLiquorDraft();
      if (Object.keys(draft).length === 0) setSelectedStocks({});
    } else if (existingAudits.length > 0) {
      setSelectedStocks((prev) => {
        let changed = false;
        const next = { ...prev };
        existingAudits.forEach((a) => {
          if (next[a.barcode] === undefined) {
            next[a.barcode] = a.stockCount;
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }
    prevExistingCountRef.current = existingAudits.length;
  }, [existingAudits]);

  const handleSelectStock = (barcode: string, val: number) => {
    soundManager.playScanSuccess();
    onFirstCheck?.();
    isDirtyRef.current = true;
    const current = latestStocksRef.current[barcode];
    if (current === val) {
      const next = { ...latestStocksRef.current };
      delete next[barcode];
      setSelectedStocks(next);
      writeLiquorDraft(next);
      dirtyCountRef.current = 0;
      onRemoveAuditBarcodes?.([barcode]);
      return;
    }
    const next = { ...latestStocksRef.current, [barcode]: val };
    setSelectedStocks(next);
    dirtyCountRef.current += 1;
    if (dirtyCountRef.current >= 10) {
      writeLiquorDraft(next);
      flushAutoSaveToCloud(next);
    }
  };

  const handleClearItem = (barcode: string) => {
    soundManager.playScanSuccess();
    const next = { ...latestStocksRef.current };
    delete next[barcode];
    setSelectedStocks(next);
    writeLiquorDraft(next);
    onRemoveAuditBarcodes?.([barcode]);
  };

  const handleResetZone = (zoneTitle: string, items: typeof checklistItems) => {
    const checkedInZone = items.filter((it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null);
    if (checkedInZone.length === 0) return;
    if (!confirm(`[${zoneTitle}]에 체크한 ${checkedInZone.length}건을 모두 초기화할까요?`)) return;
    const barcodesToRemove = checkedInZone.map((it) => it.barcode);
    const next = { ...latestStocksRef.current };
    barcodesToRemove.forEach((bc) => delete next[bc]);
    setSelectedStocks(next);
    writeLiquorDraft(next);
    isDirtyRef.current = false;
    dirtyCountRef.current = 0;
    onRemoveAuditBarcodes?.(barcodesToRemove);
  };

  const handleAdjustStock = (barcode: string, targetStock: number, delta: number) => {
    soundManager.playScanSuccess();
    onFirstCheck?.();
    isDirtyRef.current = true;
    const current = latestStocksRef.current[barcode];
    const base = current !== undefined && current !== null ? current : targetStock;
    const next = { ...latestStocksRef.current, [barcode]: Math.max(0, base + delta) };
    setSelectedStocks(next);
    dirtyCountRef.current += 1;
    if (dirtyCountRef.current >= 10) {
      writeLiquorDraft(next);
      flushAutoSaveToCloud(next);
    }
  };

  const toggleZone = (zone: string) => {
    flushAutoSaveToCloud();
    setOpenZones((prev) => ({ ...prev, [zone]: !prev[zone] }));
  };

  const handleSwitchGroup = (nextGroup: 'FRIDGE_A' | 'FRIDGE_B') => {
    flushAutoSaveToCloud();
    setActiveGroup(nextGroup);
  };

  const checkedCount = useMemo(
    () => checklistItems.filter((it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null).length,
    [checklistItems, selectedStocks]
  );

  const groupStats = useMemo(() => {
    const calc = (zones: readonly string[]) => {
      let total = 0;
      let checked = 0;
      zones.forEach((z) => {
        const items = groupedChecklist[z] || [];
        total += items.length;
        checked += items.filter((it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null).length;
      });
      return { total, checked };
    };
    return {
      FRIDGE_A: calc(LIQUOR_GROUPS.FRIDGE_A.zones),
      FRIDGE_B: calc(LIQUOR_GROUPS.FRIDGE_B.zones),
    };
  }, [groupedChecklist, selectedStocks]);

  const visibleZoneEntries = useMemo(() => {
    const allowed = new Set<string>(LIQUOR_GROUPS[activeGroup].zones);
    return Object.entries(groupedChecklist).filter(([zoneTitle]) => allowed.has(zoneTitle));
  }, [groupedChecklist, activeGroup]);

  const checkedItems = useMemo(
    () => checklistItems.filter((it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null),
    [checklistItems, selectedStocks]
  );

  const handleFinalSubmit = () => {
    const payload = buildPayloadFromStocks(selectedStocks);
    if (payload.length === 0) {
      alert('체크된 주류 품목이 1개도 없습니다! 먼저 재고 수량을 터치해 주세요.');
      return;
    }
    isDirtyRef.current = false;
    dirtyCountRef.current = 0;
    writeLiquorDraft(selectedStocks);
    onSubmitChecklist(payload);
    setShowConfirmModal(false);
  };

  return (
    <div className="space-y-4">
      {/* 대분류 2탭: 주류 냉장고 A(왼쪽) / 주류 냉장고 B(오른쪽) */}
      <div className="grid grid-cols-2 gap-2 p-1.5 bg-sunken rounded-2xl border border-line">
        {(['FRIDGE_A', 'FRIDGE_B'] as const).map((groupKey) => {
          const isActive = activeGroup === groupKey;
          const stat = groupStats[groupKey];
          const grp = LIQUOR_GROUPS[groupKey];
          return (
            <button
              key={groupKey}
              type="button"
              onClick={() => handleSwitchGroup(groupKey)}
              className={`py-2.5 px-3 rounded-xl font-bold text-sm transition-all flex flex-col items-center justify-center gap-0.5 ${
                isActive
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-transparent text-ink-soft hover:text-ink'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <span>{grp.label}</span>
                <span
                  className={`text-[11px] px-1.5 py-0.5 rounded-full tabular font-extrabold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-white text-blue-800 border border-blue-200'
                  }`}
                >
                  {stat.checked}/{stat.total}
                </span>
              </span>
              <span className={`text-[10px] font-medium ${isActive ? 'text-blue-100' : 'text-ink-faint'}`}>
                {grp.sub}
              </span>
            </button>
          );
        })}
      </div>

      {/* 구역별 아코디언 카드 */}
      <div className="space-y-3">
        {visibleZoneEntries.map(([zoneTitle, items]) => {
          const isOpen = openZones[zoneTitle] ?? true;
          const zChecked = items.filter((it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null).length;

          return (
            <div key={zoneTitle} className="bg-surface border border-line rounded-3xl overflow-hidden shadow-xs">
              <div className="w-full bg-sunken/70 px-4 py-3 border-b border-line flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => toggleZone(zoneTitle)}
                  className="flex-1 flex items-center gap-2 text-left min-w-0"
                >
                  <span className="font-bold text-sm text-ink truncate">{zoneTitle}</span>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white text-blue-800 border border-blue-200 tabular shrink-0">
                    {zChecked} / {items.length}
                  </span>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  {zChecked > 0 && (
                    <button
                      type="button"
                      onClick={() => handleResetZone(zoneTitle, items)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                      초기화
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleZone(zoneTitle)}
                    className="p-1 text-ink-faint hover:text-ink transition-colors"
                    aria-label={`${zoneTitle} 접기/펼치기`}
                  >
                    {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {isOpen && (
                <div className="divide-y divide-line">
                  {items.map((it) => {
                    const chosen = selectedStocks[it.barcode];
                    const isChecked = chosen !== undefined && chosen !== null;

                    return (
                      <div
                        key={it.barcode}
                        className={`p-3.5 space-y-2.5 transition-colors ${
                          isChecked ? 'bg-blue-50/35' : 'bg-surface'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          {/* 생필체인 상품 사진 썸네일 */}
                          <LiquorThumbnail
                            barcode={it.barcode}
                            name={it.name}
                            onPreview={(url, name) => setPreviewImg({ url, name })}
                          />

                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                {it.subLabel && (
                                  <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-sunken text-ink-soft font-semibold mb-1">
                                    {it.subLabel}
                                  </span>
                                )}
                                <p className="font-semibold text-sm text-ink leading-snug break-keep">{it.name}</p>
                              </div>

                              {isChecked ? (
                                <button
                                  type="button"
                                  onClick={() => handleClearItem(it.barcode)}
                                  className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full shrink-0 tabular bg-blue-100 text-blue-800 border border-blue-300 hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-colors"
                                  title="누르면 선택 해제"
                                >
                                  <span>현재 {chosen}개</span>
                                  <X className="w-3 h-3" />
                                </button>
                              ) : (
                                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-sunken text-ink-faint shrink-0">
                                  미선택
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* 원터치 수량 버튼 + [-][+] 미세 조절 */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {it.buttons.map((btn) => {
                            const isSelected = isChecked && chosen === btn.value;
                            return (
                              <button
                                key={btn.label}
                                type="button"
                                onClick={() => handleSelectStock(it.barcode, btn.value)}
                                className={`flex-1 min-w-[58px] h-10 px-2 rounded-xl text-xs font-bold border transition-all tabular ${
                                  isSelected
                                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm ring-2 ring-blue-300'
                                    : 'bg-canvas hover:bg-sunken text-ink border-line'
                                }`}
                              >
                                {btn.label}
                              </button>
                            );
                          })}

                          <div className="inline-flex items-center border border-line rounded-xl bg-canvas overflow-hidden h-10 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleAdjustStock(it.barcode, it.targetStock, -1)}
                              className="w-8 h-full flex items-center justify-center text-ink-soft hover:bg-sunken"
                              aria-label="재고 1 감소"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-8 text-center text-xs font-bold tabular text-ink">
                              {isChecked ? chosen : '-'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleAdjustStock(it.barcode, it.targetStock, 1)}
                              className="w-8 h-full flex items-center justify-center text-ink-soft hover:bg-sunken"
                              aria-label="재고 1 증가"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 하단 [최종 확인 창 열기] 버튼 */}
      <button
        type="button"
        onClick={() => setShowConfirmModal(true)}
        className="w-full py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-base shadow-md flex items-center justify-center gap-2 transition-all"
      >
        <Check className="w-5 h-5" />
        <span>📋 찍은 주류 수량 최종 확인하기 ({checkedCount}/{checklistItems.length})</span>
      </button>

      {/* 상품 사진 확대 미리보기 모달 */}
      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          className="fixed inset-0 z-50 bg-ink/70 backdrop-blur-[2px] flex items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl p-5 max-w-xs w-full shadow-2xl space-y-3 text-center animate-rise"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-ink truncate">{previewImg.name}</p>
              <button
                type="button"
                onClick={() => setPreviewImg(null)}
                className="w-8 h-8 rounded-full text-ink-faint hover:bg-sunken flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="w-full aspect-square bg-white rounded-2xl border border-line flex items-center justify-center p-3">
              <img src={previewImg.url} alt={previewImg.name} className="w-full h-full object-contain" />
            </div>
          </div>
        </div>
      )}

      {/* 최종 확인 모달 */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-ink/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-surface rounded-t-3xl sm:rounded-3xl w-full max-w-md max-h-[90vh] flex flex-col shadow-2xl animate-rise overflow-hidden">
            <div className="p-5 border-b border-line flex items-center justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-ink">📋 주류 재고 최종 확인</h3>
                <p className="text-xs text-ink-soft mt-0.5">
                  입력한 현재 재고 수량이 맞는지 한 번 더 확인해 주세요.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="w-9 h-9 rounded-full text-ink-faint hover:text-ink hover:bg-sunken flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              <h4 className="text-xs font-extrabold text-ink-soft px-1">
                ✅ 내가 입력한 주류 재고 ({checkedItems.length}개 확인됨)
              </h4>
              <div className="divide-y divide-line border border-line rounded-2xl overflow-hidden bg-canvas">
                {checkedItems.map((it) => {
                  const stock = selectedStocks[it.barcode]!;
                  const isShort = stock < it.targetStock;
                  return (
                    <div key={it.barcode} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ink truncate">{it.name}</p>
                        <p className="text-[11px] text-ink-faint">
                          {it.zone} {it.subLabel || ''} · {isShort ? '🔴 부족' : '🟢 충분'}
                        </p>
                      </div>
                      <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 tabular shrink-0">
                        {stock}개
                      </span>
                    </div>
                  );
                })}
                {checkedItems.length === 0 && (
                  <p className="p-4 text-center text-xs text-ink-faint">선택된 주류 품목이 없습니다.</p>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-line bg-surface flex gap-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="flex-1 py-3.5 rounded-2xl bg-sunken hover:bg-line text-ink font-bold text-sm"
              >
                돌아가기
              </button>
              <button
                type="button"
                onClick={handleFinalSubmit}
                disabled={checkedItems.length === 0}
                className="flex-[2] py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
                <span>실사 목록에 반영하기</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
