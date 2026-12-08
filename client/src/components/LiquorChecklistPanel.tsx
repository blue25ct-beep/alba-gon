import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Product, AuditItem } from '../types';
import { Send, X, ChevronDown, ChevronUp, RotateCcw, Wine, EyeOff, Eye } from 'lucide-react';
import { soundManager } from '../services/sound';

export interface LiquorChecklistEntry {
  targetStock: number;
  minOrderQty?: number;
  zone: string;
  subLabel?: string;
  displayName?: string;
  vendor?: 'spchain' | 'younme';
}

const LIQUOR_GROUPS = {
  A_TOP: {
    label: '🍺 A 상단',
    sub: '왼쪽 1~4단 (프리미엄 · 제로)',
    zones: ['🍺 A 상단 (1~4단)'],
  },
  A_BOTTOM: {
    label: '🍺 A 하단',
    sub: '왼쪽 5~7단 (순하리 · 인기)',
    zones: ['🍺 A 하단 (5~7단)'],
  },
  B_TOP: {
    label: '🍶 B 상단',
    sub: '오른쪽 1~3단 (소캔 · 국산캔)',
    zones: ['🍶 B 상단 (1~3단)'],
  },
  B_BOTTOM: {
    label: '🍶 B 하단',
    sub: '오른쪽 4~7단 (소주 · 피쳐)',
    zones: ['🍶 B 하단 (4~7단)', '📦 기타 등록 주류'],
  },
} as const;

type LiquorGroupKey = keyof typeof LIQUOR_GROUPS;

