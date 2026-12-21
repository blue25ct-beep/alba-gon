import { Product, AuditItem, BarcodeAlias, OrderFailure, AppSettings, OrderHistoryEntry } from '../types';
import seedProducts from '../data/seedProducts.json';
import { getBusinessDateKey, getBusinessDateParts, getYesterdayBusinessDateParts } from '../utils/businessDay';
import { cleanWorkerProductName } from '../utils/productNameFormat';

const KEYS = {
  PRODUCTS: 'albagom_products_v3',
  AUDITS: 'albagom_audits_v1',
  ALIASES: 'albagom_aliases_v1',
  FAILURES: 'albagom_failures_v1',
  ORDER_HISTORY: 'albagom_order_history_v1',
  SETTINGS: 'albagom_settings_v1',
  LAST_CLEARED_AUDITS: 'albagom_last_cleared_audits_v1',
  RECENT_DELETED_AUDITS: 'albagom_recent_deleted_audits_v1',
  DELETED_TOMBSTONES: 'albagom_deleted_tombstones_v1',
  WORKER_SAFETY_BACKUP: 'albagom_worker_safety_backup_v1',
  CUSTOMIZED_PRODUCT_SETTINGS: 'albagom_customized_product_settings_v1',
  ARCHIVED_AUDITS: 'albagom_archived_audits_by_date_v1',
  SEED_SYNC_SIGNATURE: 'albagom_seed_sync_sig_v1',
};

// seedProducts.json 목표재고/발주단위 변경 자동 감지용 경량 시그니처
const SEED_PRODUCTS_SIGNATURE = (() => {
  const list = seedProducts as Product[];
  let hash = 2166136261;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const key = `${item.barcode}:${item.targetStock}:${item.minOrderQty}:${item.reviewStatus || ''}`;
    for (let j = 0; j < key.length; j++) {
      hash ^= key.charCodeAt(j);
      hash = Math.imul(hash, 16777619);
    }
  }
  return `${list.length}_${(hash >>> 0).toString(16)}`;
})();

// 공통 단일 영업일 유틸(businessDay.ts) 사용 — 오전 9시 KST 경계
function getBusinessDayKey(ms: number): string {
  return getBusinessDateKey(ms);
}

// 당일(현재 영업일: 오전 9시~익일 오전 9시) 실사 여부 판정 헬퍼 (과거 세션 데이터의 현재 화면 혼입 원천 차단)
export function isTodayAudit(item: any): boolean {
  if (!item) return false;
  const nowMs = Date.now();
  const currentBizKey = getBusinessDayKey(nowMs);

  // 1. id 타임스탬프 (밀리초) 검사 — 오전 9시 기준 동일 영업일이면 당일 실사로 인정
  const t = parseInt(item.id, 10);
  if (!isNaN(t) && t > 1000000000000) {
    return getBusinessDayKey(t) === currentBizKey;
  }

  // 2. updatedAt 날짜 문자열 검사 (밀리초 id가 없는 구형 데이터 폴백)
  const { year: todayYear, month: todayM, day: todayD } = getBusinessDateParts(nowMs);
  if (item.updatedAt && typeof item.updatedAt === 'string') {
    if (
      item.updatedAt.includes(todayM + '. ' + todayD + '.') ||
      item.updatedAt.includes(todayM + '월 ' + todayD + '일') ||
      item.updatedAt.includes(todayYear + '-' + String(todayM).padStart(2, '0') + '-' + String(todayD).padStart(2, '0'))
    ) {
      return true;
    }
    if (/\d{1,2}\.\s*\d{1,2}\./.test(item.updatedAt) || /\d{4}-\d{2}-\d{2}/.test(item.updatedAt)) {
      return false;
    }
  }

  return true;
}

const DEFAULT_SETTINGS: AppSettings = {
  managerPin: '1180',
  younmeId: '1060',
  younmePw: '',
  spchainId: '047458',
  spchainPw: '0474581227',
  workerName: '주간알바',
  workers: [
    { id: '0280', name: '정금희' },
    { id: '4041', name: '손명원' },
    { id: '1311', name: '김승곤' },
    { id: '6850', name: '하진현' },
    { id: '1060', name: '최정분' },
    { id: '2141', name: '이윤서' },
  ],
  autoOrderEnabled: true,
  discordWebhookUrl: '',
  warehouseDiscordWebhookUrl: '',
  tempDiscordWebhookUrl: '',
};

const DEFAULT_ORDER_HISTORY: OrderHistoryEntry[] = [
  {
    id: 'order_1791899340000',
    orderDate: '2026. 10. 13. 오후 10:49',
    vendor: 'SPCHAIN',
    items: [
      {
        barcode: '8934822470135',
        productName: '하이네켄]하이네켄(대캔)500ml',
        currentStock: 0,
        targetStock: 24,
        recommendedQty: 24,
        finalOrderQty: 24,
        minOrderQty: 24,
        isBelowMinQty: false,
        category: '주류',
        vendor: 'spchain',
        cost: 2388,
        price: 4500,
        status: 'ORDERED'
      },
      {
        barcode: '4891032840421',
        productName: '산미구엘페일펠젠캔-500ML',
        currentStock: 1,
        targetStock: 25,
        recommendedQty: 24,
        finalOrderQty: 24,
        minOrderQty: 24,
        isBelowMinQty: false,
        category: '주류',
        vendor: 'spchain',
        cost: 2200,
        price: 4000,
        status: 'ORDERED'
      },
      {
        barcode: '8801048951017',
        productName: '진로]참이슬후레쉬(병)360ml',
        currentStock: 5,
        targetStock: 20,
        recommendedQty: 15,
        finalOrderQty: 15,
        minOrderQty: 1,
        isBelowMinQty: false,
        category: '주류',
        vendor: 'spchain',
        cost: 1309,
        price: 1800,
        status: 'ORDERED'
      },
      {
        barcode: '8801119740113',
        productName: '진로]테라(대캔)500ml',
        currentStock: 8,
        targetStock: 32,
        recommendedQty: 24,
        finalOrderQty: 24,
        minOrderQty: 24,
        isBelowMinQty: false,
        category: '주류',
        vendor: 'spchain',
        cost: 1915,
        price: 2800,
        status: 'ORDERED'
      },
      {
        barcode: '8801119740014',
        productName: '진로]테라(소캔)355ml',
        currentStock: 6,
        targetStock: 30,
        recommendedQty: 24,
        finalOrderQty: 24,
        minOrderQty: 24,
        isBelowMinQty: false,
        category: '주류',
        vendor: 'spchain',
        cost: 1450,
        price: 2100,
        status: 'ORDERED'
      },
      {
        barcode: '4901004006714',
        productName: '아사히]생맥주수퍼드라이(소캔)340ml',
        currentStock: 6,
        targetStock: 30,
        recommendedQty: 24,
        finalOrderQty: 24,
        minOrderQty: 24,
        isBelowMinQty: false,
        usingAliasBarcode: '4901004006714',
        category: '주류',
        vendor: 'spchain',
        cost: 2388,
        price: 4500,
        status: 'ORDERED'
      },
      {
        barcode: '8801048952014',
        productName: '진로]참이슬오리지널(병)360ml',
        currentStock: 4,
        targetStock: 24,
        recommendedQty: 20,
        finalOrderQty: 20,
        minOrderQty: 1,
        isBelowMinQty: false,
        category: '주류',
        vendor: 'spchain',
        cost: 1309,
        price: 1800,
        status: 'ORDERED'
      }
    ],
    totalAmount: 293997
  }
];

// 발주 시점 대체 발주 매핑 (근무자 재고 체크는 원본 상품·목표재고 유지, 부족 시 대체 상품으로 자동 발주)
export interface OrderSubstituteRule {
  orderBarcode: string;
  orderProductName: string;
  orderMinQty: number;
  cost: number;
  price: number;
}

export const ORDER_SUBSTITUTE_RULES: Record<string, OrderSubstituteRule> = {
  '8807949110270': {
    orderBarcode: '9908024017367',
    orderProductName: '*컵앤팩]아이스커피컵(16온스)(카페)',
    orderMinQty: 50,
    cost: 107,
    price: 0,
  },
};

