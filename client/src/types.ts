export interface WorkerAuth {
  id: string;
  name: string;
}

export interface CostHistoryEntry {
  prevCost: number;
  newCost: number;
  changedAt: string;
  source: 'COUPANG_APPROVAL' | 'MANUAL';
  productUrl?: string;
  note?: string;
}

export interface CoupangCandidate {
  title: string;
  url: string;
  imageUrl?: string;
  isRocket: boolean;
  packPrice: number;
  shippingFee: number;
  packSize: number;
  packQty: number;
  totalUnits: number;
  productSubtotal: number;
  totalOrderCost: number;
  productUnitPrice: number;
  shippingPerUnit: number;
  effectiveUnitCost: number;
  targetCost: number;
  maxAllowedCost: number;
  diffAmount: number;
  diffPct: number | null;
  withinBudget: boolean;
}

export interface CoupangCheckResponse {
  ok: boolean;
  status:
    | 'AUTO_ADDED'
    | 'APPROVAL_REQUIRED'
    | 'LOGIN_REQUIRED'
    | 'BLOCKED'
    | 'NOT_FOUND'
    | 'BOT_OFFLINE'
    | 'ERROR'
    | 'CART_BUTTON_NOT_FOUND';
  reason?: string;
  message: string;
  searchUrl?: string;
  cartUrl?: string;
  barcode?: string;
  productName?: string;
  targetCost?: number;
  tolerancePct?: number;
  maxAllowedCost?: number;
  best?: CoupangCandidate | null;
  candidates?: CoupangCandidate[];
}

export interface Product {
  barcode: string;
  name: string;
  price: number;
  cost: number;
  category: string;
  vendor?: 'younme' | 'chilled' | 'spchain';
  targetStock: number;
  minOrderQty: number;
  photoUrl?: string;
  photoUrls?: string[];
  isNewProduct?: boolean;
  updatedAt?: string;
  reviewedAt?: string;
  reviewStatus?: 'APPROPRIATE' | 'MODIFIED';
  lastOrderDate?: string;
  isChilledChecklist?: boolean;
  isDPlus1?: boolean;
  autoOrderDays?: number[];
  autoOrderQty?: number;
  coupangUrl?: string;
  coupangPackSize?: number;
  costHistory?: CostHistoryEntry[];
}

export interface AuditItem {
  id: string;
  barcode: string;
  productName: string;
  vendor?: 'younme' | 'chilled' | 'spchain';
  category?: string;
  stockCount: number;
  targetStock: number;
  minOrderQty: number;
  photoUrl?: string;
  photoUrls?: string[];
  isUnmapped?: boolean;
  workerName: string;
  updatedAt: string;
}

export interface BarcodeAlias {
  id: string;
  oldBarcode: string;
  newBarcode: string;
  productName: string;
  note?: string;
  updatedAt: string;
}

export interface OrderItem {
  barcode: string;
  productName: string;
  currentStock: number;
  targetStock: number;
  recommendedQty: number;
  finalOrderQty: number;
  minOrderQty: number;
  isBelowMinQty: boolean;
  usingAliasBarcode?: string;
  category?: string;
  vendor?: "younme" | "chilled" | "spchain";
  cost?: number;
  price?: number;
  status: 'PENDING' | 'ORDERED' | 'FAILED';
  failReason?: string;
  workerName?: string;
  updatedAt?: string;
  isDPlus1?: boolean;
  isDPlus1OrderedYesterday?: boolean;
}

export interface OrderFailure {
  id: string;
  barcode: string;
  productName: string;
  failReason: 'OUT_OF_STOCK' | 'BELOW_MIN_QTY' | 'DISCONTINUED' | 'NOT_FOUND' | 'D_PLUS_1_PENDING' | 'OTHER';
  failDetail: string;
  attemptedQty: number;
  minOrderQty: number;
  failedAt: string;
}

export interface AppSettings {
  managerPin: string;
  younmeId: string;
  younmePw: string;
  spchainId?: string;
  spchainPw?: string;
  workerName: string;
  workers?: WorkerAuth[];
  autoOrderEnabled: boolean;
  discordWebhookUrl?: string;
  warehouseDiscordWebhookUrl?: string;
  tempDiscordWebhookUrl?: string;
}


export interface OrderHistoryEntry {
  id: string;
  orderDate: string;
  vendor: 'YOUNME' | 'SPCHAIN';
  items: OrderItem[];
  totalAmount?: number;
}