// 최종 확정 워크인 쿨러 배치표 기준 (A문 1~7단 · B문 1~7단)
// 목표 수량 공식: [낮음 1줄=3, 낮음 2줄=6, 높음 1줄=6, 높음 2~3줄=12] (최근 30일 5개+ 또는 90일 15개+ = 높음)
export const DEFAULT_LIQUOR_CHECKLIST_ENTRIES: [string, LiquorChecklistEntry][] = [
  // ======================== 🍺 A 상단 (왼쪽 문 1단 ~ 4단) ========================
  // A-1단 (할인X 프리미엄 7종)
  ['4901004058379', { targetStock: 12, minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '1단 · 할인X (2줄)' }], // 아사히생캔-485ml
  ['4962656135016', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '1단 · 할인X (2줄)' }], // 오리온더드래프트캔-500ml
  ['4901777153325', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '1단 · 할인X (2줄)' }], // 산토리캔-500ml
  ['050213085',     { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '1단 · 할인X', displayName: '기네스캔-440ml' }], // 기네스캔440ML
  ['0796030624964', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '1단 · 할인X' }], // 빅웨이브골든에일캔-473ml
  ['8410793336125', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '1단 · 할인X' }], // 이네딧담캔-500ml
  ['8690582702403', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '1단 · 할인X' }], // 칼스버그루나호핑캔-500ml

  // A-2단 (골든존 · 과일/RTD/소진품 + 버드와이저·기네스스타우트 · 각 1줄)
  ['8801100133818', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '2단' }], // 톡소다자두캔5%-500ml
  ['8801100133849', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '2단' }], // 톡소다애플시나몬캔-5%-500ml
  ['8801119198013', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '2단' }], // 효케츠복숭아캔-500ml
  ['8801119198075', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '2단' }], // 효케츠레몬캔-500ml
  ['5740700987502', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '2단' }], // 써머스비애플캔4.5%-500ml
  ['5740700985973', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '2단' }], // 써머스비망고라임캔-500ml
  ['4054500121099', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '2단' }], // 트롤브루자몽캔-500ml
  ['8809799890210', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '2단' }], // 빽라거캔-500ml
  ['8801021213217', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '2단' }], // 오비]버드와이저(대캔)500ml
  ['5000213030622', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '2단' }], // 기네스스타우드캔-440ml

  // A-3단 (골든존 · 수입 + 아사히 + 제로존)
  ['8423453916568', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '3단 (2줄)' }], // 쿼트캔-500ml
  ['6949352256632', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '3단' }], // 설화캔-500ml
  ['8410793286123', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '3단' }], // 에스트렐라담바르셀로나캔500ml
  ['5035766064442', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '3단' }], // 비라모레띠캔-440ml
  ['6922384911137', { targetStock: 3,  minOrderQty: 12, zone: '🍺 A 상단 (1~4단)', subLabel: '3단' }], // 하얼빈캔맥주-500ml
  ['4901004006813', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '3단 · 아사히', displayName: '아사히캔슈퍼드라이-500ml' }],
  ['4901004039026', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '3단 · 제로존' }], // 아사히스타일프리캔-500ml
  ['8801021229423', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '3단 · 제로존' }], // 버드와이저0.0캔-500ml
  ['8801027884961', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '3단 · 제로존' }], // 기네스논알콜캔-440ml

  // A-4단 (골든존 · 밀맥주/제주 · 각 1줄)
  ['4066600292821', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '4단' }], // 파울라너바이스캔-500ml
  ['4066600211822', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '4단' }], // 파울라너뮌헨라거캔-500ml
  ['4902335060215', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '4단' }], // 블루문캔-500ml
  ['8809311399184', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '4단' }], // 에델바이스캔-500ml
  ['8593868006847', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '4단' }], // 신)밀러캔-500ml
  ['8809556110223', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '4단 · 제주' }], // 제주펠롱에일캔-500ml
  ['8809556110001', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '4단 · 제주' }], // 제주위트에일캔-500ML
  ['8809707320167', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '4단' }], // 서울숲라거캔-500ml
  ['8809556112258', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '4단 · 밀맥' }], // 제주)곰표밀맥주캔-500ml
  ['8809363881286', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 상단 (1~4단)', subLabel: '4단 · 밀맥' }], // 대표밀맥주캔-500ml

  // ======================== 🍺 A 하단 (왼쪽 문 5단 ~ 7단) ========================
  // A-5단 (코젤 · 순하리 5종 · 칭타오퓨어 · 삿포로 2종)
  ['8594404008042', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '5단 (2줄)' }], // 코젤다크캔500ml
  ['8801022918906', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '5단 · 순하리', vendor: 'younme', displayName: '순하리청레몬진캔-500ml' }],
  ['8801030951582', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '5단 · 순하리' }], // 레몬진7.0캔-500ml
  ['8801022915684', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '5단 · 순하리' }], // 롯데주류]순하리유자진캔500ml(4.5)
  ['8801022915677', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '5단 · 순하리' }], // 순하리상그리아진7.0캔-500ml
  ['8801022026083', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '5단 · 순하리' }], // 자몽진9.0캔-500ml
  ['6901035607230', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '5단' }], // 칭타오퓨어생캔-500ml
  ['4901880211431', { targetStock: 6,  minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '5단 · 삿포로' }], // 삿포로생맥주70캔-500ml
  ['4901880851446', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '5단 · 삿포로' }], // 삿포로맥주(캔)-500ml

  // A-6단 (상위권 고마진)
  ['8712000057190', { targetStock: 12, minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '6단 (2줄)' }], // 하이네켄실버캔-500ml
  ['8934822520137', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '6단 · 타이거', displayName: '신)타이거라들러레몬캔-500ml' }],
  ['8809311399818', { targetStock: 3,  minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '6단 · 타이거' }], // H)타이거캔-500ml
  ['4891032840421', { targetStock: 12, minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '6단 (2줄)' }], // 산미구엘페일펠젠캔-500ML
  ['6901035603232', { targetStock: 12, minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '6단 (2줄)' }], // 비어케이]칭타오(대캔)500ml
  ['8594404115115', { targetStock: 12, minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '6단 (2줄)' }], // 필스너우르켈500캔

  // A-7단 (초인기 · 저마진)
  ['8934822470135', { targetStock: 12, minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '7단 · 초인기 (3줄)' }], // 하이네켄]하이네켄(대캔)500ml
  ['8801021214320', { targetStock: 12, minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '7단 · 초인기 (2줄)', displayName: '오비]호가든500ml' }],
  ['3080216031811', { targetStock: 12, minOrderQty: 24, zone: '🍺 A 하단 (5~7단)', subLabel: '7단 (2줄)' }], // 1664블랑캔-500ml
  ['8801021223124', { targetStock: 3,  minOrderQty: 12, zone: '🍺 A 하단 (5~7단)', subLabel: '7단', displayName: '오비]스텔라아르투아500ml' }],

  // ======================== 🍶 B 상단 (오른쪽 문 1단 ~ 3단) ========================
  // B-1단 (소캔 · 인기)
  ['8934822470111', { targetStock: 3,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '1단 · 소캔' }], // 신)하이네켄(캔)-330ml
  ['5010278103735', { targetStock: 3,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '1단 · 짐빔' }], // 짐빔하이볼레몬캔350ml
  ['4901777196698', { targetStock: 6,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '1단 · 호로요이' }], // 호로요이피치-350ml
  ['4901777251977', { targetStock: 6,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '1단 · 호로요이' }], // 호로요이화이트샤워-350ml
  ['4901004006714', { targetStock: 6,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '1단 · 아사히' }], // 아사히캔슈퍼드라이-350ml
  ['4901004057044', { targetStock: 12, minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '1단 · 아사히 (2줄)', displayName: '아사히생맥주캔-340ml' }],
  ['8801119740014', { targetStock: 6,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '1단 · 소캔' }], // 진로]테라(소캔)355ml
  ['8801858011017', { targetStock: 12, minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '1단 · 소캔 (2줄)' }], // 오비]카스(소캔)355ml

  // B-2단 (소캔 · 하이볼 · 각 1줄)
  ['8801079411108', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 상단 (1~3단)', subLabel: '2단 · 소캔' }], // 경주법주원컵-200ml
  ['5010278105746', { targetStock: 3,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '2단 · 짐빔' }], // 짐빔하이볼진저캔-350ml
  ['5010278103759', { targetStock: 3,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '2단 · 짐빔' }], // 짐빔하이볼자몽캔350ml
  ['6901035605274', { targetStock: 3,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '2단 · 소캔' }], // 칭타오캔330ml
  ['4904230075882', { targetStock: 3,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '2단 · 아사히', displayName: '아사히클리어오리지널(하이볼)-350ml' }],
  ['4901004061690', { targetStock: 3,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '2단 · 아사히' }], // 아사히생쇼쿠사이캔-340ml
  ['4904230075905', { targetStock: 3,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '2단 · 아사히', displayName: '아사히클리어레몬(하이볼)-350ml' }],
  ['8801119026019', { targetStock: 3,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '2단 · 소캔' }], // 이슬톡톡파인애플355ml
  ['8801021106878', { targetStock: 6,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '2단 · 소캔' }], // 오비라거캔-355ml
  ['8801119834409', { targetStock: 6,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '2단 · 소캔' }], // 하이트캔맥주-355ml

  // B-3단 (국산 대캔 + 카스 0.0)
  ['8801858048853', { targetStock: 3,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '3단 · 제로연결', displayName: '카스 0.0 논알콜캔-500ml' }],
  ['8801858042769', { targetStock: 6,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '3단 · 국산캔' }], // 오비]카스라이트(대캔)500ml
  ['8801858011024', { targetStock: 12, minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '3단 · 국산캔 (2줄)' }], // 오비]카스(대캔)500ml
  ['8801119381019', { targetStock: 6,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '3단 · 국산캔' }], // 진로]켈리(대캔)500ml
  ['8801030998075', { targetStock: 6,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '3단 · 국산캔', displayName: '클라우드캔-500ml' }],
  ['8801119834201', { targetStock: 3,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '3단 · 국산캔' }], // 하이트캔맥주-500ml
  ['8801119773418', { targetStock: 6,  minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '3단 · 국산캔' }], // 테라라이트캔-453ml
  ['8801119740113', { targetStock: 12, minOrderQty: 24, zone: '🍶 B 상단 (1~3단)', subLabel: '3단 · 국산캔 (2줄)' }], // 진로]테라(대캔)500ml

  // ======================== 🍶 B 하단 (오른쪽 문 4단 ~ 7단) ========================
  // B-4단 (과일소주 · 청하 · 각 1줄)
  ['8801030949060', { targetStock: 3,  minOrderQty: 12, zone: '🍶 B 하단 (4~7단)', subLabel: '4단 · 청하' }], // 별빛청하로제-295ml
  ['8801030995470', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '4단 · 청하' }], // 신)청하-300ml(지)
  ['8801137510019', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '4단 · 소주' }], // 시원소주지18%-360ml
  ['8801048121007', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '4단 · 소주' }], // 진로골드제로15.5-360ml
  ['8801100130473', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '4단 · 과일소주' }], // 좋은데이깔라만시12.5-360ml
  ['8801100133498', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '4단 · 소주', displayName: '부산갈매기 소주-360ml' }],
  ['8801100129422', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '4단 · 과일소주' }], // 톡소다블루베리5%-360ml
  ['8801022916698', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '4단 · 새로' }], // 새로오미자-360ml
  ['8801022025277', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '4단 · 새로', displayName: '새로다래-360ml' }],
  ['8801022023679', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '4단 · 새로', displayName: '새로살구-360ml' }],

  // B-5단 (메인 병소주)
  ['8801030951483', { targetStock: 3,  minOrderQty: 12, zone: '🍶 B 하단 (4~7단)', subLabel: '5단 · 병소주' }], // 별빛청하-295ml
  ['8801048101023', { targetStock: 6,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '5단 · 병소주' }], // 진로]뉴트로이즈백(병)360ml
  ['8801100129378', { targetStock: 6,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '5단 · 병소주' }], // 무학]좋은데이(병)360ml
  ['8801152136676', { targetStock: 6,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '5단 · 병소주' }], // 새로15.7%-360ml
  ['8801152135235', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '5단 · 병소주', displayName: '롯데]처음처럼(병)360ml' }],
  ['8801137520018', { targetStock: 12, minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '5단 · 병소주 (2줄)' }], // 대선]대선소주(병)360ml
  ['8801048941025', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '5단 · 병소주', displayName: '신)참이슬클20.1-360ml (빨강)' }],
  ['8801048951017', { targetStock: 12, minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '5단 · 병소주 (2줄)' }], // 진로]참이슬후레쉬(병)360ml

  // B-6단 (페트 소주 · 막걸리 4종 · 각 1줄)
  ['8801100149727', { targetStock: 3,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '6단 · 페트' }], // 좋은데이패트15.7%-360ml
  ['8801100159733', { targetStock: 6,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '6단 · 페트' }], // 무학]좋은데이(패트)640ml
  ['8801048101115', { targetStock: 6,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '6단 · 페트' }], // 진로패트640ml
  ['8801137140537', { targetStock: 6,  minOrderQty: 20, zone: '🍶 B 하단 (4~7단)', subLabel: '6단 · 페트' }], // 대선패트15.9%-640ML
  ['8802521894760', { targetStock: 3,  minOrderQty: 12, zone: '🍶 B 하단 (4~7단)', subLabel: '6단 · 막걸리' }], // 국순당)쌀바나나막걸리-750ml
  ['8802521122221', { targetStock: 3,  minOrderQty: 12, zone: '🍶 B 하단 (4~7단)', subLabel: '6단 · 막걸리' }], // 국순당쌀막걸리750pet
  ['8801147120703', { targetStock: 3,  minOrderQty: 12, zone: '🍶 B 하단 (4~7단)', subLabel: '6단 · 막걸리' }], // 순희막걸리750PET
  ['8809022381010', { targetStock: 3,  minOrderQty: 12, zone: '🍶 B 하단 (4~7단)', subLabel: '6단 · 막걸리' }], // 생탁막걸리750ml

  // B-7단 (피쳐 바닥 · 각 1줄)
  ['8801022023181', { targetStock: 3,  minOrderQty: 6,  zone: '🍶 B 하단 (4~7단)', subLabel: '7단 · 피쳐', displayName: '클라크러시패트-1.6L' }],
  ['8801119381217', { targetStock: 3,  minOrderQty: 12, zone: '🍶 B 하단 (4~7단)', subLabel: '7단 · 피쳐', displayName: '하이트]켈리피쳐-1L' }],
  ['8801119773814', { targetStock: 3,  minOrderQty: 6,  zone: '🍶 B 하단 (4~7단)', subLabel: '7단 · 피쳐', displayName: '테라라이트패트-1.6L' }],
  ['8801119730015', { targetStock: 3,  minOrderQty: 6,  zone: '🍶 B 하단 (4~7단)', subLabel: '7단 · 피쳐' }], // 진로]테라(피쳐)1.6L
  ['8801858133337', { targetStock: 3,  minOrderQty: 6,  zone: '🍶 B 하단 (4~7단)', subLabel: '7단 · 피쳐', displayName: '카스큐팩-1.6L' }],
];