export const storageService = {
  // --- 발주 내역 (Order History) ---

  getOrderHistory(): OrderHistoryEntry[] {
    try {
      const data = localStorage.getItem(KEYS.ORDER_HISTORY);
      if (data) {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      // 로컬 스토리지가 비어있을 경우 초기 보관 기록 로드
      return DEFAULT_ORDER_HISTORY;
    } catch {
      return DEFAULT_ORDER_HISTORY;
    }
  },

  saveOrderHistory(history: OrderHistoryEntry[], syncToApi = true): void {
    try {
      const trimmed = history.slice(0, 300);
      const currentRaw = localStorage.getItem(KEYS.ORDER_HISTORY);
      const newRaw = JSON.stringify(trimmed);
      if (currentRaw === newRaw) {
        return;
      }
      localStorage.setItem(KEYS.ORDER_HISTORY, newRaw);

      if (syncToApi) {
        // PC 로컬 REST API로도 백그라운드 전송하여 PC 하드디스크에 영구 보존
        fetch('http://localhost:3001/api/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: newRaw.startsWith('{') ? newRaw : JSON.stringify({ history: trimmed })
        }).catch(() => {});
      }
    } catch (e) {
      console.error('Failed to save order history', e);
    }
  },

  addOrderHistory(entry: OrderHistoryEntry): void {
    const history = this.getOrderHistory();
    // 중복 추가 방지 (동일 ID)
    const existsIdx = history.findIndex(h => h.id === entry.id);
    if (existsIdx >= 0) {
      history[existsIdx] = entry;
    } else {
      history.unshift(entry);
    }
    this.saveOrderHistory(history);
  },

  deleteOrderHistory(id: string): void {
    const history = this.getOrderHistory().filter(h => h.id !== id);
    this.saveOrderHistory(history);
    fetch(`http://localhost:3001/api/history/${id}`, { method: 'DELETE' }).catch(() => {});
  },

  clearOrderHistory(): void {
    this.saveOrderHistory([]);
  },

    getCustomizedSettings(): Record<string, { name?: string; targetStock?: number; minOrderQty?: number; cost?: number; coupangUrl?: string; coupangPackSize?: number; reviewStatus?: string; updatedAt?: string }> {
    try {
      const data = localStorage.getItem(KEYS.CUSTOMIZED_PRODUCT_SETTINGS);
      return data ? JSON.parse(data) : {};
    } catch {
      return {};
    }
  },

  recordCustomizedSetting(barcode: string, setting: { name?: string; targetStock?: number; minOrderQty?: number; cost?: number; coupangUrl?: string; coupangPackSize?: number; reviewStatus?: string; updatedAt?: string }): void {
    try {
      const all = this.getCustomizedSettings();
      all[barcode] = { ...all[barcode], ...setting };
      localStorage.setItem(KEYS.CUSTOMIZED_PRODUCT_SETTINGS, JSON.stringify(all));
    } catch (e) {
      console.error('Failed to record customized setting', e);
    }
  },

  // 주류 목표재고/발주단위 및 오분류 상품 1회성 마이그레이션 — 과거 브라우저 캐시 자동 정리
  migrateLiquorTargetStocksOnce(liquorMap: Record<string, { targetStock: number; minOrderQty?: number; displayName?: string }>): boolean {
    const MIGRATION_KEY = 'albagom_liquor_targets_migrated_v14';
    const RICE_NOODLE_BARCODES = new Set(['8803060080805', '8803060080942']);
    const ALIASED_DUPLICATE_BARCODES = new Set(['8888017220046', '4066600601920', '8808244201045', '8808244201014']);
    const DISCONTINUED_BARCODES = new Set(['8801117650605']); // 오리온]와우블랙레몬껌(까망풍선)21g(500)
    const MASTER_TARGET_UPDATES: Record<string, { targetStock?: number; minOrderQty?: number; name?: string; price?: number; cost?: number }> = {
      '8801115114031': { targetStock: 1 }, // 서울)서울우유200ml (2 -> 1)
      '8801066066069': { targetStock: 2 }, // (1+1)대림]크라비아데일리80g(D+1) (3 -> 2)
      '8806011416142': { name: 'CP] 박카스 얼박 복숭아 210mL' },
      '8801073211469': { targetStock: 2 }, // 삼양]까르보불닭볶음면큰컵105g(1900) (16 -> 2)
      '8801073211032': { targetStock: 2 }, // 삼양]불닭볶음탕면큰컵120g(1900) (16 -> 2)
      '8801043016070': { targetStock: 4 }, // 농심]튀김우동큰사발(1600) (16 -> 4)
      '8801043068178': { targetStock: 3 }, // 수입]멘토스사워파인애플맛37.5g(900) (24 -> 3)
      '6921211104292': { targetStock: 3 }, // 수입]멘토스레인보우맛37.5g(900) (24 -> 3)
      '8990800000053': { targetStock: 3 }, // 수입]멘토스과일맛37.5g(900) (24 -> 3)
      '8801097150010': { targetStock: 3 }, // 동아]포카리스웨트캔245ml (30 -> 3)
      '8801056048150': { targetStock: 4 }, // (2***1)칠성]칸타타스윗아메리카노캔200ml-33%할인 (30 -> 4)
      '9908024017367': { name: '*컵앤팩]아이스커피컵(16온스)(카페)', targetStock: 50, minOrderQty: 50 },
      // 월·목체크 19종 마스터 단일화 동기화 (생수 4종 + 팬티 9종 + 삼선슬리퍼 6종)
      '8808244101093': { targetStock: 18, minOrderQty: 6, name: '광동]삼다수무라벨2L' }, // 광동]삼다수무라벨2L (3번들)
      '8808244101109': { targetStock: 60, minOrderQty: 20, name: '광동]삼다수무라벨500ml' }, // 광동]삼다수무라벨500ml (3번들)
      '8801117070007': { targetStock: 40, minOrderQty: 20 }, // 닥터유 제주용암수 530ml (2번들)
      '8809368801074': { targetStock: 2 },
      '8809368801081': { targetStock: 2 },
      '8809368801111': { targetStock: 2 },
      '8809368801128': { targetStock: 2 },
      '8809368801142': { targetStock: 2 },
      '8809368801159': { targetStock: 2 },
      '8809368801166': { targetStock: 2 },
      '8809368801692': { targetStock: 2 },
      '8809368801708': { targetStock: 2 },
      '8806329332714': { targetStock: 2 },
      '8806329332752': { targetStock: 2 },
      '8806329332769': { targetStock: 2 },
      '8806329332776': { targetStock: 2 },
      '8806329332783': { targetStock: 2 },
      '8806329332790': { targetStock: 2 },
      // 쿠팡(CP]) 전환 음료 3종 (광동 헛개차 1.5L, 파워오투 오렌지레몬·애플키위 500ml)
      '8806002009391': { name: 'CP] 광동 힘찬하루 헛개차 1.5L', price: 2500, cost: 1700 },
      '4005906404835': { name: 'CP] 농심 파워오투 오렌지레몬맛 500ml' },
      '4005906404811': { name: 'CP] 농심 파워오투 애플키위향 500ml' },
      '8801105907605': { name: 'CP] 미닛메이드 레몬에이드 350ml' },
    };
    try {
      if (localStorage.getItem(MIGRATION_KEY) === 'done') return false;
      const customized = this.getCustomizedSettings();
      let customChanged = false;
      DISCONTINUED_BARCODES.forEach((bc) => {
        if (customized[bc]) {
          delete customized[bc];
          customChanged = true;
        }
      });
      Object.entries(liquorMap).forEach(([bc, cfg]) => {
        if (customized[bc]) {
          const next = { ...customized[bc] };
          let dirty = false;
          if (next.targetStock !== cfg.targetStock) {
            next.targetStock = cfg.targetStock;
            dirty = true;
          }
          if (cfg.minOrderQty !== undefined && next.minOrderQty !== cfg.minOrderQty) {
            next.minOrderQty = cfg.minOrderQty;
            dirty = true;
          }
          if (bc === '8801022023181' && (!next.name || next.name === 'Unknown')) {
            next.name = cfg.displayName || '클라크러시패트-1.6L';
            dirty = true;
          }
          if (dirty) {
            customized[bc] = next;
            customChanged = true;
          }
        }
      });
      Object.entries(MASTER_TARGET_UPDATES).forEach(([bc, patch]) => {
        if (customized[bc]) {
          const next = { ...customized[bc] };
          let dirty = false;
          if (patch.targetStock !== undefined && next.targetStock !== patch.targetStock) {
            next.targetStock = patch.targetStock;
            dirty = true;
          }
          if (patch.minOrderQty !== undefined && next.minOrderQty !== patch.minOrderQty) {
            next.minOrderQty = patch.minOrderQty;
            dirty = true;
          }
          if (patch.name !== undefined && next.name !== patch.name) {
            next.name = patch.name;
            dirty = true;
          }
          if (dirty) {
            customized[bc] = next;
            customChanged = true;
          }
        }
      });
      if (customChanged) {
        localStorage.setItem(KEYS.CUSTOMIZED_PRODUCT_SETTINGS, JSON.stringify(customized));
      }

      const raw = localStorage.getItem(KEYS.PRODUCTS);
      if (raw) {
        const list: Product[] = JSON.parse(raw);
        let prodChanged = false;
        const cleaned = list
          .filter((p) => Boolean(p && p.barcode && p.name && p.name.trim() !== '' && !ALIASED_DUPLICATE_BARCODES.has(p.barcode) && !DISCONTINUED_BARCODES.has(p.barcode)))
          .map((p) => {
            const cfg = liquorMap[p.barcode];
            if (cfg) {
              const updated = { ...p };
              if (updated.targetStock !== cfg.targetStock) {
                updated.targetStock = cfg.targetStock;
                prodChanged = true;
              }
              if (cfg.minOrderQty !== undefined && updated.minOrderQty !== cfg.minOrderQty) {
                updated.minOrderQty = cfg.minOrderQty;
                prodChanged = true;
              }
              if (p.barcode === '8801022023181' && (!updated.name || updated.name === 'Unknown')) {
                updated.name = cfg.displayName || '클라크러시패트-1.6L';
                updated.vendor = 'spchain';
                updated.category = '주류';
                prodChanged = true;
              }
              return updated;
            }
            if (RICE_NOODLE_BARCODES.has(p.barcode) && p.category === '주류') {
              prodChanged = true;
              return { ...p, category: '라면/면류', vendor: 'younme' as const };
            }
            if (p.barcode === '8801118400957' && (!p.targetStock || p.targetStock <= 0)) {
              prodChanged = true;
              return { ...p, targetStock: 1 };
            }
            if (p.barcode === '8801118034909' && (!p.targetStock || p.targetStock <= 0)) {
              prodChanged = true;
              return { ...p, targetStock: 2 };
            }
            const masterPatch = MASTER_TARGET_UPDATES[p.barcode];
            if (masterPatch) {
              const updated = { ...p };
              let dirty = false;
              if (masterPatch.targetStock !== undefined && updated.targetStock !== masterPatch.targetStock) {
                updated.targetStock = masterPatch.targetStock;
                dirty = true;
              }
              if (masterPatch.minOrderQty !== undefined && updated.minOrderQty !== masterPatch.minOrderQty) {
                updated.minOrderQty = masterPatch.minOrderQty;
                dirty = true;
              }
              if (masterPatch.name !== undefined && updated.name !== masterPatch.name) {
                updated.name = masterPatch.name;
                dirty = true;
              }
              if (masterPatch.price !== undefined && updated.price !== masterPatch.price) {
                updated.price = masterPatch.price;
                dirty = true;
              }
              if (masterPatch.cost !== undefined && updated.cost !== masterPatch.cost) {
                updated.cost = masterPatch.cost;
                dirty = true;
              }
              if (dirty) {
                prodChanged = true;
                return updated;
              }
            }
            return p;
          });
        if (cleaned.length !== list.length) prodChanged = true;
        if (prodChanged) {
          localStorage.setItem(KEYS.PRODUCTS, JSON.stringify(cleaned));
        }
      }
      localStorage.setItem(MIGRATION_KEY, 'done');
      return true;
    } catch {
      return false;
    }
  },

getProducts(): Product[] {
    try {
      const customized = this.getCustomizedSettings();
      let list: Product[] = [];
      const data = localStorage.getItem(KEYS.PRODUCTS);
      if (data) {
        list = JSON.parse(data);
        // 최신 seedProducts.json 배포 시 구형 브라우저 캐시의 목표재고/검토상태 자동 동기화
        // (현재 기기에서 점장님이 직접 수정한 customized 항목은 그대로 보존)
        const syncedSig = localStorage.getItem(KEYS.SEED_SYNC_SIGNATURE);
        if (syncedSig !== SEED_PRODUCTS_SIGNATURE) {
          const seedMap = new Map<string, Product>();
          (seedProducts as Product[]).forEach((sp) => {
            if (sp?.barcode) seedMap.set(sp.barcode, sp);
          });
          const existingBarcodes = new Set<string>();
          let mergedChanged = false;
          list = list.map((p) => {
            existingBarcodes.add(p.barcode);
            const sp = seedMap.get(p.barcode);
            const c = customized[p.barcode];
            if (!sp || c) return p;
            if (
              p.targetStock !== sp.targetStock ||
              p.minOrderQty !== sp.minOrderQty ||
              p.reviewStatus !== sp.reviewStatus ||
              (!p.updatedAt && sp.updatedAt)
            ) {
              mergedChanged = true;
              return {
                ...p,
                targetStock: sp.targetStock,
                minOrderQty: sp.minOrderQty ?? p.minOrderQty,
                reviewStatus: sp.reviewStatus ?? p.reviewStatus,
                updatedAt: sp.updatedAt ?? p.updatedAt,
              };
            }
            return p;
          });
          (seedProducts as Product[]).forEach((sp) => {
            if (sp?.barcode && !existingBarcodes.has(sp.barcode)) {
              list.push(sp);
              mergedChanged = true;
            }
          });
          if (mergedChanged) {
            localStorage.setItem(KEYS.PRODUCTS, JSON.stringify(list));
          }
          localStorage.setItem(KEYS.SEED_SYNC_SIGNATURE, SEED_PRODUCTS_SIGNATURE);
        }
      } else {
        list = seedProducts as Product[];
        localStorage.setItem(KEYS.PRODUCTS, JSON.stringify(list));
        localStorage.setItem(KEYS.SEED_SYNC_SIGNATURE, SEED_PRODUCTS_SIGNATURE);
      }
      // 점장님이 직접 수정한 목표재고/발주단위 영구 보존 및 최우선 적용
      if (Object.keys(customized).length > 0) {
        list = list.map(p => {
          const c = customized[p.barcode];
          if (c) {
            return {
            ...p,
            name: c.name || p.name,
            targetStock: c.targetStock !== undefined ? c.targetStock : p.targetStock,
              minOrderQty: c.minOrderQty !== undefined ? c.minOrderQty : p.minOrderQty,
              cost: c.cost !== undefined ? c.cost : p.cost,
              coupangUrl: c.coupangUrl || p.coupangUrl,
              coupangPackSize: c.coupangPackSize !== undefined ? c.coupangPackSize : p.coupangPackSize,
              reviewStatus: (c.reviewStatus as any) || p.reviewStatus,
              updatedAt: c.updatedAt || p.updatedAt,
            };
          }
          return p;
        });
      }
      return list;
    } catch {
      return seedProducts as Product[];
    }
  },

  saveProducts(products: Product[], syncToApi = true): void {
    const customized = this.getCustomizedSettings();
    const secured = products.map(p => {
      const c = customized[p.barcode];
      if (c) {
        return {
            ...p,
            name: c.name || p.name,
            targetStock: c.targetStock !== undefined ? c.targetStock : p.targetStock,
          minOrderQty: c.minOrderQty !== undefined ? c.minOrderQty : p.minOrderQty,
          cost: c.cost !== undefined ? c.cost : p.cost,
          coupangUrl: c.coupangUrl || p.coupangUrl,
          coupangPackSize: c.coupangPackSize !== undefined ? c.coupangPackSize : p.coupangPackSize,
          reviewStatus: (c.reviewStatus as any) || p.reviewStatus,
          updatedAt: c.updatedAt || p.updatedAt,
        };
      }
      return p;
    });
    localStorage.setItem(KEYS.PRODUCTS, JSON.stringify(secured));
    if (syncToApi) {
      fetch('http://localhost:3001/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ products: secured })
      }).catch(() => {});
    }
  },

  addProduct(product: Product): void {
    const list = this.getProducts();
    const index = list.findIndex(p => p.barcode === product.barcode);
    if (index >= 0) {
      list[index] = { ...list[index], ...product, updatedAt: new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) };
    } else {
      list.unshift({ ...product, updatedAt: new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) });
    }
    this.saveProducts(list);
  },

  updateProductMinOrderQty(barcode: string, minOrderQty: number): void {
    const safeVal = Math.max(1, minOrderQty);
    const nowStr = new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    this.recordCustomizedSetting(barcode, { minOrderQty: safeVal, reviewStatus: 'MODIFIED', updatedAt: nowStr });
    const list = this.getProducts();
    const idx = list.findIndex(p => p.barcode === barcode);
    if (idx >= 0) {
      list[idx] = { 
        ...list[idx], 
        minOrderQty: safeVal, 
        reviewStatus: 'MODIFIED', 
        updatedAt: nowStr 
      };
      this.saveProducts(list);
    }
    const audits = this.getAudits();
    const aIdx = audits.findIndex(a => a.barcode === barcode);
    if (aIdx >= 0) {
      audits[aIdx].minOrderQty = safeVal;
      this.saveAudits(audits);
    }
  },

  
  // D+1(하루 뒤 배송) 상품 여부 판별
  isDPlus1Product(barcodeOrProduct: string | Product | undefined, fallbackName?: string): boolean {
    if (!barcodeOrProduct) {
      return Boolean(fallbackName && fallbackName.toUpperCase().includes('D+1'));
    }
    const p = typeof barcodeOrProduct === 'string' ? this.findProduct(barcodeOrProduct).product : barcodeOrProduct;
    if (p?.isDPlus1) return true;
    const name = p?.name || fallbackName || '';
    return name.toUpperCase().includes('D+1');
  },

  // 특정 날짜 문자열(orderDate / lastOrderDate)이 전날 영업일(오전 9시 KST 기준 어제)인지 판별
  isDateStringYesterday(dateStr?: string): boolean {
    if (!dateStr || typeof dateStr !== 'string') return false;
    const { year: yYear, month: yM, day: yD, dateKey: yIso } = getYesterdayBusinessDateParts();

    if (dateStr.includes(yIso)) return true;
    // 예: "2026. 11. 22. 오후..." 또는 "11. 22. 오후..."
    const m1 = dateStr.match(/(?:(\d{4})\.\s*)?(\d{1,2})\.\s*(\d{1,2})\./);
    if (m1) {
      const yr = m1[1] ? parseInt(m1[1], 10) : yYear;
      const mo = parseInt(m1[2], 10);
      const da = parseInt(m1[3], 10);
      if (yr === yYear && mo === yM && da === yD) return true;
    }
    return false;
  },

  // 전날 영업일(오전 9시 KST 기준 어제) 발주된 바코드 집합 반환 (D+1 상품 오늘 발주 자동 제외용)
  getYesterdayOrderedBarcodes(externalBarcodes?: string[]): Set<string> {
    const result = new Set<string>(externalBarcodes || []);
    try {
      const history = this.getOrderHistory();
      const { dateKey: yIso } = getYesterdayBusinessDateParts();

      for (const h of history) {
        let isYest = this.isDateStringYesterday(h.orderDate);
        if (!isYest && h.id) {
          const ts = parseInt(String(h.id).replace(/[^0-9]/g, ''), 10);
          if (!isNaN(ts) && ts > 1000000000000) {
            if (getBusinessDayKey(ts) === yIso) {
              isYest = true;
            }
          }
        }
        if (isYest && Array.isArray(h.items)) {
          for (const it of h.items) {
            if ((it.finalOrderQty === undefined || it.finalOrderQty > 0) && it.barcode) {
              result.add(it.barcode);
              if (it.usingAliasBarcode) result.add(it.usingAliasBarcode);
            }
          }
        }
      }

      const products = this.getProducts();
      for (const p of products) {
        if (p.lastOrderDate && this.isDateStringYesterday(p.lastOrderDate)) {
          result.add(p.barcode);
        }
      }
    } catch {}
    return result;
  },

  updateProductLastOrderDate(barcodes: string[]): void {
    const list = this.getProducts();
    let updated = false;
    const nowStr = new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    
    for (let i = 0; i < list.length; i++) {
      if (barcodes.includes(list[i].barcode)) {
        list[i] = { ...list[i], lastOrderDate: nowStr };
        updated = true;
      }
    }
    
    if (updated) {
      this.saveProducts(list);
    }
  },

  
  markProductAsReviewed(barcode: string): void {
    const list = this.getProducts();
    const idx = list.findIndex(p => p.barcode === barcode);
    const nowStr = new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    if (idx >= 0) {
      list[idx] = { 
        ...list[idx], 
        reviewStatus: 'APPROPRIATE', 
        reviewedAt: nowStr, 
        updatedAt: list[idx].updatedAt || nowStr 
      };
      this.saveProducts(list);
    }
    const audits = this.getAudits();
    const aIdx = audits.findIndex(a => a.barcode === barcode);
    if (aIdx >= 0) {
      if (list[idx]?.updatedAt) audits[aIdx].updatedAt = list[idx].updatedAt;
      this.saveAudits(audits);
    }
  },

  updateProductTargetStock(barcode: string, targetStock: number): void {
    const safeVal = Math.max(0, targetStock);
    const nowStr = new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    this.recordCustomizedSetting(barcode, { targetStock: safeVal, reviewStatus: 'MODIFIED', updatedAt: nowStr });
    const list = this.getProducts();
    const idx = list.findIndex(p => p.barcode === barcode);
    if (idx >= 0) {
      list[idx] = { 
        ...list[idx], 
        targetStock: safeVal, 
        reviewStatus: 'MODIFIED', 
        updatedAt: nowStr 
      };
      this.saveProducts(list);
    }
    const audits = this.getAudits();
    const aIdx = audits.findIndex(a => a.barcode === barcode);
    if (aIdx >= 0) {
      audits[aIdx].targetStock = safeVal;
      this.saveAudits(audits);
    }
  },

  updateProductCost(
    barcode: string,
    newCost: number,
    meta?: { coupangUrl?: string; packSize?: number; note?: string; source?: 'COUPANG_APPROVAL' | 'MANUAL' }
  ): Product | null {
    const safeCost = Math.max(0, Math.round(Number(newCost) || 0));
    const nowStr = new Date().toLocaleString('ko-KR', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    const list = this.getProducts();
    const idx = list.findIndex((p) => p.barcode === barcode);
    if (idx < 0) return null;

    const prev = list[idx];
    const prevCost = Number(prev.cost) || 0;
    const historyEntry = {
      prevCost,
      newCost: safeCost,
      changedAt: nowStr,
      source: meta?.source || ('COUPANG_APPROVAL' as const),
      productUrl: meta?.coupangUrl,
      note: meta?.note,
    };

    const nextProduct: Product = {
      ...prev,
      cost: safeCost,
      coupangUrl: meta?.coupangUrl || prev.coupangUrl,
      coupangPackSize: meta?.packSize || prev.coupangPackSize,
      costHistory: [...(prev.costHistory || []).slice(-19), historyEntry],
      reviewStatus: 'MODIFIED',
      updatedAt: nowStr,
    };

    this.recordCustomizedSetting(barcode, {
      cost: safeCost,
      coupangUrl: nextProduct.coupangUrl,
      coupangPackSize: nextProduct.coupangPackSize,
      reviewStatus: 'MODIFIED',
      updatedAt: nowStr,
    });

    list[idx] = nextProduct;
    this.saveProducts(list, true);
    return nextProduct;
  },

  findProduct(barcode: string): { product?: Product; alias?: BarcodeAlias } {
    const aliases = this.getAliases();
    const alias = aliases.find(a => a.oldBarcode === barcode);
    const targetBarcode = alias ? alias.newBarcode : barcode;

    const products = this.getProducts();
    let product = products.find(p => p.barcode === targetBarcode || p.barcode === barcode);
    if (product) {
      const customized = this.getCustomizedSettings()[product.barcode];
      if (customized) {
        product = {
          ...product,
          name: (customized.name && customized.name.trim()) ? customized.name : product.name,
          targetStock: customized.targetStock !== undefined ? customized.targetStock : product.targetStock,
          minOrderQty: customized.minOrderQty !== undefined ? customized.minOrderQty : product.minOrderQty,
          cost: customized.cost !== undefined ? customized.cost : product.cost,
          coupangUrl: customized.coupangUrl || product.coupangUrl,
          coupangPackSize: customized.coupangPackSize !== undefined ? customized.coupangPackSize : product.coupangPackSize,
          reviewStatus: (customized.reviewStatus as any) || product.reviewStatus,
          updatedAt: customized.updatedAt || product.updatedAt,
        };
      }
    }

    return { product, alias };
  },

  // ?ъ옣???붿껌: 諛붿퐫??留덉?留?4~5?먮━ 鍮좊Ⅸ ?⑦꽩 留ㅼ묶 諛??곹뭹紐?寃??
  searchProductsByPattern(
    query: string,
    maxResults = 20,
    options?: { categoryMode?: 'YOUNME' | 'CHILLED' | 'SPCHAIN' }
  ): Product[] {
    const q = query.trim().toLowerCase();
    if (!q || q.length < 2) return [];

    let products = this.getProducts();
    if (options?.categoryMode === 'YOUNME') {
      products = products.filter((p) => {
        const isLiquor = p.vendor === 'spchain' || p.category === '주류';
        const isChilled =
          p.vendor === 'chilled' ||
          Boolean(p.category && (p.category.includes('저온') || p.category.includes('냉장') || p.category.includes('냉동')));
        return !isLiquor && !isChilled;
      });
    } else if (options?.categoryMode === 'SPCHAIN') {
      products = products.filter((p) => p.vendor === 'spchain' || p.category === '주류');
    } else if (options?.categoryMode === 'CHILLED') {
      products = products.filter(
        (p) =>
          p.vendor === 'chilled' ||
          Boolean(p.category && (p.category.includes('저온') || p.category.includes('냉장') || p.category.includes('냉동')))
      );
    }

    const tokens = q.split(/\s+/).filter(Boolean);
    const sortByRecency = (arr: Product[]) =>
      arr.sort((a, b) => {
        const aHas = a.lastOrderDate ? 1 : 0;
        const bHas = b.lastOrderDate ? 1 : 0;
        if (bHas !== aHas) return bHas - aHas;
        return a.name.localeCompare(b.name, 'ko');
      });

    const tailMatches = sortByRecency(products.filter((p) => p.barcode.endsWith(q)));
    const used = new Set(tailMatches.map((p) => p.barcode));

    const barcodeMatches = sortByRecency(
      products.filter((p) => !used.has(p.barcode) && p.barcode.includes(q))
    );
    barcodeMatches.forEach((p) => used.add(p.barcode));

    const nameMatches = sortByRecency(
      products.filter((p) => {
        if (used.has(p.barcode)) return false;
        const searchable = `${cleanWorkerProductName(p.name)} ${p.name}`.toLowerCase();
        return tokens.every((tok) => searchable.includes(tok));
      })
    );

    return [...tailMatches, ...barcodeMatches, ...nameMatches].slice(0, maxResults);
  },

  // --- ?ш퀬 ?ㅼ궗 (Audits) ---
    archivePastAudits(pastItems: AuditItem[]): void {
    if (!pastItems || pastItems.length === 0) return;
    try {
      const raw = localStorage.getItem(KEYS.ARCHIVED_AUDITS);
      const archive: Record<string, AuditItem[]> = raw ? JSON.parse(raw) : {};

      for (const item of pastItems) {
        if (!item || !item.barcode) continue;
        let dateKey = '과거_실사_기록';
        const t = parseInt(item.id, 10);
        if (!isNaN(t) && t > 1000000000000) {
          const d = new Date(t);
          dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        } else if (item.updatedAt) {
          const match = item.updatedAt.match(/(\d{1,2})\.\s*(\d{1,2})\./);
          if (match) {
            dateKey = `2026-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`;
          } else {
            dateKey = item.updatedAt.split('오')[0].trim();
          }
        }

        if (!archive[dateKey]) {
          archive[dateKey] = [];
        }
        if (!archive[dateKey].some(a => a.barcode === item.barcode)) {
          archive[dateKey].push(item);
        }
      }

      localStorage.setItem(KEYS.ARCHIVED_AUDITS, JSON.stringify(archive));
    } catch (e) {
      console.error('Failed to archive past audits', e);
    }
  },

  getArchivedAuditsByDate(): Record<string, AuditItem[]> {
    try {
      const raw = localStorage.getItem(KEYS.ARCHIVED_AUDITS);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  },

  getAudits(): AuditItem[] {
    try {
      // 1. 아카이브에서 당일(오늘) 날짜의 실사가 잘못 격리되어 있다면 자동으로 즉시 복원
      const rawArchive = localStorage.getItem(KEYS.ARCHIVED_AUDITS);
      const archiveRestoredItems: AuditItem[] = [];
      if (rawArchive) {
        try {
          const archive: Record<string, AuditItem[]> = JSON.parse(rawArchive);
          let archiveModified = false;
          for (const [dateKey, items] of Object.entries(archive)) {
            if (Array.isArray(items)) {
              const rescued = items.filter(a => isTodayAudit(a));
              if (rescued.length > 0) {
                archiveRestoredItems.push(...rescued);
                archive[dateKey] = items.filter(a => !isTodayAudit(a));
                if (archive[dateKey].length === 0) {
                  delete archive[dateKey];
                }
                archiveModified = true;
              }
            }
          }
          if (archiveModified) {
            localStorage.setItem(KEYS.ARCHIVED_AUDITS, JSON.stringify(archive));
          }
        } catch (e) {}
      }

      const data = localStorage.getItem(KEYS.AUDITS);
      let parsed: AuditItem[] = [];
      if (data) {
        try {
          const arr = JSON.parse(data);
          if (Array.isArray(arr)) parsed = arr;
        } catch (e) {}
      }

      // 아카이브에서 구출된 오늘자 실사 항목 병합
      if (archiveRestoredItems.length > 0) {
        const pMap = new Map<string, AuditItem>();
        parsed.forEach(a => pMap.set(a.barcode, a));
        archiveRestoredItems.forEach(a => {
          if (!pMap.has(a.barcode)) {
            pMap.set(a.barcode, a);
          }
        });
        parsed = Array.from(pMap.values());
      }

      if (parsed.length > 0) {
        const todayAudits: AuditItem[] = [];
        const pastAudits: AuditItem[] = [];

        let lastClearedAt = 0;
        try { lastClearedAt = parseInt(localStorage.getItem('albagom_last_cleared_at') || '0', 10); } catch (e) {}
        for (const a of parsed) {
          if (!isTodayAudit(a)) {
            pastAudits.push(a);
          } else {
            const aTime = parseInt(a.id, 10) || 0;
            if (lastClearedAt > 0 && aTime > 0 && aTime < lastClearedAt) continue;
            todayAudits.push(a);
          }
        }

        // 과거 실사는 과거 날짜별 아카이브로 안전하게 분리 격리 보관
        if (pastAudits.length > 0) {
          this.archivePastAudits(pastAudits);
        }

        localStorage.setItem(KEYS.AUDITS, JSON.stringify(todayAudits));
        return todayAudits;
      }

      // 로컬 스토리지 키가 비어있는 경우 근무자 세이프티 백업에서 복원
      const backupData = !localStorage.getItem('albagom_last_cleared_at') ? localStorage.getItem(KEYS.WORKER_SAFETY_BACKUP) : null;
      if (backupData) {
        const backupParsed = JSON.parse(backupData);
        if (Array.isArray(backupParsed) && backupParsed.length > 0) {
          const todayValid: AuditItem[] = [];
          const pastBackup: AuditItem[] = [];
          for (const a of backupParsed) {
            if (!isTodayAudit(a)) {
              pastBackup.push(a);
            } else {
              todayValid.push(a);
            }
          }
          if (pastBackup.length > 0) {
            this.archivePastAudits(pastBackup);
          }
          if (todayValid.length > 0) {
            localStorage.setItem(KEYS.AUDITS, JSON.stringify(todayValid));
            return todayValid;
          }
        }
      }
      return [];
    } catch {
      return [];
    }
  },

  getDeletedTombstones(): Record<string, number> {
    try {
      const data = localStorage.getItem(KEYS.DELETED_TOMBSTONES);
      return data ? JSON.parse(data) : {};
    } catch {
      return {};
    }
  },

  recordDeletedTombstone(barcode: string, timestamp = Date.now()): void {
    try {
      const tombstones = this.getDeletedTombstones();
      tombstones[barcode] = timestamp;
      localStorage.setItem(KEYS.DELETED_TOMBSTONES, JSON.stringify(tombstones));
    } catch (e) {
      console.error('Failed to record deleted tombstone', e);
    }
  },

  removeDeletedTombstone(barcode: string): void {
    try {
      const tombstones = this.getDeletedTombstones();
      if (tombstones[barcode]) {
        delete tombstones[barcode];
        localStorage.setItem(KEYS.DELETED_TOMBSTONES, JSON.stringify(tombstones));
      }
    } catch (e) {}
  },

  clearDeletedTombstones(): void {
    localStorage.removeItem(KEYS.DELETED_TOMBSTONES);
  },

  mergeDeletedTombstones(remoteTombstones?: Record<string, number>): Record<string, number> {
    const local = this.getDeletedTombstones();
    const cutoff = Date.now() - 48 * 60 * 60 * 1000; // 48시간 이내 삭제 기록 유지
    const merged: Record<string, number> = {};
    for (const [bc, ts] of Object.entries(local)) {
      if (typeof ts === 'number' && ts >= cutoff) merged[bc] = ts;
    }
    if (remoteTombstones && typeof remoteTombstones === 'object') {
      for (const [bc, ts] of Object.entries(remoteTombstones)) {
        if (typeof ts === 'number' && ts >= cutoff) {
          merged[bc] = Math.max(merged[bc] || 0, ts);
        }
      }
    }
    try {
      localStorage.setItem(KEYS.DELETED_TOMBSTONES, JSON.stringify(merged));
    } catch (e) {}
    return merged;
  },

  getLastClearedAt(): number {
    try {
      return parseInt(localStorage.getItem('albagom_last_cleared_at') || '0', 10) || 0;
    } catch {
      return 0;
    }
  },

  mergeLastClearedAt(remoteClearedAt?: number): number {
    const local = this.getLastClearedAt();
    const effective = Math.max(local, typeof remoteClearedAt === 'number' ? remoteClearedAt : 0);
    if (effective > local) {
      try {
        localStorage.setItem('albagom_last_cleared_at', String(effective));
      } catch (e) {}
    }
    return effective;
  },

  // 결정론적 + 근무자폰 최우선 병합:
  // 1) 명시적 삭제(tombstones)·전체 비우기(clearedAt)는 양쪽 기기에 동일 반영
  // 2) 그 외 충돌(기기 간 시계 오차 포함)에서는 항상 근무자폰(WORKER)의 실사 리스트를 최우선 보존
  mergeAudits(
    incoming: AuditItem[],
    isWorkerDevice = false,
    isIncomingFromWorker = false,
    remoteTombstones?: Record<string, number>,
    remoteClearedAt?: number
  ): AuditItem[] {
    const local = this.getAudits(); // 이미 오늘 실사만 반환됨
    const tombstones = this.mergeDeletedTombstones(remoteTombstones);
    const lastClearedAt = this.mergeLastClearedAt(remoteClearedAt);

    const map = new Map<string, AuditItem>();

    // 1. 로컬 실사 반영 (오늘 실사만, 삭제/비우기 이후 항목만)
    for (const item of local) {
      if (!item || !item.barcode) continue;
      if (!isTodayAudit(item)) continue;
      const itemTime = parseInt(item.id, 10) || 0;
      if (lastClearedAt > 0 && itemTime > 0 && itemTime <= lastClearedAt) continue;
      const deletedAt = tombstones[item.barcode] || 0;
      if (deletedAt > 0 && itemTime <= deletedAt) continue;
      map.set(item.barcode, item);
    }

    // 2. 원격 수신 실사 병합 (근무자폰 최우선 보존)
    const pastIncoming: AuditItem[] = [];
    for (const inc of incoming) {
      if (!inc || !inc.barcode) continue;
      if (!isTodayAudit(inc)) {
        pastIncoming.push(inc);
        continue;
      }
      const incTime = parseInt(inc.id, 10) || 0;
      if (lastClearedAt > 0 && incTime > 0 && incTime <= lastClearedAt) continue;
      const deletedAt = tombstones[inc.barcode] || 0;
      if (deletedAt > 0 && incTime <= deletedAt) continue;

      const existing = map.get(inc.barcode);
      if (!existing) {
        map.set(inc.barcode, inc);
      } else if (isWorkerDevice && !isIncomingFromWorker) {
        // 근무자폰이 관리자 메시지를 받을 때: 근무자폰 로컬 항목을 항상 우선 보존
        continue;
      } else if (!isWorkerDevice && isIncomingFromWorker) {
        // 관리자 PC가 근무자폰 메시지를 받을 때: 근무자폰 항목으로 항상 우선 반영
        map.set(inc.barcode, { ...existing, ...inc });
      } else {
        const existingTime = parseInt(existing.id, 10) || 0;
        if (incTime >= existingTime) {
          map.set(inc.barcode, { ...existing, ...inc });
        }
      }
    }

    if (pastIncoming.length > 0) {
      this.archivePastAudits(pastIncoming);
    }

    const merged = Array.from(map.values());
    merged.sort((a, b) => (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0));
    this.saveAudits(merged);
    return merged;
  },

  saveAudits(audits: AuditItem[], syncToServer = true): void {
    localStorage.setItem(KEYS.AUDITS, JSON.stringify(audits));
    if (!syncToServer) return;
    try {
      fetch('http://localhost:3001/api/audits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audits }),
      }).catch(() => {});
    } catch {}
  },

  saveAudit(item: Omit<AuditItem, 'id' | 'updatedAt'>): AuditItem {
    this.removeDeletedTombstone(item.barcode);
    const audits = this.getAudits();
    // 媛숈? 諛붿퐫?쒖쓽 ?ㅼ궗媛 ?대? ?덉쑝硫?理쒖떊 ?섎웾?쇰줈 ?낅뜲?댄듃
    const existingIndex = audits.findIndex(a => a.barcode === item.barcode);
    const updatedItem: AuditItem = {
      ...item,
      id: Date.now().toString(),
      updatedAt: new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    };

    if (existingIndex >= 0) {
      audits.splice(existingIndex, 1);
    }
    audits.unshift(updatedItem);
    localStorage.setItem(KEYS.AUDITS, JSON.stringify(audits));
    return updatedItem;
  },

  // ?ъ옣???붿껌: 諛붿퐫??踰덊샇???곹뭹紐낆쓣 ?ъ옣?섏씠 吏곸젒 ?낅젰/?깅줉?섏뿬 留덉뒪??諛?諛쒖＜?湲곗뿉 ?곴뎄 諛섏쁺
  registerProductName(barcode: string, newName: string): void {
    const trimmed = newName.trim();
    if (!trimmed) return;

    // 1. ?ㅼ궗 紐⑸줉(Audits)???곹뭹紐?媛깆떊 諛?isUnmapped ?댁젣
    const audits = this.getAudits().map(a => {
      if (a.barcode === barcode) {
        return {
          ...a,
          productName: trimmed,
          isUnmapped: false,
        };
      }
      return a;
    });
    localStorage.setItem(KEYS.AUDITS, JSON.stringify(audits));

    // 2. 마스터 상품(Products) 목록에 추가 또는 이름 수정 (영구 보관)
    const products = this.getProducts();
    const existingIdx = products.findIndex(p => p.barcode === barcode);
    const nowStr = new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    if (existingIdx >= 0) {
      products[existingIdx].name = trimmed;
      products[existingIdx].reviewStatus = 'MODIFIED';
      products[existingIdx].updatedAt = nowStr;
    } else {
      products.unshift({
        barcode,
        name: trimmed,
        category: '미등록신상품',
        price: 0,
        cost: 0,
        targetStock: 1,
        minOrderQty: 1,
        reviewStatus: 'MODIFIED',
        updatedAt: nowStr,
      });
    }
    this.recordCustomizedSetting(barcode, { name: trimmed, reviewStatus: 'MODIFIED', updatedAt: nowStr });
    this.saveProducts(products, true);
  },

  getLastClearedAudits(): { timestamp: number; dateStr: string; reason: string; audits: AuditItem[] } | null {
    try {
      const data = localStorage.getItem(KEYS.LAST_CLEARED_AUDITS);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  },

  saveLastClearedAudits(audits: AuditItem[], reason = '목록 비우기'): void {
    if (!audits || audits.length === 0) return;
    try {
      const backup = {
        timestamp: Date.now(),
        dateStr: new Date().toLocaleString('ko-KR', {
          month: 'numeric',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
        reason,
        audits,
      };
      localStorage.setItem(KEYS.LAST_CLEARED_AUDITS, JSON.stringify(backup));
    } catch (e) {
      console.error('Failed to save last cleared audits', e);
    }
  },

  getRecentlyDeletedAudits(): AuditItem[] {
    try {
      const data = localStorage.getItem(KEYS.RECENT_DELETED_AUDITS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  addRecentlyDeletedAudit(item: AuditItem): void {
    try {
      const list = this.getRecentlyDeletedAudits().filter(a => a.barcode !== item.barcode);
      list.unshift(item);
      localStorage.setItem(KEYS.RECENT_DELETED_AUDITS, JSON.stringify(list.slice(0, 50)));
    } catch (e) {
      console.error('Failed to save recently deleted audit', e);
    }
  },

  clearRecentlyDeletedAudits(): void {
    localStorage.removeItem(KEYS.RECENT_DELETED_AUDITS);
  },

  deleteAudit(identifier: string): void {
    const current = this.getAudits();
    const itemToDelete = current.find(a => a.id === identifier || a.barcode === identifier);
    if (itemToDelete) {
      this.addRecentlyDeletedAudit(itemToDelete);
      this.recordDeletedTombstone(itemToDelete.barcode);
    }
    const audits = current.filter(a => a.id !== identifier && a.barcode !== identifier);
    localStorage.setItem(KEYS.AUDITS, JSON.stringify(audits));
  },

  clearAudits(reason = '목록 비우기', clearSafetyBackup = false): void {
    const current = this.getAudits();
    if (current.length > 0) {
      this.saveLastClearedAudits(current, reason);
    }
    try {
      localStorage.setItem('albagom_last_cleared_at', Date.now().toString());
    } catch (e) {}
    localStorage.setItem(KEYS.AUDITS, JSON.stringify([]));
    if (clearSafetyBackup) {
      localStorage.removeItem(KEYS.WORKER_SAFETY_BACKUP);
    } else {
      localStorage.removeItem(KEYS.WORKER_SAFETY_BACKUP);
    }
    this.clearDeletedTombstones();
    try {
      fetch('http://localhost:3001/api/audits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audits: [], isClear: true }),
      }).catch(() => {});
    } catch {}
  },

  getLatestOrderForRecovery(): OrderHistoryEntry | null {
    const history = this.getOrderHistory();
    if (history && history.length > 0) {
      const latest = history[0];
      if (latest && latest.items && latest.items.length > 0) {
        return latest;
      }
    }
    return null;
  },

  restoreItemsToAudits(newAudits: AuditItem[]): { addedCount: number; totalCount: number } {
    if (!newAudits || newAudits.length === 0) return { addedCount: 0, totalCount: this.getAudits().length };
    try {
      localStorage.removeItem('albagom_last_cleared_at');
    } catch (e) {}

    const current = this.getAudits();
    const existingBarcodes = new Set(current.map(a => a.barcode));
    let addedCount = 0;
    const now = Date.now();

    newAudits.forEach((item, idx) => {
      this.removeDeletedTombstone(item.barcode);
      if (!existingBarcodes.has(item.barcode)) {
        current.push({
          ...item,
          id: (now + idx).toString(),
        });
        existingBarcodes.add(item.barcode);
        addedCount++;
      }
    });

    this.saveAudits(current);
    return { addedCount, totalCount: current.length };
  },

  // --- ?泥?諛붿퐫??留ㅽ븨 (Aliases: 援ы삎 諛붿퐫???∽툘 ?좉퇋 諛쒖＜??諛붿퐫?? ---
  getAliases(): BarcodeAlias[] {
    const defaultAliases: BarcodeAlias[] = [
      {
        id: 'default_8801105995428',
        oldBarcode: '8801105995428',
        newBarcode: '8801105914382',
        productName: '해태음료]영진구론산바몬드병150ml',
        note: '박스코드(10입)',
        updatedAt: '기본등록',
      },
      {
        id: 'default_8801105995763',
        oldBarcode: '8801105995763',
        newBarcode: '8801105914382',
        productName: '해태음료]영진구론산바몬드병150ml',
        note: '인박스코드(20입)',
        updatedAt: '기본등록',
      },
      {
        id: 'default_8888017220046',
        oldBarcode: '8888017220046',
        newBarcode: '8934822520137',
        productName: '신)타이거라들러레몬캔-500ml',
        note: '변경/구형 바코드 (생필체인 정식코드 자동연결)',
        updatedAt: '기본등록',
      },
      {
        id: 'default_4066600601920',
        oldBarcode: '4066600601920',
        newBarcode: '4066600292821',
        productName: '파울라너바이스캔-500ml',
        note: '변경/구형 바코드 (생필체인 정식코드 자동연결)',
        updatedAt: '기본등록',
      },
      {
        id: 'default_8808244201045',
        oldBarcode: '8808244201045',
        newBarcode: '8808244101093',
        productName: '광동]삼다수무라벨2L',
        note: '유라벨→무라벨 바코드 변경 자동연결',
        updatedAt: '기본등록',
      },
      {
        id: 'default_8808244201014',
        oldBarcode: '8808244201014',
        newBarcode: '8808244101109',
        productName: '광동]삼다수무라벨500ml',
        note: '유라벨→무라벨 바코드 변경 자동연결',
        updatedAt: '기본등록',
      },
    ];
    try {
      const data = localStorage.getItem(KEYS.ALIASES);
      const saved: BarcodeAlias[] = data ? JSON.parse(data) : [];
      const savedOldSet = new Set(saved.map(a => a.oldBarcode));
      const merged = [...saved];
      defaultAliases.forEach(def => {
        if (!savedOldSet.has(def.oldBarcode)) merged.push(def);
      });
      return merged;
    } catch {
      return defaultAliases;
    }
  },

  saveAliases(aliases: any): void { localStorage.setItem(KEYS.ALIASES, JSON.stringify(aliases)); }, saveAlias(alias: Omit<BarcodeAlias, 'id' | 'updatedAt'>): BarcodeAlias {
    const list = this.getAliases();
    const existingIndex = list.findIndex(a => a.oldBarcode === alias.oldBarcode);
    const item: BarcodeAlias = {
      ...alias,
      id: existingIndex >= 0 ? list[existingIndex].id : Date.now().toString(),
      updatedAt: new Date().toLocaleDateString('ko-KR'),
    };

    if (existingIndex >= 0) {
      list[existingIndex] = item;
    } else {
      list.unshift(item);
    }
    localStorage.setItem(KEYS.ALIASES, JSON.stringify(list));
    return item;
  },

  deleteAlias(id: string): void {
    const list = this.getAliases().filter(a => a.id !== id);
    localStorage.setItem(KEYS.ALIASES, JSON.stringify(list));
  },

  // --- 諛쒖＜ ?ㅽ뙣 愿由ы븿 (Failures: ????젣 諛??ъ떆??吏?? ---
  getOrderFailures(): OrderFailure[] {
    try {
      const data = localStorage.getItem(KEYS.FAILURES);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  addOrderFailures(failures: OrderFailure[]): void {
    const current = this.getOrderFailures();
    const merged = [...failures, ...current];
    localStorage.setItem(KEYS.FAILURES, JSON.stringify(merged));
  },

  deleteOrderFailure(id: string): void {
    const list = this.getOrderFailures().filter(f => f.id !== id);
    localStorage.setItem(KEYS.FAILURES, JSON.stringify(list));
  },

  clearOrderFailures(): void {
    localStorage.removeItem(KEYS.FAILURES);
  },

  // --- ?쒖뒪???ㅼ젙 (Settings: ?좎븻誘??꾩씠??鍮꾨쾲, 4?먮━ PIN - ?덉쟾???뷀샇????? ---
  getSettings(): AppSettings {
    try {
      const data = localStorage.getItem(KEYS.SETTINGS);
      if (!data) return DEFAULT_SETTINGS;
      const raw = JSON.parse(data);
      let needsSave = false;

      // 비밀번호 복호화(암호문 prefix 'enc:' 확인)
      if (raw.younmePw && raw.younmePw.startsWith('enc:')) {
        try {
          const decoded = atob(raw.younmePw.replace('enc:', ''));
          raw.younmePw = decodeURIComponent(escape(decoded));
        } catch {}
      }

      if (raw.spchainPw && raw.spchainPw.startsWith('enc:')) {
        try {
          const decoded = atob(raw.spchainPw.replace('enc:', ''));
          raw.spchainPw = decodeURIComponent(escape(decoded));
        } catch {}
      }

      // 이전 기본 PIN(1234)이거나 미설정 시 점장님 요청에 따라 1180으로 마이그레이션
      if (!raw.managerPin || raw.managerPin === '1234') {
        raw.managerPin = '1180';
        needsSave = true;
      }

      if (raw.workerName && (raw.workerName.includes('?') || raw.workerName.includes('켑') || raw.workerName.includes('뚮'))) {
        raw.workerName = '주간알바';
        needsSave = true;
      }

      if (!raw.workers || !Array.isArray(raw.workers) || raw.workers.length === 0) {
        raw.workers = DEFAULT_SETTINGS.workers;
        needsSave = true;
      }

      if (!raw.discordWebhookUrl) {
        raw.discordWebhookUrl = DEFAULT_SETTINGS.discordWebhookUrl;
      }

      if (needsSave) {
        const toStore = { ...DEFAULT_SETTINGS, ...raw };
        if (toStore.younmePw && !toStore.younmePw.startsWith('enc:')) {
          try {
            toStore.younmePw = `enc:${btoa(unescape(encodeURIComponent(toStore.younmePw)))}`;
          } catch {}
        }
        if (toStore.spchainPw && !toStore.spchainPw.startsWith('enc:')) {
          try {
            toStore.spchainPw = `enc:${btoa(unescape(encodeURIComponent(toStore.spchainPw)))}`;
          } catch {}
        }
        localStorage.setItem(KEYS.SETTINGS, JSON.stringify(toStore));
      }

      return { ...DEFAULT_SETTINGS, ...raw };
    } catch {
      return DEFAULT_SETTINGS;
    }
  },

  saveSettings(settings: Partial<AppSettings>): AppSettings {
    const current = this.getSettings();
    const updated = { ...current, ...settings };
    
    // 로컬스토리지에는 암호화된 상태로만 보관 (알바생 F12 개발자도구로 평문 노출 방지)
    const toStore = { ...updated };
    if (toStore.younmePw) {
      try {
        const encoded = btoa(unescape(encodeURIComponent(toStore.younmePw)));
        toStore.younmePw = `enc:${encoded}`;
      } catch {}
    }
    if (toStore.spchainPw) {
      try {
        const encoded = btoa(unescape(encodeURIComponent(toStore.spchainPw)));
        toStore.spchainPw = `enc:${encoded}`;
      } catch {}
    }

    localStorage.setItem(KEYS.SETTINGS, JSON.stringify(toStore));
    return updated;
  },

  // --- 怨쇨굅 諛쒖＜ ?묒? ?뚯떛 諛?留덉뒪??DB ?낅뜲?댄듃 ---
  async importExcelFile(file: File): Promise<{ count: number; duplicates: number }> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const text = e.target?.result as string;
          let parsedProducts: Product[] = [];

          // ?좎븻誘?4 HTML ?뺤떇 ?묒? ?뚯떛 (HTML Table)
          if (text.includes('<table') || text.includes('<TABLE')) {
            const parser = new DOMParser();
            const doc = parser.parseFromString(text, 'text/html');
            const rows = doc.querySelectorAll('tr');
            
            rows.forEach((row, idx) => {
              if (idx < 2) return; // ?쒕ぉ 諛??ㅻ뜑 ???ㅽ궢
              const cells = row.querySelectorAll('td');
              if (cells.length >= 6) {
                const barcode = cells[2]?.textContent?.trim() || '';
                const name = cells[3]?.textContent?.trim() || '';
                const price = parseInt(cells[4]?.textContent?.replace(/[^0-9]/g, '') || '0', 10);
                const cost = parseInt(cells[5]?.textContent?.replace(/[^0-9]/g, '') || '0', 10);
                
                if (barcode && barcode.length >= 7 && name) {
                  parsedProducts.push({
                    barcode,
                    name,
                    price,
                    cost,
                    category: '湲고?',
                    targetStock: 10,
                    minOrderQty: 10,
                  });
                }
              }
            });
          } else {
            // ?쇰컲 諛붿씠?덈━ XLSX / XLS ?뚯떛 (동적 임포트로 모바일 초기 번들 경량화)
            const XLSX = await import('xlsx');
            const workbook = XLSX.read(text, { type: 'binary' });
            const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
            const jsonData = XLSX.utils.sheet_to_json(firstSheet, { header: 1 }) as string[][];

            for (let i = 1; i < jsonData.length; i++) {
              const row = jsonData[i];
              if (row && row.length >= 2) {
                const barcode = String(row[0] || '').trim();
                const name = String(row[1] || '').trim();
                if (barcode.length >= 7) {
                  parsedProducts.push({
                    barcode,
                    name,
                    price: Number(row[2]) || 0,
                    cost: Number(row[3]) || 0,
                    category: '湲고?',
                    targetStock: 10,
                    minOrderQty: 10,
                  });
                }
              }
            }
          }

          // 湲곗〈 留덉뒪??DB? 蹂묓빀
          const current = this.getProducts();
          const map = new Map<string, Product>();
          current.forEach(p => map.set(p.barcode, p));
          
          let addedCount = 0;
          parsedProducts.forEach(p => {
            const existing = map.get(p.barcode);
            if (!existing) {
              addedCount++;
              // 신상품: 점장님이 리스트 상단에서 확인할 수 있도록 updatedAt 없이 등록
              map.set(p.barcode, { ...p });
            } else {
              // 기존 상품: 점장님이 설정한 목표재고, 발주단위, 검수기록(updatedAt)은 영구 보존!
              const keepCustomName = (existing.name && (existing.name.startsWith('CP]') || existing.name.includes('쿠팡]'))) || Boolean(this.getCustomizedSettings()[p.barcode]?.name);
              map.set(p.barcode, {
                ...existing,
                name: keepCustomName ? existing.name : p.name,
                price: p.price || existing.price,
                cost: p.cost || existing.cost
              });
            }
          });

          const merged = Array.from(map.values());
          this.saveProducts(merged);
          resolve({ count: parsedProducts.length, duplicates: parsedProducts.length - addedCount });
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = reject;
      // HTML ?묒???寃쎌슦 ?띿뒪?몃줈, ?꾨땶 寃쎌슦 諛붿씠?덈━濡??쎄린
      reader.readAsText(file, 'euc-kr');
    });
  },
};



