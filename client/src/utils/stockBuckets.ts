import { MON_THU_CHECK_ITEMS } from '../data/monThuCheckConfig';

// 월·목체크 번들 전용 생수 바코드 (스캔·사진검색에서 낱개 입력 차단 및 월·목체크 탭 이동)
export const BUNDLE_WATER_BARCODES = new Set<string>([
  ...MON_THU_CHECK_ITEMS.filter((it) => it.section === 'WATER').map((it) => it.barcode),
  '8808244201045', // 구)광동]삼다수2L (무라벨 변경 전 구형 바코드)
  '8808244201014', // 구)광동]삼다수500ml (무라벨 변경 전 구형 바코드)
]);

export function isBundleWaterBarcode(barcode: string): boolean {
  return BUNDLE_WATER_BARCODES.has(barcode);
}

export interface StockButtonBucket {
  label: string;
  minStock: number;
  maxStock: number | null; // null이면 무한대 (목표+1 이상)
  value: number;           // 클릭 시 저장할 대표 재고 수량
  orderQty: number;        // 관리자 발주 공식 기준 실제 발주 수량
  isSufficient: boolean;
  isSoldOut: boolean;
}

/**
 * 관리자 발주표·자동 발주 봇과 동일한 단일 발주 수량 계산 공식
 */
export function calculateOrderQty(
  stockCount: number,
  targetStock: number,
  minOrderQty: number
): number {
  const safeTarget = Math.max(1, Math.round(targetStock || 1));
  const safeMin = Math.max(1, Math.round(minOrderQty || 1));
  const shortage = Math.max(0, safeTarget - Math.max(0, stockCount));
  return shortage > 0 ? Math.ceil(shortage / safeMin) * safeMin : 0;
}

/**
 * 목표 재고(T)와 최소 발주 수량(M) 기반 초미니멀 동적 수량 버튼 생성 (방식 B + 목표+1 여유 재고 포함)
 * - 목표 4개 이하: 낱개 실 재고 정확 관리 -> 0, 1, ..., 목표, (목표+1)+ (3~6버튼)
 * - 목표 5개 이상: 발주 결과가 같은 구간끼리 자동 묶기 + [목표] + [(목표+1)+]
 */
export function buildStockButtons(
  targetStock: number,
  minOrderQty: number
): StockButtonBucket[] {
  const T = Math.max(1, Math.round(targetStock || 1));
  const M = Math.max(1, Math.round(minOrderQty || 1));
  const buckets: StockButtonBucket[] = [];

  if (T <= 4) {
    for (let i = 0; i <= T; i++) {
      buckets.push({
        label: String(i),
        minStock: i,
        maxStock: i,
        value: i,
        orderQty: calculateOrderQty(i, T, M),
        isSufficient: i >= T,
        isSoldOut: i === 0,
      });
    }
    buckets.push({
      label: `${T + 1}+`,
      minStock: T + 1,
      maxStock: null,
      value: T + 1,
      orderQty: 0,
      isSufficient: true,
      isSoldOut: false,
    });
    return buckets;
  }

  // 목표 5개 이상: 발주 단위 수 K = ceil(T / M) 기준 동치 구간 분할
  const K = Math.ceil(T / M);
  if (K === 1) {
    // T <= M (예: 목표 5·최소 6 -> 0 / 1~4 / 5 / 6+)
    buckets.push({
      label: '0',
      minStock: 0,
      maxStock: 0,
      value: 0,
      orderQty: M,
      isSufficient: false,
      isSoldOut: true,
    });
    buckets.push({
      label: T - 1 === 1 ? '1' : `1~${T - 1}`,
      minStock: 1,
      maxStock: T - 1,
      value: 1,
      orderQty: M,
      isSufficient: false,
      isSoldOut: false,
    });
  } else {
    // T > M (예: 목표 6·최소 2 -> 0~1 / 2~3 / 4~5 / 6 / 7+)
    for (let k = K; k >= 1; k--) {
      const low = Math.max(0, T - k * M);
      const high = T - (k - 1) * M - 1;
      if (low > high) continue;
      buckets.push({
        label: low === high ? String(low) : `${low}~${high}`,
        minStock: low,
        maxStock: high,
        value: low,
        orderQty: k * M,
        isSufficient: false,
        isSoldOut: low === 0 && high === 0,
      });
    }
  }

  // 목표 딱 맞음 + 목표+1 여유 재고
  buckets.push({
    label: String(T),
    minStock: T,
    maxStock: T,
    value: T,
    orderQty: 0,
    isSufficient: true,
    isSoldOut: false,
  });
  buckets.push({
    label: `${T + 1}+`,
    minStock: T + 1,
    maxStock: null,
    value: T + 1,
    orderQty: 0,
    isSufficient: true,
    isSoldOut: false,
  });

  return buckets;
}

export function isStockInBucket(stock: number, bucket: StockButtonBucket): boolean {
  if (stock < bucket.minStock) return false;
  if (bucket.maxStock === null) return true;
  return stock <= bucket.maxStock;
}

export function getStockButtonGridClass(count: number): string {
  if (count <= 3) return 'grid-cols-3';
  if (count === 4) return 'grid-cols-4';
  if (count === 5) return 'grid-cols-5';
  if (count === 6) return 'grid-cols-6';
  return 'grid-cols-4';
}