export const DEFAULT_LIQUOR_CHECKLIST_BARCODES: Record<string, LiquorChecklistEntry> = Object.fromEntries(
  DEFAULT_LIQUOR_CHECKLIST_ENTRIES
);

export const LIQUOR_DRAFT_STORAGE_KEY = 'albagom_liquor_draft_v2';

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
  vendor: 'spchain' | 'younme';
  category: string;
}

interface LiquorChecklistPanelProps {
  products: Product[];
  existingAudits: AuditItem[];
  onSubmitChecklist: (items: SubmittedLiquorItem[], groupLabel: string) => void;
  onAutoSaveChecklist?: (items: SubmittedLiquorItem[]) => void;
  onRemoveAuditBarcodes?: (barcodes: string[]) => void;
  onFirstCheck?: () => void;
}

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
  const [activeGroup, setActiveGroup] = useState<LiquorGroupKey>('A_TOP');
  const [showUncheckedOnly, setShowUncheckedOnly] = useState(false);
  const [openZones, setOpenZones] = useState<Record<string, boolean>>({
    '🍺 A 상단 (1~4단)': true,
    '🍺 A 하단 (5~7단)': true,
    '🍶 B 상단 (1~3단)': true,
    '🍶 B 하단 (4~7단)': true,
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
      vendor: 'spchain' | 'younme';
    }[] = [];

    DEFAULT_LIQUOR_CHECKLIST_ENTRIES.forEach(([barcode, cfg]) => {
      const p = prodMap.get(barcode);
      const isReviewed = Boolean(p && (p.reviewStatus || p.updatedAt));
      const target = isReviewed && p ? Math.max(1, p.targetStock) : cfg.targetStock;
      const minQty = Math.max(1, p?.minOrderQty || cfg.minOrderQty || 1);
      const name = cfg.displayName || p?.name || barcode;
      const vendor: 'spchain' | 'younme' = cfg.vendor || (p?.vendor === 'younme' ? 'younme' : 'spchain');
      list.push({ barcode, name, targetStock: target, minOrderQty: minQty, zone: cfg.zone, subLabel: cfg.subLabel, vendor });
    });

    // 마스터 DB의 나머지 주류(양주·와인·화요·원소주 등, 쌀국수 오분류 제외)도 누락 없이 기타 등록 주류로 표시
    products.forEach((p) => {
      const isLiquor = p.vendor === 'spchain' || String(p.category || '').includes('주류');
      if (!isLiquor || p.name.includes('쌀국수') || p.name === 'Unknown' || p.name === 'Set') return;
      if (DEFAULT_LIQUOR_CHECKLIST_BARCODES[p.barcode]) return;
      const target = Math.max(1, p.targetStock || 4);
      list.push({
        barcode: p.barcode,
        name: p.name,
        targetStock: target,
        minOrderQty: Math.max(1, p.minOrderQty || 1),
        zone: '📦 기타 등록 주류',
        vendor: p.vendor === 'younme' ? 'younme' : 'spchain',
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
          vendor: it.vendor,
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

  const toggleZone = (zone: string) => {
    flushAutoSaveToCloud();
    setOpenZones((prev) => ({ ...prev, [zone]: !prev[zone] }));
  };

  const handleSwitchGroup = (nextGroup: LiquorGroupKey) => {
    flushAutoSaveToCloud();
    setActiveGroup(nextGroup);
  };

  const checkedItems = useMemo(
    () => checklistItems.filter((it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null),
    [checklistItems, selectedStocks]
  );

  const orderItems = useMemo(
    () => checkedItems.filter((it) => (selectedStocks[it.barcode] ?? it.targetStock) < it.targetStock),
    [checkedItems, selectedStocks]
  );

  const sufficientItems = useMemo(
    () => checkedItems.filter((it) => (selectedStocks[it.barcode] ?? 0) >= it.targetStock),
    [checkedItems, selectedStocks]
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
      A_TOP: calc(LIQUOR_GROUPS.A_TOP.zones),
      A_BOTTOM: calc(LIQUOR_GROUPS.A_BOTTOM.zones),
      B_TOP: calc(LIQUOR_GROUPS.B_TOP.zones),
      B_BOTTOM: calc(LIQUOR_GROUPS.B_BOTTOM.zones),
    };
  }, [groupedChecklist, selectedStocks]);

  const visibleZoneEntries = useMemo(() => {
    const allowed = new Set<string>(LIQUOR_GROUPS[activeGroup].zones);
    return Object.entries(groupedChecklist).filter(([zoneTitle]) => allowed.has(zoneTitle));
  }, [groupedChecklist, activeGroup]);

  const activeGroupItems = useMemo(() => {
    const allowed = new Set<string>(LIQUOR_GROUPS[activeGroup].zones);
    return checklistItems.filter((it) => allowed.has(it.zone));
  }, [checklistItems, activeGroup]);

  const activeGroupCheckedItems = useMemo(
    () => activeGroupItems.filter((it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null),
    [activeGroupItems, selectedStocks]
  );

  const activeGroupOrderItems = useMemo(
    () => activeGroupCheckedItems.filter((it) => (selectedStocks[it.barcode] ?? it.targetStock) < it.targetStock),
    [activeGroupCheckedItems, selectedStocks]
  );

  const activeGroupSufficientItems = useMemo(
    () => activeGroupCheckedItems.filter((it) => (selectedStocks[it.barcode] ?? 0) >= it.targetStock),
    [activeGroupCheckedItems, selectedStocks]
  );

  const activeGroupUncheckedCount = groupStats[activeGroup].total - groupStats[activeGroup].checked;

  const handleFinalSubmit = () => {
    const allowed = new Set<string>(LIQUOR_GROUPS[activeGroup].zones);
    const payload = buildPayloadFromStocks(selectedStocks).filter((it) => {
      const found = checklistItems.find((c) => c.barcode === it.barcode);
      return found ? allowed.has(found.zone) : false;
    });
    if (payload.length === 0) {
      alert(`[${LIQUOR_GROUPS[activeGroup].label}]에 체크된 품목이 없습니다! 먼저 발주/충분 버튼을 터치해 주세요.`);
      return;
    }
    isDirtyRef.current = false;
    dirtyCountRef.current = 0;
    writeLiquorDraft(selectedStocks);
    onSubmitChecklist(payload, LIQUOR_GROUPS[activeGroup].label);
    setShowConfirmModal(false);
  };

  return (
    <div className="space-y-4">
      {/* 대분류 4탭 (2x2): 1행 A 상단 / B 상단 · 2행 A 하단 / B 하단 */}
      <div className="grid grid-cols-2 gap-2 p-1.5 bg-sunken rounded-2xl border border-line">
        {(['A_TOP', 'B_TOP', 'A_BOTTOM', 'B_BOTTOM'] as const).map((groupKey) => {
          const isActive = activeGroup === groupKey;
          const stat = groupStats[groupKey];
          const grp = LIQUOR_GROUPS[groupKey];
          const isComplete = stat.total > 0 && stat.checked === stat.total;
          return (
            <button
              key={groupKey}
              type="button"
              onClick={() => handleSwitchGroup(groupKey)}
              className={`py-2.5 px-2.5 rounded-xl font-bold text-sm transition-all flex flex-col items-center justify-center gap-0.5 ${
                isActive
                  ? 'bg-blue-600 text-white shadow-sm'
                  : isComplete
                  ? 'bg-emerald-50/70 text-emerald-800 border border-emerald-200'
                  : 'bg-transparent text-ink-soft hover:text-ink'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <span>{grp.label}</span>
                <span
                  className={`text-[11px] px-1.5 py-0.5 rounded-full tabular font-extrabold ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : isComplete
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white text-blue-800 border border-blue-200'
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

      {/* 필터 바: Go/No-Go 요약 + 미체크만 보기 토글 */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <span className="px-2.5 py-1 rounded-full bg-red-50 text-red-700 border border-red-200 tabular">
            🔴 발주 {orderItems.length}건
          </span>
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 tabular">
            ✅ 충분 {sufficientItems.length}건
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowUncheckedOnly((v) => !v)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
            showUncheckedOnly
              ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
              : 'bg-surface text-ink-soft border-line hover:text-ink'
          }`}
        >
          {showUncheckedOnly ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          <span>미체크만 ({activeGroupUncheckedCount})</span>
        </button>
      </div>

      {/* 구역별 아코디언 카드 */}
      <div className="space-y-3">
        {visibleZoneEntries.map(([zoneTitle, items]) => {
          const isOpen = openZones[zoneTitle] ?? true;
          const zChecked = items.filter((it) => selectedStocks[it.barcode] !== undefined && selectedStocks[it.barcode] !== null).length;
          const displayItems = showUncheckedOnly
            ? items.filter((it) => selectedStocks[it.barcode] === undefined || selectedStocks[it.barcode] === null)
            : items;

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
                  {displayItems.length === 0 ? (
                    <div className="p-6 text-center text-xs font-semibold text-emerald-700 bg-emerald-50/40">
                      🎉 이 구역은 모든 품목 체크를 완료했습니다!
                    </div>
                  ) : (
                    displayItems.map((it) => {
                      const chosen = selectedStocks[it.barcode];
                      const isChecked = chosen !== undefined && chosen !== null;
                      const isGoOrder = isChecked && chosen < it.targetStock;
                      const isNoGoSufficient = isChecked && chosen >= it.targetStock;

                      return (
                        <div
                          key={it.barcode}
                          className={`p-3.5 space-y-2.5 transition-colors ${
                            isGoOrder
                              ? 'bg-red-50/45'
                              : isNoGoSufficient
                              ? 'bg-emerald-50/35'
                              : 'bg-surface'
                          }`}
                        >
                          <div className="flex items-center gap-3">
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
                                  <p className="text-[11px] text-ink-faint mt-0.5 tabular">
                                    기준 {it.targetStock}개 미만 시 발주 (1박스 {it.minOrderQty}입)
                                  </p>
                                </div>

                                {isChecked ? (
                                  <button
                                    type="button"
                                    onClick={() => handleClearItem(it.barcode)}
                                    className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full shrink-0 border transition-colors ${
                                      isGoOrder
                                        ? 'bg-red-100 text-red-700 border-red-300 hover:bg-red-200'
                                        : 'bg-emerald-100 text-emerald-800 border-emerald-300 hover:bg-red-50 hover:text-red-600 hover:border-red-200'
                                    }`}
                                    title="누르면 선택 해제"
                                  >
                                    <span>{isGoOrder ? '🔴 발주' : '✅ 충분'}</span>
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

                          {/* 목표 수량 기반 Go / No-Go 원터치 2버튼 */}
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => handleSelectStock(it.barcode, 0)}
                              className={`h-11 px-3 rounded-xl text-xs font-extrabold border transition-all tabular ${
                                isGoOrder
                                  ? 'bg-red-600 text-white border-red-600 shadow-sm ring-2 ring-red-300'
                                  : 'bg-canvas hover:bg-red-50 text-red-700 border-red-200'
                              }`}
                            >
                              🔴 발주 ({it.targetStock}개 미만)
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSelectStock(it.barcode, it.targetStock)}
                              className={`h-11 px-3 rounded-xl text-xs font-extrabold border transition-all tabular ${
                                isNoGoSufficient
                                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm ring-2 ring-emerald-300'
                                  : 'bg-canvas hover:bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              ✅ 충분 ({it.targetStock}개 이상)
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 하단 [카테고리별 완료 및 전송] 버튼 */}
      <button
        type="button"
        onClick={() => setShowConfirmModal(true)}
        className="w-full py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-base shadow-md flex items-center justify-center gap-2 transition-all"
      >
        <Send className="w-5 h-5" />
        <span>
          {LIQUOR_GROUPS[activeGroup].label} 완료 및 전송 (발주 {activeGroupOrderItems.length} · {activeGroupCheckedItems.length}/{activeGroupItems.length})
        </span>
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

      {/* 카테고리별 최종 확인 및 전송 모달 */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 bg-ink/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-surface rounded-t-3xl sm:rounded-3xl w-full max-w-md max-h-[90vh] flex flex-col shadow-2xl animate-rise overflow-hidden">
            <div className="p-5 border-b border-line flex items-center justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-ink">{LIQUOR_GROUPS[activeGroup].label} 완료 및 전송</h3>
                <p className="text-xs text-ink-soft mt-0.5">
                  발주 요청 {activeGroupOrderItems.length}종 · 충분 {activeGroupSufficientItems.length}종 (총 {activeGroupCheckedItems.length}/{activeGroupItems.length}종 체크)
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

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {activeGroupCheckedItems.length === 0 ? (
                <div className="py-10 text-center text-sm text-ink-soft">
                  이 구역에 체크된 품목이 없습니다.
                </div>
              ) : (
                <>
                  {activeGroupOrderItems.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-extrabold text-red-700 px-1">
                        🔴 발주 요청 ({activeGroupOrderItems.length}종 · 각 1박스)
                      </p>
                      {activeGroupOrderItems.map((it) => (
                        <div
                          key={it.barcode}
                          className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-red-50/70 border border-red-200"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-ink truncate">{it.name}</p>
                            <p className="text-[10px] text-ink-soft">
                              {it.subLabel || it.zone} · 1박스({it.minOrderQty}입)
                            </p>
                          </div>
                          <span className="text-xs font-extrabold text-red-700 shrink-0">발주 Go</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {activeGroupSufficientItems.length > 0 && (
                    <div className="px-3.5 py-3 rounded-xl bg-emerald-50/60 border border-emerald-200 flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-800">✅ 재고 충분 (발주 제외)</span>
                      <span className="text-xs font-extrabold text-emerald-700 tabular">{activeGroupSufficientItems.length}종</span>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="p-4 border-t border-line bg-sunken/50 flex gap-2">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="flex-1 py-3 rounded-xl border border-line bg-surface font-bold text-sm text-ink-soft"
              >
                다시 확인
              </button>
              <button
                type="button"
                onClick={handleFinalSubmit}
                className="flex-[2] py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-sm flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Send className="w-4 h-4" />
                <span>{LIQUOR_GROUPS[activeGroup].label} 완료 및 전송</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
