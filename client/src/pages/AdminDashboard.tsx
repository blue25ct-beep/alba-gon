import React, { useState, useEffect } from 'react';
import {
  Package,
  FileSpreadsheet,
  ArrowRightLeft,
  Image as ImageIcon,
  RefreshCw,
  Trash2,
  Search,
  Edit3,
  X,
  AlertTriangle,
  Users,
  Share2,
  RotateCcw,
  MessageSquare,
  ShoppingCart,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import { AuditItem, Product, OrderItem, OrderFailure, BarcodeAlias, WorkerAuth, OrderHistoryEntry, CoupangCandidate, CoupangCheckResponse } from '../types';
import { storageService, ORDER_SUBSTITUTE_RULES } from '../services/storage';
import { unifiedOrderService, OrderProgressEvent } from '../services/unifiedOrderService';
import { coupangOrderService } from '../services/coupangOrderService';
import { cloudSyncService, SyncStatus } from '../services/cloudSyncService';
import { formatSearchableProductName, sendDiscordChunked } from '../utils/discordFormat';
import { UnmappedGallery } from '../components/UnmappedGallery';
import { BarcodeAliasModal } from '../components/BarcodeAliasModal';
import { OrderFailureModal } from '../components/OrderFailureModal';
import { ProductStockSetupModal } from '../components/ProductStockSetupModal';
import { RestoreAuditModal } from '../components/RestoreAuditModal';
import { CoupangApprovalModal } from '../components/CoupangApprovalModal';
import { AdminStoreOpsPanel } from '../components/AdminStoreOpsPanel';
import { StoreOpsState, mergeStoreOpsStates, readStoreOpsState, writeStoreOpsState } from '../services/storeOpsStorage';
import {
  TRIANGLE_KIMBAP_BASIC,
  TRIANGLE_KIMBAP_THU_EXTRA,
  DEFAULT_CHILLED_CHECKLIST_BARCODES,
  getAutoTriangleKimbapPlan,
} from '../components/ChilledChecklistPanel';
import { resolveUnifiedChilledTargetStock } from '../data/targetStockMaster';
import { DEFAULT_LIQUOR_CHECKLIST_BARCODES } from '../components/LiquorChecklistPanel';
import { getSeasonOrderContext } from '../utils/seasonCalendar';
import { checkAndNotifySeasonAlerts } from '../services/seasonAlertService';
import { getBusinessDateKey, getBusinessDateParts } from '../utils/businessDay';
import {
  MON_THU_CHECK_ITEMS,
  MON_THU_CHECK_MAP,
  MON_THU_GROUPS,
  MonThuCheckState,
  MonThuCrossCheckRow,
  evaluateMonThuCrossCheck,
  getWeekMondayKey,
  readLocalMonThuState,
  writeLocalMonThuState,
} from '../data/monThuCheckConfig';

const EXPECTED_BOT_VERSION = '2026-12-09.3';


export const AdminDashboard: React.FC<{ initialCategory?: 'YOUNME' | 'CHILLED' | 'SPCHAIN' | null; onThemeChange?: (theme: 'sage' | 'blue' | 'neutral') => void; onTitleChange?: (title: string) => void }> = ({ initialCategory, onThemeChange, onTitleChange }) => {
  const [audits, setAudits] = useState<AuditItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [aliases, setAliases] = useState<BarcodeAlias[]>([]);
  const [failures, setFailures] = useState<OrderFailure[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'ORDER' | 'HISTORY' | 'STORE_OPS'>('ORDER');
  const [storeOps, setStoreOps] = useState<StoreOpsState>(() => readStoreOpsState());
  const handleUpdateStoreOps = (next: StoreOpsState) => {
    setStoreOps(next);
    cloudSyncService.broadcastStoreOps(next);
  };
  const [sortUnmodifiedFirst, setSortUnmodifiedFirst] = useState(false);
  const [sessionEdited, setSessionEdited] = useState<Set<string>>(new Set());
  type SortColumn = 'none' | 'targetStock' | 'minOrderQty' | 'recommendedQty' | 'finalOrderQty' | 'currentStock';
  type SortOrder = 'asc' | 'desc';
  const [sortColumn, setSortColumn] = useState<SortColumn>('none');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  const handleToggleSort = (column: SortColumn) => {
    if (sortColumn === column) {
      if (sortOrder === 'desc') {
        setSortOrder('asc');
      } else {
        setSortColumn('none');
        setSortOrder('desc');
      }
    } else {
      setSortColumn(column);
      setSortOrder('desc');
    }
  };

  // 발주 수량 임시 조정 (barcode -> finalQty)
  const [customQuantities, setCustomQuantities] = useState<Record<string, number>>({});

  const [syncStatus, setSyncStatus] = useState<SyncStatus>('DISCONNECTED');
  const [orderHistory, setOrderHistory] = useState<OrderHistoryEntry[]>(() => storageService.getOrderHistory());
  const [archivedAudits, setArchivedAudits] = useState<Record<string, AuditItem[]>>({});
  const [expandedArchiveDate, setExpandedArchiveDate] = useState<string | null>(null);
  const [pendingDPlus1Barcodes, setPendingDPlus1Barcodes] = useState<string[]>([]);
  const [botVersionInfo, setBotVersionInfo] = useState<{ connected: boolean; version?: string }>({ connected: false });
  const [monThuState, setMonThuState] = useState<MonThuCheckState | null>(() => readLocalMonThuState());
  const [showMonThuDetail, setShowMonThuDetail] = useState(false);

  // 쿠팡 입고가 기준 자동 담기 & 사장님 결재 모달 상태
  const [coupangCheckingBarcode, setCoupangCheckingBarcode] = useState<string | null>(null);
  const [coupangCartDone, setCoupangCartDone] = useState<
    Record<string, { unitCost: number; packQty: number; cartUrl?: string }>
  >({});
  const [coupangApprovalState, setCoupangApprovalState] = useState<{
    data: CoupangCheckResponse;
    item: OrderItem;
  } | null>(null);
  const [coupangApprovalSubmitting, setCoupangApprovalSubmitting] = useState(false);

  const openDirectCoupangSearch = (urlOrName: string) => {
    const url = urlOrName.startsWith('http')
      ? urlOrName
      : coupangOrderService.buildSearchUrl(urlOrName);
    const w = window.open('', '_blank');
    if (w) w.location.href = url;
  };

  const handleCoupangSmartLink = async (item: OrderItem) => {
    if (coupangCheckingBarcode) return;
    setCoupangCheckingBarcode(item.barcode);
    try {
      const master = products.find((p) => p.barcode === item.barcode);
      const targetCost =
        item.cost !== undefined && item.cost !== null ? item.cost : master?.cost || 0;
      const orderQty = item.finalOrderQty || item.minOrderQty || 1;

      const res = await coupangOrderService.checkAndCart({
        barcode: item.barcode,
        productName: item.productName,
        targetCost,
        orderQty,
        minOrderQty: item.minOrderQty || 1,
        savedCoupangUrl: master?.coupangUrl,
        tolerancePct: 0.03,
      });

      if (res.status === 'AUTO_ADDED' && res.best) {
        setCoupangCartDone((prev) => ({
          ...prev,
          [item.barcode]: {
            unitCost: res.best!.effectiveUnitCost,
            packQty: res.best!.packQty,
            cartUrl: res.cartUrl,
          },
        }));
        alert(`🛒 ${res.message}`);
        return;
      }

      if (res.status === 'APPROVAL_REQUIRED') {
        setCoupangApprovalState({ data: res, item });
        return;
      }

      if (res.status === 'BOT_OFFLINE' || res.status === 'NOT_FOUND') {
        const shouldOpen = window.confirm(
          `${res.message}\n\n쿠팡 검색 페이지를 새 탭으로 직접 여시겠습니까?`
        );
        if (shouldOpen) {
          openDirectCoupangSearch(res.searchUrl || item.productName);
        }
        return;
      }

      alert(`⚠️ ${res.message}`);
    } catch (err: any) {
      const shouldOpen = window.confirm(
        `쿠팡 자동 조회 중 오류가 발생했습니다: ${err?.message || err}\n\n쿠팡 검색 페이지를 직접 여시겠습니까?`
      );
      if (shouldOpen) {
        openDirectCoupangSearch(item.productName);
      }
    } finally {
      setCoupangCheckingBarcode(null);
    }
  };

  const handleCoupangApprovalConfirm = async ({
    candidate,
    newCost,
    updateCost,
    packQty,
  }: {
    candidate: CoupangCandidate;
    newCost: number;
    updateCost: boolean;
    packQty: number;
  }) => {
    if (!coupangApprovalState) return;
    const { item, data } = coupangApprovalState;
    setCoupangApprovalSubmitting(true);
    try {
      const prevCost = data.targetCost || 0;
      const res = await coupangOrderService.approveAndCart({
        barcode: item.barcode,
        productName: item.productName,
        prevCost,
        newCost,
        updateCost,
        candidate,
        packQty,
      });

      if (!res.ok) {
        alert(`⚠️ ${res.message}`);
        return;
      }

      if (updateCost && newCost > 0) {
        storageService.updateProductCost(item.barcode, newCost, {
          coupangUrl: candidate.url,
          packSize: candidate.packSize,
          note:
            candidate.shippingFee > 0
              ? `쿠팡 결재 승인 (배송비 ${candidate.shippingFee.toLocaleString()}원 포함 실입고가)`
              : '쿠팡 결재 승인 (무료배송)',
        });
        cloudSyncService.broadcastProductsUpdate('ADMIN');
        loadData();
      }

      setCoupangCartDone((prev) => ({
        ...prev,
        [item.barcode]: {
          unitCost: candidate.effectiveUnitCost,
          packQty,
          cartUrl: res.cartUrl,
        },
      }));
      setCoupangApprovalState(null);
      alert(
        updateCost
          ? `✅ 결재 승인 완료!\n입고가 ${prevCost.toLocaleString()}원 → ${newCost.toLocaleString()}원/개로 수정하고 쿠팡 장바구니에 ${packQty}세트 담았습니다.`
          : `🛒 입고가는 유지한 채 쿠팡 장바구니에 ${packQty}세트 담았습니다.`
      );
    } catch (err: any) {
      alert(`❌ 승인 처리 중 오류: ${err?.message || err}`);
    } finally {
      setCoupangApprovalSubmitting(false);
    }
  };

  // 관리자 화면에서 개별 삭제 / 목록 비우기 / 발주 완료한 자동 삼각김밥 추적 (오전 9시 KST 영업일 기준 영구 저장 → 새로고침 후 부활 방지)
  const [dismissedAutoKimbaps, setDismissedAutoKimbaps] = useState<Set<string>>(() => {
    try {
      const todayKey = getBusinessDateKey();
      const raw = localStorage.getItem('albagom_dismissed_kimbaps_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.date === todayKey && Array.isArray(parsed.barcodes)) {
          return new Set<string>(parsed.barcodes);
        }
      }
    } catch {}
    return new Set();
  });

  useEffect(() => {
    try {
      const todayKey = getBusinessDateKey();
      localStorage.setItem(
        'albagom_dismissed_kimbaps_v1',
        JSON.stringify({ date: todayKey, barcodes: Array.from(dismissedAutoKimbaps) })
      );
    } catch {}
  }, [dismissedAutoKimbaps]);

  const historyStats = React.useMemo(() => {
    const history = orderHistory;
    const productStats = new Map<string, { barcode: string; name: string; qty: number; cost: number; sales: number; profit: number; count: number }>();
    
    let totalCost = 0;
    let totalSales = 0;
    
    history.forEach(h => {
      let orderCost = 0;
      let orderSales = 0;
      h.items.forEach((item: any) => {
        const master = products.find(p => p.barcode === item.barcode);
        const qty = item.finalOrderQty || 0;
        const cost = (item.cost !== undefined && item.cost !== null && item.cost > 0) ? item.cost : (master?.cost || 0);
        const price = (item.price !== undefined && item.price !== null && item.price > 0) ? item.price : (master?.price || 0);
        
        const lineCost = cost * qty;
        const lineSales = price * qty;
        
        orderCost += lineCost;
        orderSales += lineSales;

        const current = productStats.get(item.barcode) || { 
          barcode: item.barcode, 
          name: item.productName || master?.name || '알 수 없음', 
          qty: 0, 
          cost: 0, 
          sales: 0, 
          profit: 0, 
          count: 0 
        };
        current.qty += qty;
        current.cost += lineCost;
        current.sales += lineSales;
        current.profit += (lineSales - lineCost);
        current.count += 1;
        productStats.set(item.barcode, current);
      });

      if (orderCost === 0 && h.totalAmount) {
        orderCost = h.totalAmount;
      }
      totalCost += orderCost;
      totalSales += orderSales;
    });

    const totalProfit = Math.max(0, totalSales - totalCost);
    const profitMargin = totalSales > 0 ? Math.round((totalProfit / totalSales) * 1000) / 10 : 0;

    const allStats = Array.from(productStats.values());
    const topBySales = [...allStats].sort((a,b) => b.sales - a.sales).slice(0, 5);
    const topByCost = [...allStats].sort((a,b) => b.cost - a.cost).slice(0, 5);
    
    return { history, totalCost, totalSales, totalProfit, profitMargin, topBySales, topByCost };
  }, [orderHistory, products, activeTab]);

  const handleDeleteHistory = (id: string) => {
    if (!confirm('이 발주 내역을 삭제하시겠습니까? (테스트 기록 삭제 및 통계에서 제외)')) return;
    storageService.deleteOrderHistory(id);
    const updated = storageService.getOrderHistory();
    setOrderHistory(updated);
    cloudSyncService.broadcastOrderHistory(updated);
    cloudSyncService.broadcastBackup();
  };

  const handleClearAllHistory = () => {
    if (!confirm('모든 과거 발주 내역을 삭제하시겠습니까? 통계 데이터가 초기화됩니다.')) return;
    storageService.clearOrderHistory();
    setOrderHistory([]);
    cloudSyncService.broadcastOrderHistory([]);
    cloudSyncService.broadcastBackup();
  };

  const [showWorkerModal, setShowWorkerModal] = useState(false);
  const [workers, setWorkers] = useState<WorkerAuth[]>(storageService.getSettings().workers || []);
  const [newWorkerName, setNewWorkerName] = useState('');
  const [newWorkerId, setNewWorkerId] = useState('');



  const addWorker = () => {
    if (!newWorkerName || !newWorkerId) return;
    const newList = [...workers, { id: newWorkerId, name: newWorkerName }];
    setWorkers(newList);
    storageService.saveSettings({ ...storageService.getSettings(), workers: newList });
    cloudSyncService.publishAuthList(newList);
    setNewWorkerName('');
    setNewWorkerId('');
  };

  const removeWorker = (id: string) => {
    const newList = workers.filter(w => w.id !== id);
    setWorkers(newList);
    storageService.saveSettings({ ...storageService.getSettings(), workers: newList });
    cloudSyncService.publishAuthList(newList);
  };
  const [lastSyncTime, setLastSyncTime] = useState<string>('');
  const [isRefreshingSync, setIsRefreshingSync] = useState(false);
  const [isVerifyingSiteOrders, setIsVerifyingSiteOrders] = useState(false);

  const [showUnmappedModal, setShowUnmappedModal] = useState(false);
  const [showAliasModal, setShowAliasModal] = useState(false);
  const [aliasTargetBarcode, setAliasTargetBarcode] = useState('');
  const [showFailureModal, setShowFailureModal] = useState(false);
  const [showStockSetupModal, setShowStockSetupModal] = useState(false);
  const [showRestoreModal, setShowRestoreModal] = useState(false);
  const [showDiscordImportModal, setShowDiscordImportModal] = useState(false);
  const [discordImportText, setDiscordImportText] = useState('');

  const [editingBarcode, setEditingBarcode] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string>('');
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);

  const [isYounmeOrdering, setIsYounmeOrdering] = useState(false);
  const [isChilledOrdering, setIsChilledOrdering] = useState(false);
  const [isSpchainOrdering, setIsSpchainOrdering] = useState(false);
  const [younmeProgress, setYounmeProgress] = useState<OrderProgressEvent | null>(null);
  const [chilledProgress, setChilledProgress] = useState<OrderProgressEvent | null>(null);
  const [spchainProgress, setSpchainProgress] = useState<OrderProgressEvent | null>(null);
  const [tempFilter, setTempFilter] = useState<'ALL' | 'YOUNME' | 'CHILLED' | 'SPCHAIN' | 'COUPANG'>(initialCategory || 'ALL');
  const [onlyOrdersFilter, setOnlyOrdersFilter] = useState(false);

  const loadData = () => {
    setAudits(storageService.getAudits());
    // 주류 3/6/12 목표재고 1회성 마이그레이션 (과거 브라우저 캐시의 24/20 값 자동 정리)
    storageService.migrateLiquorTargetStocksOnce(DEFAULT_LIQUOR_CHECKLIST_BARCODES);

    setProducts(storageService.getProducts());
    setAliases(storageService.getAliases());
    setFailures(storageService.getOrderFailures());
    setOrderHistory(storageService.getOrderHistory());
    setArchivedAudits(storageService.getArchivedAuditsByDate());
    fetch('http://localhost:3001/api/archived-audits')
      .then(r => r.json())
      .then(d => {
        if (d && d.success && d.archives) {
          setArchivedAudits(prev => ({ ...d.archives, ...prev } as Record<string, AuditItem[]>));
        }
      })
      .catch(() => {});
    fetch('http://localhost:3001/api/pending-dplus1')
      .then(r => r.json())
      .then(d => {
        if (d && d.success && Array.isArray(d.barcodes)) {
          setPendingDPlus1Barcodes(d.barcodes);
        }
      })
      .catch(() => {});
  };

    useEffect(() => {
    if (tempFilter === 'SPCHAIN') {
      onThemeChange?.('blue');
      onTitleChange?.('🍺 [주류 전용] 자동발주 관리');
    } else if (tempFilter === 'CHILLED') {
      onThemeChange?.('blue');
      onTitleChange?.('❄️ [저온] 자동발주 관리');
    } else if (tempFilter === 'YOUNME') {
      onThemeChange?.('sage');
      onTitleChange?.('🌿 [상온/냉장] 자동발주 관리');
    } else if (tempFilter === 'COUPANG') {
      onThemeChange?.('neutral');
      onTitleChange?.('📦 [수동발주] 쿠팡 전용 관리');
    } else {
      onThemeChange?.('neutral');
      onTitleChange?.('🏢 편의점 통합 자동발주 관리');
    }
  }, [tempFilter, onThemeChange, onTitleChange]);

  useEffect(() => {
    loadData();

    cloudSyncService.connect(undefined, 'ADMIN');

    const unsubSync = cloudSyncService.onSync((newAudits) => {
      setAudits(newAudits);
    });

    const unsubHistory = cloudSyncService.onHistoryUpdate((newHistory) => {
      setOrderHistory(newHistory);
    });

    // PC 로컬 서버(포트 3001)에서 하드디스크 발주 내역 및 실사 목록 직접 확인하여 동기화
    fetch('http://localhost:3001/api/history')
      .then(res => res.json())
      .then(data => {
        if (data && Array.isArray(data.history) && data.history.length > 0) {
          storageService.saveOrderHistory(data.history, false);
          setOrderHistory(data.history);
        }
      })
      .catch(() => {});

    fetch('http://localhost:3001/api/audits')
      .then(res => res.json())
      .then(data => {
        if (data && data.success && Array.isArray(data.audits) && (data.audits.length > 0 || data.clearedAt || data.tombstones)) {
          const merged = storageService.mergeAudits(data.audits, false, false, data.tombstones, data.clearedAt);
          setAudits(merged);
        }
      })
      .catch(() => {});

    fetch('http://localhost:3001/api/products')
      .then(res => res.json())
      .then(data => {
        if (data && data.success && Array.isArray(data.products) && data.products.length > 0) {
          const local = storageService.getProducts();
          const localMap = new Map(local.map(p => [p.barcode, p]));
          const customized = storageService.getCustomizedSettings();
          const pMap = new Map<string, Product>();

          // 1. 서버 마스터 목록을 기준으로 반영 (삭제 정리된 구형 상품이 브라우저 캐시에서 되살아나지 않도록 방지)
          data.products.forEach((p: Product) => {
            const ex = localMap.get(p.barcode);
            const c = customized[p.barcode];
            if (c) {
              pMap.set(p.barcode, {
                ...ex,
                ...p,
                name: (c.name && c.name.trim()) ? c.name : ((ex?.name && (ex.name.startsWith('CP]') || ex.name.includes('쿠팡]'))) ? ex.name : p.name),
                targetStock: c.targetStock !== undefined ? c.targetStock : p.targetStock,
                minOrderQty: c.minOrderQty !== undefined ? c.minOrderQty : p.minOrderQty,
                reviewStatus: (c.reviewStatus as Product['reviewStatus']) || p.reviewStatus,
                updatedAt: c.updatedAt || p.updatedAt,
              });
            } else if (ex && ex.reviewStatus === 'MODIFIED') {
              pMap.set(p.barcode, {
                ...p,
                ...ex,
                targetStock: ex.targetStock,
                minOrderQty: ex.minOrderQty,
              });
            } else {
              pMap.set(p.barcode, { ...ex, ...p });
            }
          });

          // 2. 로컬에서 사용자가 직접 새로 등록한 미등록신상품/쿠팡 상품만 추가 보존
          local.forEach((p) => {
            if (!pMap.has(p.barcode)) {
              const isUserCreated =
                p.isNewProduct ||
                p.category === '미등록신상품' ||
                Boolean(p.name && (p.name.startsWith('CP]') || p.name.includes('쿠팡]')));
              if (isUserCreated) {
                pMap.set(p.barcode, p);
              }
            }
          });

          const merged = Array.from(pMap.values());
          storageService.saveProducts(merged, false);
          setProducts(merged);
        }
      })
      .catch(() => {});

    const unsubProducts = cloudSyncService.onProductsUpdate(() => {
      // 주류 3/6/12 목표재고 1회성 마이그레이션 (과거 브라우저 캐시의 24/20 값 자동 정리)
    storageService.migrateLiquorTargetStocksOnce(DEFAULT_LIQUOR_CHECKLIST_BARCODES);

    setProducts(storageService.getProducts());
    });

    const unsubAuth = cloudSyncService.onAuthUpdate((newWorkers) => {
      setWorkers(newWorkers);
      storageService.saveSettings({ ...storageService.getSettings(), workers: newWorkers });
    });

    const unsubStatus = cloudSyncService.onStatusChange((st, time) => {
      setSyncStatus(st);
      if (time) setLastSyncTime(time);
    });

    const unsubMonThu = cloudSyncService.onMonThuCheckUpdate((st) => {
      setMonThuState(st);
    });

    const unsubStoreOps = cloudSyncService.onStoreOpsUpdate((st) => {
      setStoreOps(st);
    });

    fetch('http://localhost:3001/api/mon-thu-check')
      .then((res) => res.json())
      .then((data) => {
        if (data && data.success && data.state && typeof data.state.weekKey === 'string') {
          writeLocalMonThuState(data.state);
          setMonThuState(data.state);
        }
      })
      .catch(() => {});

    const syncStoreOpsWithBot = () => {
      const localOps = readStoreOpsState();
      fetch('http://localhost:3001/api/store-ops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(localOps),
      })
        .then((res) => res.json())
        .then((data) => {
          if (data && data.success && data.state) {
            const merged = mergeStoreOpsStates(readStoreOpsState(), data.state);
            writeStoreOpsState(merged);
            setStoreOps(merged);
          }
        })
        .catch(() => {});
    };
    syncStoreOpsWithBot();

    // 발주 패턴 변경 사전 예고(D-1) / 당일 전환 / 2028년 이후 공휴일 달력 만료 알림 체크
    checkAndNotifySeasonAlerts(storageService.getSettings().discordWebhookUrl);

        // 봇 서버 연결 감지 및 브라우저 최신 마스터 상품 자동 동기화 (봇 켜짐 감지 시 영구 저장 보장)
    let botConnected = false;
    const botCheckInterval = setInterval(() => {
      fetch('http://localhost:3001/api/health')
        .then(res => res.json())
        .then(data => {
          if (data && data.status === 'ok') {
            setBotVersionInfo({ connected: true, version: data.botVersion });
            if (!botConnected) {
              botConnected = true;
              console.log('[봇 연동 감지] 브라우저에 저장된 목표재고/발주단위 및 매장관리(출퇴근·온도·창고) 데이터를 봇 PC 하드디스크에 영구 저장합니다.');
              const currentProds = storageService.getProducts();
              storageService.saveProducts(currentProds, true);
              syncStoreOpsWithBot();
            }
          }
        })
        .catch(() => {
          botConnected = false;
          setBotVersionInfo({ connected: false });
        });
    }, 4000);

    return () => {
      clearInterval(botCheckInterval);
      unsubSync();
      unsubStatus();
      unsubHistory();
      unsubProducts();
      unsubMonThu();
      unsubStoreOps();
    };
  }, []);

  // 계절(12~2월 겨울 비수기) 및 3일+ 긴 연휴 자동 판정
  const seasonCtx = getSeasonOrderContext();

  // 발주 대상 계산 — 부족분을 최소 발주단위의 배수로 올림
  const orderItems: OrderItem[] = audits.map((audit) => {
    const { product, alias } = storageService.findProduct(audit.barcode);

    const chilledCfg = DEFAULT_CHILLED_CHECKLIST_BARCODES[audit.barcode];
    // 통합 단일 소스(SSOT): 저온 계절 증감 외 모든 품목은 마스터(product.targetStock)를 단일 기준으로 사용
    const targetStock =
      chilledCfg && !sessionEdited.has(audit.barcode)
        ? resolveUnifiedChilledTargetStock(audit.barcode, product, seasonCtx)
        : (product && product.targetStock !== undefined
            ? product.targetStock
            : (audit.targetStock !== undefined ? audit.targetStock : 1));

    const minOrderQty =
      product && product.minOrderQty !== undefined
        ? Math.max(1, product.minOrderQty)
        : (audit.minOrderQty !== undefined ? Math.max(1, audit.minOrderQty) : 1);

    const effectiveProductName =
      (product && product.name && product.name !== '미등록 상품')
        ? product.name
        : audit.productName;

    const yesterdayOrderedSet = storageService.getYesterdayOrderedBarcodes(pendingDPlus1Barcodes);
    const isDPlus1 = storageService.isDPlus1Product(product, effectiveProductName);
    const isDPlus1OrderedYesterday =
      isDPlus1 &&
      (yesterdayOrderedSet.has(audit.barcode) ||
        (alias?.newBarcode ? yesterdayOrderedSet.has(alias.newBarcode) : false));

    const substituteRule = ORDER_SUBSTITUTE_RULES[audit.barcode];

    const shortage = Math.max(0, targetStock - audit.stockCount);

    const effectiveMinOrderQty =
      substituteRule && shortage > 0 ? substituteRule.orderMinQty : minOrderQty;

    const rawRecommendedQty =
      shortage > 0 ? Math.ceil(shortage / effectiveMinOrderQty) * effectiveMinOrderQty : 0;

    // ★ D+1(하루 뒤 배송) 상품이 전날 발주된 경우 오늘 발주에서 자동 제외 (추천 0개)
    const recommendedQty = isDPlus1OrderedYesterday ? 0 : rawRecommendedQty;

    const finalOrderQty =
      customQuantities[audit.barcode] !== undefined
        ? customQuantities[audit.barcode]
        : recommendedQty;

    const isBelowMinQty = finalOrderQty > 0 && finalOrderQty < effectiveMinOrderQty;
    const isNotMultiple = finalOrderQty > 0 && finalOrderQty % effectiveMinOrderQty !== 0;

    const effectiveCategory = product ? product.category : (audit.category || '기타');
    const isChilledCat = Boolean(effectiveCategory?.includes('저온') || effectiveCategory?.includes('냉장') || effectiveCategory?.includes('냉동'));
    const effectiveVendor: 'younme' | 'chilled' | 'spchain' = product?.vendor === 'spchain' || effectiveCategory === '주류' ? 'spchain' : (audit.vendor === 'chilled' || product?.vendor === 'chilled' || isChilledCat ? 'chilled' : (audit.vendor || 'younme'));

    const orderProductName =
      substituteRule && shortage > 0 ? substituteRule.orderProductName : effectiveProductName;
    const orderAliasBarcode =
      substituteRule && shortage > 0 ? substituteRule.orderBarcode : alias?.newBarcode;
    const orderCost =
      substituteRule && shortage > 0 ? substituteRule.cost : (product ? product.cost : 0);
    const orderPrice =
      substituteRule && shortage > 0 ? substituteRule.price : (product ? product.price : 0);

    return {
      barcode: audit.barcode,
      productName: orderProductName,
      currentStock: audit.stockCount,
      targetStock,
      recommendedQty,
      finalOrderQty,
      minOrderQty: effectiveMinOrderQty,
      isBelowMinQty: isBelowMinQty || isNotMultiple,
      usingAliasBarcode: orderAliasBarcode,
      category: effectiveCategory,
      vendor: effectiveVendor,
      cost: orderCost,
      price: orderPrice,
      status: 'PENDING',
      workerName: audit.workerName,
      updatedAt: audit.updatedAt,
      isDPlus1,
      isDPlus1OrderedYesterday,
    };
  });

  // 계절(12~2월 겨울)·긴 연휴·요일별 삼각김밥 자동 편성 (금요일 저온 휴무일 제외 / 오늘 이미 발주·삭제한 품목은 자동 제외)
  const autoKimbapPlan = getAutoTriangleKimbapPlan(seasonCtx);
  const todayAutoKimbapDefs = autoKimbapPlan.items;
  const kimbapWorkerLabel =
    seasonCtx.mode === 'HOLIDAY_BOOST'
      ? '연휴자동'
      : seasonCtx.mode === 'WINTER'
        ? '겨울자동'
        : '요일자동';

  const todayPrefixKr = `${new Date().getMonth() + 1}. ${new Date().getDate()}.`;
  const todayOrderedBarcodes = new Set<string>();
  orderHistory.forEach((h) => {
    if (h.orderDate && h.orderDate.includes(todayPrefixKr)) {
      (h.items || []).forEach((it: any) => {
        if (it.barcode) todayOrderedBarcodes.add(it.barcode);
      });
    }
  });

  const auditBarcodeSet = new Set(audits.map((a) => a.barcode));
  const autoKimbapOrderItems: OrderItem[] = todayAutoKimbapDefs
    .filter((k) => !auditBarcodeSet.has(k.barcode) && !dismissedAutoKimbaps.has(k.barcode) && !todayOrderedBarcodes.has(k.barcode))
    .map((k) => {
      const master = products.find((p) => p.barcode === k.barcode);
      const recommendedQty = k.defaultQty;
      const finalOrderQty = customQuantities[k.barcode] !== undefined ? customQuantities[k.barcode] : recommendedQty;
      return {
        barcode: k.barcode,
        productName: master?.name || k.name,
        currentStock: 0,
        targetStock: recommendedQty,
        recommendedQty,
        finalOrderQty,
        minOrderQty: 1,
        isBelowMinQty: false,
        category: '저온냉장',
        vendor: 'chilled',
        cost: master?.cost || k.cost,
        price: master?.price || k.price,
        status: 'PENDING',
        workerName: kimbapWorkerLabel,
      };
    });

  const handleAddMonThuMismatchToOrder = (row: MonThuCrossCheckRow) => {
    const master = products.find((p) => p.barcode === row.item.barcode);
    const thuCount = row.thuCount ?? 0;
    storageService.saveAudit({
      barcode: row.item.barcode,
      productName: master?.name || row.item.fullName,
      stockCount: thuCount * row.item.unitMultiplier,
      targetStock: row.item.targetCount * row.item.unitMultiplier,
      minOrderQty: row.item.unitMultiplier,
      photoUrls: [],
      isUnmapped: false,
      workerName: '점장님승인(변동)',
      vendor: 'younme',
      category: master?.category || '상온',
    });
    const updated = storageService.getAudits();
    setAudits(updated);
    cloudSyncService.broadcastAudits(updated, 'ADMIN');
  };

  const currentWeekMonThu =
    monThuState && monThuState.weekKey === getWeekMondayKey() ? monThuState : null;
  const monThuCrossResult = currentWeekMonThu ? evaluateMonThuCrossCheck(currentWeekMonThu, products) : null;

  const combinedOrderItems: OrderItem[] = [...orderItems, ...autoKimbapOrderItems];

  const allItemsToOrder = combinedOrderItems.filter((item) => item.finalOrderQty > 0);
  const coupangItems = allItemsToOrder.filter((item) => item.productName.includes('쿠팡]') || item.productName.startsWith('CP]'));
  const itemsToOrder = allItemsToOrder.filter((item) => !item.productName.includes('쿠팡]') && !item.productName.startsWith('CP]'));
  const younmeItems = itemsToOrder.filter(item => item.vendor === 'younme');
  const chilledItems = itemsToOrder.filter(item => item.vendor === 'chilled');
  const spchainItems = itemsToOrder.filter(item => item.vendor === 'spchain');

  const handleSnapToMultiple = (barcode: string, val: number, minQty: number) => {
    const step = Math.max(1, minQty);
    setCustomQuantities((prev) => ({
      ...prev,
      [barcode]: Math.ceil(Math.max(1, val) / step) * step,
    }));
  };

  // 증감은 최소 발주단위 배수로만
  const handleStepQty = (
    barcode: string,
    currentVal: number,
    minQty: number,
    direction: 1 | -1
  ) => {
    const step = Math.max(1, minQty);
    const next =
      direction > 0
        ? Math.floor(currentVal / step) * step + step
        : Math.max(0, Math.ceil(currentVal / step) * step - step);

    setCustomQuantities((prev) => ({ ...prev, [barcode]: next }));
  };

  const handleQuantityChange = (barcode: string, val: number) => {
    setCustomQuantities((prev) => ({ ...prev, [barcode]: Math.max(0, val) }));
  };

  
  const handleMarkReviewed = (barcode: string) => {
    storageService.markProductAsReviewed(barcode);
    setSessionEdited(prev => new Set(prev).add(barcode));
    cloudSyncService.broadcastProductsUpdate('ADMIN');
    loadData();
  };

  const handleTargetStockChange = (barcode: string, val: number) => {
    storageService.updateProductTargetStock(barcode, Math.max(0, val));
    setSessionEdited(prev => new Set(prev).add(barcode));
    cloudSyncService.broadcastProductsUpdate('ADMIN');
    loadData();
  };

  const handleMinOrderQtyChange = (barcode: string, val: number) => {
    storageService.updateProductMinOrderQty(barcode, Math.max(1, val));
    setSessionEdited(prev => new Set(prev).add(barcode));
    cloudSyncService.broadcastProductsUpdate('ADMIN');
    loadData();
  };

  const handleRemoveFromOrder = (barcode: string) => {
    setDismissedAutoKimbaps((prev) => new Set(prev).add(barcode));
    storageService.deleteAudit(barcode);
    const updated = storageService.getAudits();
    loadData();
    cloudSyncService.broadcastAudits(updated, 'ADMIN');
  };

  const handleClearAllAudits = () => {
    if (!confirm('실사 목록을 모두 비웁니다. 매장 폰의 목록도 함께 지워집니다.')) return;
    setDismissedAutoKimbaps(new Set([...TRIANGLE_KIMBAP_BASIC, ...TRIANGLE_KIMBAP_THU_EXTRA].map((k) => k.barcode)));
    storageService.clearAudits('관리자 목록 비우기');
    setCustomQuantities({});
    loadData();
    cloudSyncService.broadcastClear('ADMIN');
  };

  const handleRefreshCloudSync = () => {
    setIsRefreshingSync(true);
    cloudSyncService.connect(undefined, 'ADMIN');
    cloudSyncService.resyncRetainedState();
    loadData();
    setTimeout(() => setIsRefreshingSync(false), 600);
  };

  const handleManualSiteVerify = async () => {
    if (isVerifyingSiteOrders) return;
    setIsVerifyingSiteOrders(true);
    try {
      // 오늘 발주 이력이 있으면 그 품목들을, 없으면 현재 발주 예정 목록을 기준으로 비교
      const todayPrefix = `${new Date().getMonth() + 1}. ${new Date().getDate()}.`;
      const todayHistItems = orderHistory
        .filter((h) => h.orderDate && h.orderDate.includes(todayPrefix))
        .flatMap((h) =>
          (h.items || []).map((it: any) => ({
            ...it,
            vendor: h.vendor === 'SPCHAIN' ? 'spchain' : (it.vendor || 'younme'),
          }))
        );
      const targetItems = todayHistItems.length > 0 ? todayHistItems : combinedOrderItems.filter((i) => i.finalOrderQty > 0);
      const settings = storageService.getSettings();
      const res = await fetch('http://localhost:3001/api/verify-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendor: 'ALL',
          items: targetItems,
          credentials: settings.younmePw ? { id: settings.younmeId || '1060', pw: settings.younmePw } : null,
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || '교차검증 실패');

      const v = data.verification || {};
      const lines: string[] = ['🔍 실제 사이트 교차검증 완료 (디스코드 공유됨)'];
      if (v.younme?.app1) {
        const a1 = v.younme.app1;
        lines.push(
          a1.requestedCount
            ? `• 유앤미 상온: 요청 ${a1.requestedCount}건 / 일치 ${a1.matchedCount} / 누락 ${a1.missingCount} / 수량불일치 ${a1.qtyMismatchCount}`
            : `• 유앤미 상온: 실제 사이트 ${a1.actualTotalOnSite || 0}건 확인`
        );
      }
      if (v.younme?.app3) {
        const a3 = v.younme.app3;
        lines.push(
          a3.requestedCount
            ? `• 유앤미 저온: 요청 ${a3.requestedCount}건 / 일치 ${a3.matchedCount} / 누락 ${a3.missingCount} / 수량불일치 ${a3.qtyMismatchCount}`
            : `• 유앤미 저온: 실제 사이트 ${a3.actualTotalOnSite || 0}건 확인`
        );
      }
      if (v.spchain) {
        const sp = v.spchain;
        lines.push(
          sp.requestedCount
            ? `• 생필체인 주류: 요청 ${sp.requestedCount}건 / 일치 ${sp.matchedCount} / 누락 ${sp.missingCount} / 수량불일치 ${sp.qtyMismatchCount}`
            : `• 생필체인 주류: 실제 사이트 ${sp.actualTotalOnSite || 0}건 확인`
        );
      }
      alert(lines.join('\n'));
    } catch (err: any) {
      alert(`교차검증 오류: ${err?.message || '로컬 알바곤 봇(포트 3001)이 실행 중인지 확인해 주세요.'}`);
    } finally {
      setIsVerifyingSiteOrders(false);
    }
  };

  const handleStartEditName = (barcode: string, currentName: string) => {
    setEditingBarcode(barcode);
    setEditingName(currentName === '미등록 상품' ? '' : currentName);
  };

  const handleSaveName = (barcode: string) => {
    const trimmed = editingName.trim();
    if (trimmed) {
      storageService.registerProductName(barcode, trimmed);
      cloudSyncService.broadcastProductsUpdate('ADMIN');
      cloudSyncService.broadcastAudits(storageService.getAudits(), 'ADMIN');
      loadData();
    }
    setEditingBarcode(null);
    setEditingName('');
  };

  
  const handleStartOrder = async (vendor: 'YOUNME' | 'CHILLED' | 'SPCHAIN', targetItems: OrderItem[]) => {
    if (targetItems.length === 0) {
      alert('발주할 상품이 없습니다.');
      return;
    }

    const sanitizedItems: OrderItem[] = targetItems.map((item) => {
      const step = Math.max(1, item.minOrderQty);
      return {
        ...item,
        barcode: item.usingAliasBarcode || item.barcode,
        finalOrderQty: item.finalOrderQty > 0 ? Math.ceil(item.finalOrderQty / step) * step : 0,
      };
    });

    const vendorName =
      vendor === 'YOUNME'
        ? '🌿 유앤미24(상온)'
        : vendor === 'CHILLED'
          ? '❄️ 유앤미24(저온)'
          : '🍺 생필체인(주류)';
    const previewNames = sanitizedItems
      .slice(0, 3)
      .map((i) => `• ${i.productName} (${i.finalOrderQty}개)`)
      .join('\n');
    const extraLine = sanitizedItems.length > 3 ? `\n...외 ${sanitizedItems.length - 3}건` : '';
    if (!confirm(`${sanitizedItems.length}개 품목을 ${vendorName} 시스템으로 발주합니다.\n\n${previewNames}${extraLine}`)) return;

    const apiVendor: 'YOUNME' | 'SPCHAIN' = vendor === 'SPCHAIN' ? 'SPCHAIN' : 'YOUNME';
    if (vendor === 'YOUNME') {
      setIsYounmeOrdering(true);
      setYounmeProgress(null);
    } else if (vendor === 'CHILLED') {
      setIsChilledOrdering(true);
      setChilledProgress(null);
    } else {
      setIsSpchainOrdering(true);
      setSpchainProgress(null);
    }

    try {
      const result = await unifiedOrderService.executeOrder(apiVendor, sanitizedItems, (evt: OrderProgressEvent) => {
        if (vendor === 'YOUNME') setYounmeProgress(evt);
        else if (vendor === 'CHILLED') setChilledProgress(evt);
        else setSpchainProgress(evt);
      });

      const successOriginalBarcodes = new Set<string>();
      targetItems.forEach((item) => {
        const sentBarcode = item.usingAliasBarcode || item.barcode;
        const isFailed = result.failures.some((f) => f.barcode === sentBarcode || f.barcode === item.barcode);
        if (!isFailed) {
          successOriginalBarcodes.add(item.barcode);
          if (item.usingAliasBarcode) successOriginalBarcodes.add(item.usingAliasBarcode);
        }
      });

      if (successOriginalBarcodes.size > 0) {
        storageService.updateProductLastOrderDate(Array.from(successOriginalBarcodes));
        // 자동 포함된 삼각김밥이 발주 완료되면 목록에서 제거
        setDismissedAutoKimbaps((prev) => {
          const next = new Set(prev);
          successOriginalBarcodes.forEach((b) => next.add(b));
          return next;
        });
        
        // Add to history
        const successItems = targetItems.filter((i) => successOriginalBarcodes.has(i.barcode));
        const totalAmount = successItems.reduce((sum, item) => sum + ((item.cost || 0) * item.finalOrderQty), 0);
        storageService.addOrderHistory({
          id: Date.now().toString(),
          orderDate: new Date().toLocaleString('ko-KR'),
          vendor: apiVendor,
          items: successItems,
          totalAmount
        });
        const latestHist = storageService.getOrderHistory();
        setOrderHistory(latestHist);
        cloudSyncService.broadcastOrderHistory(latestHist);
        // ★ 발주 성공 시 해당 카테고리(상온/저온/주류)의 발주 수량 0 실사 품목만 정리 (타 카테고리 실사 보존!)
        const zeroQtyBarcodes = new Set<string>();
        const targetVendorKey = vendor === 'CHILLED' ? 'chilled' : vendor === 'SPCHAIN' ? 'spchain' : 'younme';
        orderItems.forEach((it) => {
          if (it.finalOrderQty === 0 && it.vendor === targetVendorKey) {
            zeroQtyBarcodes.add(it.barcode);
          }
        });

        const toRemoveBarcodes = new Set([...successOriginalBarcodes, ...zeroQtyBarcodes]);

        // 발주 완료 품목 및 실사 완료(수량 0) 품목은 언제든 복구할 수 있도록 직전 백업에 안전 보존
        const allAuditsNow = storageService.getAudits();
        const clearedAuditsToBackup: AuditItem[] = allAuditsNow.filter((a) => toRemoveBarcodes.has(a.barcode));
        if (clearedAuditsToBackup.length > 0) {
          storageService.saveLastClearedAudits(clearedAuditsToBackup, `${vendorName} 발주 성공 (발주 및 수량 0 실사 품목 정리)`);
        }

        // 실제 audits에 있던 항목이 제거될 때만 로컬/원격 동기화 (자동 삼각김밥만 발주했을 때 원격 실사 목록을 비우지 않음!)
        if (clearedAuditsToBackup.length > 0) {
          clearedAuditsToBackup.forEach((a) => storageService.recordDeletedTombstone(a.barcode));
          const remainingAudits = allAuditsNow.filter((a) => !toRemoveBarcodes.has(a.barcode));
          storageService.saveAudits(remainingAudits);
          setAudits(remainingAudits);
          if (remainingAudits.length === 0) {
            try { localStorage.setItem('albagom_last_cleared_at', Date.now().toString()); } catch (e) {}
            fetch('http://localhost:3001/api/audits', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audits: [], isClear: true })
            }).catch(() => {});
            cloudSyncService.broadcastClear('ADMIN');
          } else {
            cloudSyncService.broadcastAudits(remainingAudits, 'ADMIN');
          }
        }
        cloudSyncService.broadcastBackup();

        // 발주 완료 결과를 디스코드로 자동 전송
        const dateStr = new Date().toLocaleString('ko-KR');
        let orderReport = `🎉 **[발주 완료 보고 - ${vendorName}]**\n` +
          `• **처리일시**: ${dateStr}\n` +
          `• **결과**: 총 ${sanitizedItems.length}건 중 성공 **${successItems.length}건**` +
          (result.failures.length > 0 ? ` (실패 ${result.failures.length}건)` : '') +
          `\n────────────────────────\n`;

        const sortedSuccess = [...successItems].sort(
          (a, b) => (a.currentStock === 0 ? 0 : 1) - (b.currentStock === 0 ? 0 : 1)
        );
        sortedSuccess.forEach((item, idx) => {
          const icon = item.currentStock === 0 ? '🔴' : '🟡';
          orderReport += `${idx + 1}. ${icon} ${formatSearchableProductName(item.productName)} (${item.currentStock}, ${item.targetStock} : **${item.finalOrderQty}**)\n`;
        });

        if (result.failures.length > 0) {
          orderReport += `⚠️ **[발주 실패 품목]**\n` + result.failures.map(f => `• ${formatSearchableProductName(f.productName || f.barcode)}: ${f.failDetail || f.failReason || '실패'}`).join('\n');
        }

        const webhookUrl = storageService.getSettings().discordWebhookUrl;
        if (webhookUrl) {
          sendDiscordChunked(webhookUrl, orderReport);
        }
      }
      loadData();
      if (result.failures.length > 0) {
        setShowFailureModal(true);
      }
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : '발주 중 오류가 발생했습니다.');
    } finally {
      if (vendor === 'YOUNME') setIsYounmeOrdering(false);
      else if (vendor === 'CHILLED') setIsChilledOrdering(false);
      else setIsSpchainOrdering(false);
    }
  };

  const handleExcelDownload = async () => {
    const products = storageService.getProducts();
    if (products.length === 0) {
      alert('내보낼 상품 데이터가 없습니다.');
      return;
    }

    const XLSX = await import('xlsx');
    const data = products.map(p => ({
      '바코드': p.barcode,
      '상품명': p.name,
      '카테고리': p.category,
      '매가': p.price,
      '원가': p.cost,
      '목표재고': p.targetStock,
      '최소발주단위': p.minOrderQty,
      '마지막수정일': p.updatedAt || '기록없음',
      '마지막발주일': p.lastOrderDate || '기록없음'
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '마스터_상품목록');
    XLSX.writeFile(wb, `알바곤_상품마스터_${getBusinessDateKey()}.xlsx`);
  };

  
  const handleImportFromDiscord = () => {
    if (!discordImportText.trim()) return;
    const lines = discordImportText.split('\n');
    const newItems: AuditItem[] = [];
    const now = Date.now();
    const existing = storageService.getAudits();
    const map = new Map<string, AuditItem>();
    existing.forEach(a => map.set(a.barcode, a));

    lines.forEach((line, idx) => {
      const barcodeMatch = line.match(/88\d{11}|40\d{11}/);
      if (barcodeMatch) {
        const barcode = barcodeMatch[0];
        let name = '';
        if (line.includes('📦')) {
          const parts = line.replace('📦', '').split(',');
          name = parts[0]?.trim() || '';
        }
        const stockMatch = line.match(/재고:\s*(\d+)개/);
        const stock = stockMatch ? parseInt(stockMatch[1], 10) : 0;
        const { product } = storageService.findProduct(barcode);
        const item: AuditItem = {
          id: (now + idx).toString(),
          barcode,
          productName: product?.name || name || '디스코드 복원 상품',
          stockCount: stock,
          targetStock: product?.targetStock || 1,
          minOrderQty: product?.minOrderQty || 1,
          workerName: '디스코드복원',
          updatedAt: new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
          vendor: product?.vendor || 'younme'
        };
        map.set(barcode, item);
        newItems.push(item);
      }
    });

    if (newItems.length > 0) {
      const merged = Array.from(map.values());
      storageService.saveAudits(merged);
      setAudits(merged);
      cloudSyncService.broadcastAudits(merged, 'ADMIN');
      alert(`✅ 디스코드 텍스트에서 ${newItems.length}개 품목을 성공적으로 복원하여 사이트에 동기화했습니다!`);
      setShowDiscordImportModal(false);
      setDiscordImportText('');
    } else {
      alert('디스코드 형식(📦 상품명, 바코드, 재고: N개)에 맞는 품목을 찾을 수 없습니다.');
    }
  };

  const handleRestoreAudits = () => {
    setShowRestoreModal(true);
  };

  const handleShareOrdersToDiscord = async () => {
    const targetItems = tempFilter === 'ALL'
      ? allItemsToOrder
      : tempFilter === 'YOUNME'
        ? younmeItems
        : tempFilter === 'SPCHAIN'
          ? spchainItems
          : coupangItems;

    if (targetItems.length === 0) {
      alert('현재 발주 예정인 상품이 없습니다.');
      return;
    }

    const filterName = tempFilter === 'ALL' ? '전체' : tempFilter === 'YOUNME' ? '유앤미24(상온/냉장)' : tempFilter === 'SPCHAIN' ? '생필체인(주류/저온)' : '쿠팡(수동)';
    const dateStr = new Date().toLocaleString('ko-KR');

    const header = `📢 **[발주 리스트 공유 - ${filterName} (${targetItems.length}건)]**\n발주서 작성일시: ${dateStr}\n────────────────────────\n`;
    
    // 제품명 -> 바코드 -> 발주 정보/수량 -> 발주자/구분 정보 순서
    const itemLines = targetItems.map((item, idx) => {
      const vendorText = item.vendor === 'spchain' ? '생필체인' : item.vendor === 'younme' ? '유앤미24' : item.category || '기타';
      const workerText = item.workerName ? ` | 발주자: ${item.workerName}` : '';
      return `${idx + 1}. **${formatSearchableProductName(item.productName)}** (${item.currentStock}, ${item.targetStock} : **${item.finalOrderQty}**) · ${vendorText}${workerText}`;
    });

    const fullMessage = header + itemLines.join('\n');

    const webhookUrl = storageService.getSettings().discordWebhookUrl;
    if (webhookUrl) {
      sendDiscordChunked(webhookUrl, fullMessage);
    }

    try {
      await navigator.clipboard.writeText(fullMessage);
    } catch(e) {}

    alert(`✅ 디스코드로 발주 리스트(${targetItems.length}건)를 전송했습니다!\n(클립보드에도 복사되어 카카오톡/문자로 바로 붙여넣기 하실 수 있습니다)`);
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const result = await storageService.importExcelFile(file);
      alert(`${result.count}개 상품을 불러왔습니다.`);
      loadData();
    } catch {
      alert('엑셀 파일을 읽지 못했습니다.');
    }
  };

  const unmappedAudits = audits.filter((a) => a.isUnmapped);

  let filteredItems = combinedOrderItems.filter((item) => {
    const matchesSearch =
      item.productName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.barcode.includes(searchQuery);

    const isChilled = Boolean(
      item.category?.includes('냉동') || item.category?.includes('저온')
    );
    let matchesTemp = true;
    const isCoupangItem = item.productName.includes('쿠팡]') || item.productName.startsWith('CP]');
    const isChilledItem = !isCoupangItem && (item.vendor === 'chilled' || isChilled);
    const isYounmeItem = !isCoupangItem && !isChilledItem && (item.vendor === 'younme' || (!item.vendor && item.category !== '주류'));
    
    if (tempFilter === 'YOUNME') matchesTemp = isYounmeItem;
    if (tempFilter === 'CHILLED') matchesTemp = isChilledItem;
    if (tempFilter === 'SPCHAIN') matchesTemp = !isYounmeItem && !isChilledItem && !isCoupangItem;
    if (tempFilter === 'COUPANG') matchesTemp = isCoupangItem;

    const matchesOnlyOrders = !onlyOrdersFilter || item.finalOrderQty > 0;
    return matchesSearch && matchesTemp && matchesOnlyOrders;
  });

  
  if (sortColumn !== 'none') {
    filteredItems.sort((a, b) => {
      const valA = (a as any)[sortColumn] ?? 0;
      const valB = (b as any)[sortColumn] ?? 0;
      return sortOrder === 'desc' ? valB - valA : valA - valB;
    });
  }

  if (sortUnmodifiedFirst) {
    filteredItems.sort((a, b) => {
      const pA = products.find(p => p.barcode === a.barcode);
      const pB = products.find(p => p.barcode === b.barcode);
      const isUnmodA = !pA?.updatedAt || sessionEdited.has(a.barcode);
      const isUnmodB = !pB?.updatedAt || sessionEdited.has(b.barcode);
      if (isUnmodA && !isUnmodB) return -1;
      if (!isUnmodA && isUnmodB) return 1;
      return 0;
    });
  }

  const isConnected = syncStatus === 'CONNECTED';

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-6 py-8 space-y-8 pb-24">
      <div className="text-center text-ink-faint text-xs py-1">최종 업데이트: {__BUILD_TIME__}</div>

      <div className="flex border-b border-line mb-6 overflow-x-auto">
        <button onClick={() => setActiveTab('ORDER')} className={`px-4 py-2 font-semibold whitespace-nowrap ${activeTab === 'ORDER' ? 'border-b-2 border-sage-600 text-sage-600' : 'text-ink-faint hover:text-ink'}`}>현재 발주 관리</button>
        <button onClick={() => setActiveTab('HISTORY')} className={`px-4 py-2 font-semibold whitespace-nowrap ${activeTab === 'HISTORY' ? 'border-b-2 border-sage-600 text-sage-600' : 'text-ink-faint hover:text-ink'}`}>발주 내역 및 통계</button>
        <button onClick={() => setActiveTab('STORE_OPS')} className={`px-4 py-2 font-semibold whitespace-nowrap flex items-center gap-1.5 ${activeTab === 'STORE_OPS' ? 'border-b-2 border-sage-600 text-sage-600' : 'text-ink-faint hover:text-ink'}`}>
          <span>🏪 매장 관리 (창고·출퇴근·온도)</span>
          {storeOps.warehouseAlerts.filter((a) => !a.resolvedAt).length > 0 && (
            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
              {storeOps.warehouseAlerts.filter((a) => !a.resolvedAt).length}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'STORE_OPS' && (
        <AdminStoreOpsPanel storeOps={storeOps} onUpdateStoreOps={handleUpdateStoreOps} />
      )}
      
      {activeTab === 'HISTORY' && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-sunken/60 p-3.5 rounded-2xl border border-line text-xs">
            <div className="flex items-center gap-2 text-ink">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
              <span className="font-bold">💾 점장님 PC 영구 저장소 연동됨</span>
              <span className="text-ink-faint">| 총 {historyStats.history.length}건 보관 중 (PC 하드디스크 & 클라우드 실시간 동기화)</span>
            </div>
            {historyStats.history.length > 0 && (
              <button
                type="button"
                onClick={handleClearAllHistory}
                className="text-brick hover:underline font-medium ml-auto"
              >
                전체 기록 초기화
              </button>
            )}
          </div>

          {historyStats.history.length === 0 ? (
            <p className="text-ink-faint text-center py-10">기록된 발주 내역이 없습니다.</p>
          ) : (
            <>
              {/* 상단 핵심 지표 요약 (예상 매출액 / 매입 원가 / 예상 마진) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 shadow-sm">
                  <div className="text-xs font-bold text-emerald-800 uppercase tracking-wider mb-1">
                    총 누적 예상 매출액 (판매금액)
                  </div>
                  <div className="text-2xl font-black text-emerald-700 tabular">
                    {historyStats.totalSales.toLocaleString()}원
                  </div>
                  <div className="text-xs text-emerald-600 mt-1">발주 상품 판매가(소비자가) 기준 합계</div>
                </div>

                <div className="bg-canvas border border-line rounded-xl p-5 shadow-sm">
                  <div className="text-xs font-bold text-ink-faint uppercase tracking-wider mb-1">
                    총 누적 매입 원가
                  </div>
                  <div className="text-2xl font-black text-ink tabular">
                    {historyStats.totalCost.toLocaleString()}원
                  </div>
                  <div className="text-xs text-ink-faint mt-1">발주 납품 매입원가 합계</div>
                </div>

                <div className="bg-blue-50 border border-blue-200 rounded-xl p-5 shadow-sm">
                  <div className="text-xs font-bold text-blue-800 uppercase tracking-wider mb-1">
                    예상 총 마진 / 마진율
                  </div>
                  <div className="text-2xl font-black text-blue-700 tabular">
                    +{historyStats.totalProfit.toLocaleString()}원
                  </div>
                  <div className="text-xs font-bold text-blue-600 mt-1">
                    평균 마진율: {historyStats.profitMargin}%
                  </div>
                </div>
              </div>

              {/* 통계 랭킹 대시보드: 매출 기여도 Top 5 vs 매입 금액 Top 5 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-canvas border border-line rounded-xl p-5 shadow-sm">
                  <h3 className="text-lg font-bold text-ink mb-4 flex items-center gap-2">
                    💰 매출 기여도 Top 5 (판매금액 순)
                  </h3>
                  <div className="space-y-3">
                    {historyStats.topBySales.length === 0 ? (
                      <p className="text-xs text-ink-faint py-3 text-center">집계된 매출 데이터가 없습니다.</p>
                    ) : (
                      historyStats.topBySales.map((stat, i) => (
                        <div key={i} className="flex justify-between items-center text-sm">
                          <span className="text-ink truncate pr-2">
                            <span className="font-bold text-emerald-600 mr-2">{i+1}</span>
                            {stat.name}
                            <span className="text-xs text-ink-faint ml-1">({stat.qty}개)</span>
                          </span>
                          <span className="font-bold text-emerald-700 tabular shrink-0">
                            {stat.sales.toLocaleString()}원
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="bg-canvas border border-line rounded-xl p-5 shadow-sm">
                  <h3 className="text-lg font-bold text-ink mb-4 flex items-center gap-2">
                    💸 매입 금액 랭킹 Top 5 (원가 지출 순)
                  </h3>
                  <div className="space-y-3">
                    {historyStats.topByCost.length === 0 ? (
                      <p className="text-xs text-ink-faint py-3 text-center">집계된 매입 데이터가 없습니다.</p>
                    ) : (
                      historyStats.topByCost.map((stat, i) => (
                        <div key={i} className="flex justify-between items-center text-sm">
                          <span className="text-ink truncate pr-2">
                            <span className="font-bold text-red-500 mr-2">{i+1}</span>
                            {stat.name}
                            <span className="text-xs text-ink-faint ml-1">({stat.qty}개)</span>
                          </span>
                          <span className="font-semibold text-ink tabular shrink-0">
                            {stat.cost.toLocaleString()}원
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* 과거 내역 리스트 */}
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-xl font-bold text-ink">과거 발주 상세 내역</h2>
                  {historyStats.history.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAllHistory}
                      className="text-xs font-semibold text-brick hover:underline transition-colors"
                    >
                      전체 내역 비우기
                    </button>
                  )}
                </div>
                <div className="space-y-4">
                  {historyStats.history.map((history) => {
                    const orderCost = history.items.reduce((sum: number, it: any) => {
                      const master = products.find(p => p.barcode === it.barcode);
                      const cost = (it.cost !== undefined && it.cost !== null && it.cost > 0) ? it.cost : (master?.cost || 0);
                      return sum + cost * (it.finalOrderQty || 0);
                    }, 0) || history.totalAmount || 0;

                    const orderSales = history.items.reduce((sum: number, it: any) => {
                      const master = products.find(p => p.barcode === it.barcode);
                      const price = (it.price !== undefined && it.price !== null && it.price > 0) ? it.price : (master?.price || 0);
                      return sum + price * (it.finalOrderQty || 0);
                    }, 0);

                    const orderProfit = Math.max(0, orderSales - orderCost);
                    const orderMargin = orderSales > 0 ? Math.round((orderProfit / orderSales) * 1000) / 10 : 0;

                    return (
                      <div key={history.id} className="bg-canvas border border-line rounded-xl p-5 shadow-sm hover:shadow-md transition-shadow">
                        <div className="flex justify-between items-start mb-3">
                          <div>
                            <h3 className="font-semibold text-ink text-base">
                              {history.orderDate} - {history.vendor === 'YOUNME' ? '유앤미24' : '생필체인'}
                            </h3>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium mt-1">
                              <span className="text-emerald-700 font-semibold">
                                예상 매출: {orderSales.toLocaleString()}원
                              </span>
                              <span className="text-ink-faint">
                                매입 원가: {orderCost.toLocaleString()}원
                              </span>
                              {orderSales > 0 && (
                                <span className="text-blue-600 font-medium">
                                  마진: +{orderProfit.toLocaleString()}원 ({orderMargin}%)
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm text-sage-600 bg-sage-50 px-2 py-1 rounded font-medium">성공: {history.items.length}품목</span>
                            <button
                              type="button"
                              onClick={() => handleDeleteHistory(history.id)}
                              className="p-1.5 text-ink-faint hover:text-brick rounded-lg hover:bg-brick/10 transition-colors"
                              title="이 발주 내역 삭제 (테스트 데이터 정리)"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                        <div className="mt-3 text-xs text-ink-faint border-t border-line pt-3 flex flex-wrap gap-2">
                          {history.items.slice(0, 10).map((item: any, idx: number) => (
                            <span key={idx} className="bg-surface px-1.5 py-0.5 rounded border border-line">
                              {item.productName} <strong className="text-ink">({item.finalOrderQty}개)</strong>
                            </span>
                          ))}
                          {history.items.length > 10 && (
                            <span className="bg-surface px-1.5 py-0.5 rounded border border-line text-ink font-semibold">
                              외 {history.items.length - 10}건...
                            </span>
                          )}
                        </div>
                      </div>
                    );
                                    })}
                </div>
              </div>

              {/* 과거 날짜별 실사 아카이브 보관함 */}
              <div className="mt-10 pt-6 border-t border-line">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-xl font-bold text-ink flex items-center gap-2">
                      <span>📁 과거 날짜별 실사 아카이브 보관함</span>
                    </h2>
                    <p className="text-xs text-ink-faint mt-1">
                      오늘 날짜가 아닌 과거 실사 데이터는 이곳에 해당 날짜별로 안전하게 격리 보관되며, 당일 발주 화면에 섞이지 않습니다.
                    </p>
                  </div>
                </div>

                {Object.keys(archivedAudits).length === 0 ? (
                  <p className="text-xs text-ink-faint py-4 text-center bg-sunken/40 rounded-xl border border-line">
                    보관된 과거 실사 아카이브가 없습니다.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {Object.entries(archivedAudits)
                      .sort(([a], [b]) => b.localeCompare(a))
                      .map(([dateKey, rawItems]) => {
                        const items = rawItems as AuditItem[];
                        const isExpanded = expandedArchiveDate === dateKey;
                        const sampleWorker = (items[0] as any)?.workerName || '과거근무자';
                        return (
                          <div key={dateKey} className="bg-canvas border border-line rounded-xl overflow-hidden shadow-xs">
                            <div className="w-full flex items-center justify-between p-4 gap-2 hover:bg-sunken/30 transition-colors">
                              <button
                                type="button"
                                onClick={() => setExpandedArchiveDate(isExpanded ? null : dateKey)}
                                className="flex-1 flex items-center gap-3 text-left min-w-0"
                              >
                                <span className="font-bold text-sm text-ink shrink-0">📅 {dateKey}</span>
                                <span className="text-xs bg-line/60 text-ink px-2 py-0.5 rounded-full font-medium truncate">
                                  👤 {sampleWorker} 외 실사 {items.length}건
                                </span>
                              </button>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!confirm(`${dateKey} 실사 아카이브 ${items.length}건을 오늘 발주 목록으로 복구할까요?`)) return;
                                    const res = storageService.restoreItemsToAudits(items);
                                    const updated = storageService.getAudits();
                                    setAudits(updated);
                                    cloudSyncService.broadcastAudits(updated, 'ADMIN');
                                    alert(`✅ ${dateKey} 아카이브에서 ${res.addedCount}건이 오늘 발주 목록으로 복구되었습니다! (총 ${res.totalCount}건)`);
                                  }}
                                  className="text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition-colors"
                                >
                                  🔄 오늘 목록으로 복구
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedArchiveDate(isExpanded ? null : dateKey)}
                                  className="text-xs text-ink-faint font-semibold px-1"
                                >
                                  {isExpanded ? '접기 ▲' : '품목 보기 ▼'}
                                </button>
                              </div>
                            </div>

                            {isExpanded && (
                              <div className="p-4 pt-0 border-t border-line/60 bg-sunken/20">
                                <div className="max-h-60 overflow-y-auto space-y-1.5 mt-3 pr-1 text-xs">
                                  {items.map((it: AuditItem, idx: number) => (
                                    <div key={idx} className="flex items-center justify-between py-1 px-2 rounded bg-canvas border border-line/50">
                                      <span className="truncate pr-2 font-medium text-ink">
                                        {idx + 1}. {it.productName}
                                      </span>
                                      <div className="flex items-center gap-2 shrink-0 text-ink-faint text-[11px]">
                                        <span>재고: <strong className="text-ink">{it.stockCount}개</strong></span>
                                        <span>| 목표: {it.targetStock}개</span>
                                        <span>| 실사자: {it.workerName}</span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {activeTab === 'ORDER' && (
        <>
          {(() => {
            const activeWhAlerts = storeOps.warehouseAlerts.filter((a) => !a.resolvedAt);
            const matched = activeWhAlerts.filter((al) =>
              allItemsToOrder.some(
                (it) =>
                  (al.barcode && it.barcode === al.barcode) ||
                  it.productName.toLowerCase().includes(al.productName.toLowerCase())
              )
            );
            if (matched.length === 0) return null;
            return (
              <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs space-y-0.5">
                    <p className="font-extrabold text-amber-950">
                      ⚠️ 창고 주의 재고와 겹치는 발주 품목이 {matched.length}건 있습니다! (중복 발주 주의)
                    </p>
                    <p className="text-amber-800">
                      {matched.map((m) => m.productName).join(', ')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('STORE_OPS')}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0"
                >
                  창고 현황판 보기
                </button>
              </div>
            );
          })()}
        {/* 오늘 실사 세션 & 근무자 안내 배너 */}
        <div className="w-full flex flex-wrap items-center justify-between gap-3 bg-emerald-50 border border-emerald-200/80 px-4 py-3 rounded-2xl text-xs text-emerald-950 font-medium mb-6 shadow-xs">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
            <span className="font-bold text-sm">
              📅 오늘 발주 관리: {(() => { const b = getBusinessDateParts(); return `${b.year}년 ${b.month}월 ${b.day}일`; })()}
            </span>
            <span className="text-emerald-700">| 오늘 실사 근무자: <strong className="text-emerald-950 font-bold">{Array.from(new Set(audits.map(a => a.workerName).filter(Boolean))).join(', ') || '실사 대기 중'}</strong></span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {botVersionInfo.connected && botVersionInfo.version !== EXPECTED_BOT_VERSION && (
              <span className="text-amber-900 bg-amber-100 px-2.5 py-1 rounded-lg text-[11px] font-bold border border-amber-300">
                🔄 로컬 봇 재실행 권장 (구버전 실행 중)
              </span>
            )}
            <span className="text-emerald-800 bg-emerald-100 px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-emerald-200">
              🔒 당일 실사만 자동 보존 (과거 날짜 실사는 '발주 내역 및 통계' 탭에 날짜별로 안전 보관됨)
            </span>
          </div>
        </div>
  
      {/* 요약 */}
      <section className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="flex flex-wrap items-end gap-x-10 gap-y-5">
          <div>
            <p className="text-sm text-ink-faint">실사 품목</p>
            <p className="mt-1 text-[32px] leading-none font-semibold text-ink tabular">
              {audits.length}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setOnlyOrdersFilter(prev => !prev)}
            className={`text-left group transition-all p-2 -m-2 rounded-2xl ${
              onlyOrdersFilter ? 'bg-sage-100 ring-2 ring-sage shadow-sm' : 'hover:bg-sunken'
            }`}
            title="클릭 시 발주 예정 품목만 바로 필터링합니다"
          >
            <p className="text-sm text-ink-faint group-hover:text-ink-soft transition-colors flex items-center gap-1.5">
              <span>발주 예정</span>
              {onlyOrdersFilter && (
                <span className="text-[10px] bg-sage text-white px-1.5 py-0.2 rounded-full font-bold">
                  필터 ON
                </span>
              )}
            </p>
            <p className="mt-1 text-[32px] leading-none font-semibold text-sage tabular">
              {itemsToOrder.length}
            </p>
          </button>

          {coupangItems.length > 0 && (
            <div>
              <p className="text-sm text-ink-faint">📦 쿠팡 주문 필요</p>
              <p className="mt-1 text-[32px] leading-none font-semibold text-blue-500 tabular">
                {coupangItems.length}
              </p>
            </div>
          )}

          {unmappedAudits.length > 0 && (
            <button
              onClick={() => setShowUnmappedModal(true)}
              className="text-left group"
            >
              <p className="text-sm text-ink-faint group-hover:text-ink-soft transition-colors">
                이름 없는 상품
              </p>
              <p className="mt-1 text-[32px] leading-none font-semibold text-clay tabular underline decoration-clay/30 underline-offset-4">
                {unmappedAudits.length}
              </p>
            </button>
          )}

          {failures.length > 0 && (
            <button onClick={() => setShowFailureModal(true)} className="text-left group">
              <p className="text-sm text-ink-faint group-hover:text-ink-soft transition-colors">
                발주 실패
              </p>
              <p className="mt-1 text-[32px] leading-none font-semibold text-brick tabular underline decoration-brick/30 underline-offset-4">
                {failures.length}
              </p>
            </button>
          )}
        </div>

        <div className="flex items-center gap-4 text-[13px] text-ink-faint">
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-sage' : 'bg-clay'}`}
              aria-hidden
            />
            {isConnected ? '매장과 연결됨' : '연결 중'}
            {lastSyncTime && ` · ${lastSyncTime}`}
          </span>
          <button
            type="button"
            onClick={handleRefreshCloudSync}
            disabled={isRefreshingSync}
            className="inline-flex items-center gap-1.5 hover:text-ink transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingSync ? 'animate-spin' : ''}`} />
            새로고침
          </button>
        </div>
      </section>

      {/* 발주 실행 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* 유앤미 발주 섹션 */}
        {(tempFilter === "ALL" || tempFilter === "YOUNME") && (
        <section className="bg-white border border-line rounded-3xl p-6 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-lg font-bold text-sage-deep mb-2">🌿 유앤미24(상온) 발주</h3>
            <p className="text-sm text-ink-soft mb-6 break-keep">
              상온 카테고리 상품(생수·과자·라면·음료·잡화)을 유앤미24 상온 장바구니로 자동 발주합니다.
            </p>
          </div>
          <div className="flex items-center justify-between mt-auto">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5">
                <Package className="w-4 h-4 text-sage" />
                <span className="text-sm font-medium text-ink">{younmeItems.length}개 대기중</span>
              </div>
            </div>
            <button
              disabled={isYounmeOrdering || isChilledOrdering || younmeItems.length === 0 || isSpchainOrdering}
              onClick={() => handleStartOrder('YOUNME', younmeItems)}
              className="h-10 px-6 rounded-full bg-sage hover:bg-sage-deep disabled:bg-sunken disabled:text-ink-faint text-white text-sm font-medium transition-colors whitespace-nowrap"
            >
              {isYounmeOrdering ? '발주 중' : '상온 발주하기'}
            </button>
          </div>
          {younmeProgress && (
            <div className="mt-4 p-4 bg-sage-50 rounded-2xl animate-settle">
              <div className="flex justify-between items-center gap-4 text-sm mb-2">
                <span className="text-sage-deep font-medium break-keep">{younmeProgress.message}</span>
                <span className="text-sage font-bold tabular shrink-0">{younmeProgress.percent}%</span>
              </div>
              <div className="w-full h-1.5 bg-sage-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-sage transition-all duration-300 ease-out"
                  style={{ width: `${younmeProgress.percent}%` }}
                />
              </div>
            </div>
          )}
        </section>
        )}
        {(tempFilter === "ALL" || tempFilter === "CHILLED") && (
        <section className="bg-white border border-cyan-200 rounded-3xl p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="text-lg font-bold text-cyan-800">❄️ 유앤미24(저온) 발주</h3>
              {seasonCtx.badgeText && (
                <span
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                    seasonCtx.mode === 'HOLIDAY_BOOST'
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-sky-50 border-sky-200 text-sky-900'
                  }`}
                >
                  {seasonCtx.badgeText}
                </span>
              )}
            </div>
            <p className="text-sm text-ink-soft mb-6 break-keep">
              저온 냉장·냉동 상품과 오늘 삼각김밥(<strong className="text-cyan-800">{autoKimbapPlan.label}</strong>)을 유앤미24 저온 장바구니로 자동 발주합니다.
            </p>
            {seasonCtx.calendarNoticeText && (
              <div
                className={`mb-4 px-3 py-2 rounded-2xl border text-xs font-bold break-keep ${
                  seasonCtx.calendarStatus === 'EXPIRED'
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {seasonCtx.calendarNoticeText}
              </div>
            )}
          </div>
          <div className="flex items-center justify-between mt-auto">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5">
                <Package className="w-4 h-4 text-cyan-600" />
                <span className="text-sm font-medium text-ink">{chilledItems.length}개 대기중</span>
              </div>
            </div>
            <button
              disabled={isYounmeOrdering || isChilledOrdering || chilledItems.length === 0 || isSpchainOrdering}
              onClick={() => handleStartOrder('CHILLED', chilledItems)}
              className="h-10 px-6 rounded-full bg-cyan-600 hover:bg-cyan-700 disabled:bg-sunken disabled:text-ink-faint text-white text-sm font-medium transition-colors whitespace-nowrap"
            >
              {isChilledOrdering ? '발주 중' : '저온 발주하기'}
            </button>
          </div>
          {chilledProgress && (
            <div className="mt-4 p-4 bg-cyan-50 rounded-2xl animate-settle">
              <div className="flex justify-between items-center gap-4 text-sm mb-2">
                <span className="text-cyan-900 font-medium break-keep">{chilledProgress.message}</span>
                <span className="text-cyan-700 font-bold tabular shrink-0">{chilledProgress.percent}%</span>
              </div>
              <div className="w-full h-1.5 bg-cyan-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-cyan-600 transition-all duration-300 ease-out"
                  style={{ width: `${chilledProgress.percent}%` }}
                />
              </div>
            </div>
          )}
        </section>
        )}
        {(tempFilter === "ALL" || tempFilter === "SPCHAIN") && (
        <section className="bg-white border border-blue-100 rounded-3xl p-6 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-lg font-bold text-blue-700 mb-2">🍺 생필체인(주류) 발주</h3>
            <p className="text-sm text-ink-soft mb-6 break-keep">
              주류 카테고리 상품들을 생필체인 시스템을 통해 박스 단위로 자동 발주합니다.
            </p>
          </div>
          <div className="flex items-center justify-between mt-auto">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5">
                <Package className="w-4 h-4 text-blue-600" />
                <span className="text-sm font-medium text-ink">{spchainItems.length}개 대기중</span>
              </div>
            </div>
            <button
              disabled={isSpchainOrdering || spchainItems.length === 0 || isYounmeOrdering || isChilledOrdering}
              onClick={() => handleStartOrder('SPCHAIN', spchainItems)}
              className="h-10 px-6 rounded-full bg-blue-600 hover:bg-blue-700 disabled:bg-sunken disabled:text-ink-faint text-white text-sm font-medium transition-colors"
            >
              {isSpchainOrdering ? '발주 중' : '발주하기'}
            </button>
          </div>
          {spchainProgress && (
            <div className="mt-4 p-4 bg-blue-50 rounded-2xl animate-settle">
              <div className="flex justify-between items-center gap-4 text-sm mb-2">
                <span className="text-blue-800 font-medium break-keep">{spchainProgress.message}</span>
                <span className="text-blue-600 font-bold tabular shrink-0">{spchainProgress.percent}%</span>
              </div>
              <div className="w-full h-1.5 bg-blue-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-300 ease-out"
                  style={{ width: `${spchainProgress.percent}%` }}
                />
              </div>
            </div>
          )}
        </section>
        )}
      </div>

      {/* 이번 주 월·목 정기체크 교차검증 현황 카드 (생수 즉시발주 + 팬티·삼선슬리퍼 교차검증) */}
      {(tempFilter === 'ALL' || tempFilter === 'YOUNME') && currentWeekMonThu && monThuCrossResult && (
        <section className="mt-4 bg-white border border-emerald-200 rounded-3xl p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-extrabold text-emerald-900">
                📋 이번 주 월·목 정기체크 현황 (생수 즉시발주 · 팬티·슬리퍼 교차검증)
              </h3>
              <p className="text-xs text-ink-soft mt-0.5">
                월요일 1차:{' '}
                {currentWeekMonThu.monday ? (
                  <strong className="text-emerald-800">
                    ✅ {currentWeekMonThu.monday.workerName} ({currentWeekMonThu.monday.submittedAt})
                  </strong>
                ) : (
                  <span className="text-ink-faint">미입력</span>
                )}{' '}
                · 목요일 2차:{' '}
                {currentWeekMonThu.thursday ? (
                  <strong className="text-emerald-800">
                    ✅ {currentWeekMonThu.thursday.workerName} ({currentWeekMonThu.thursday.submittedAt})
                  </strong>
                ) : (
                  <span className="text-ink-faint">대기 중</span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              {monThuCrossResult.hasMonday && monThuCrossResult.hasThursday && (
                <>
                  <span className="px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                    🔴 팬티·슬리퍼 일치 {monThuCrossResult.confirmedOrders.length}건
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                    ⚠️ 불일치 보류 {monThuCrossResult.mismatchShortages.length}건
                  </span>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowMonThuDetail((v) => !v)}
                className="px-3 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-colors"
              >
                {showMonThuDetail ? '입력 수치 접기 ▲' : '월·목 입력 수치 전체 보기 ▼'}
              </button>
            </div>
          </div>

          {showMonThuDetail && (
            <div className="bg-sunken/50 border border-line rounded-2xl p-3.5 space-y-3 text-xs">
              {MON_THU_GROUPS.map((g) => {
                const items = MON_THU_CHECK_ITEMS.filter((it) => it.group === g.id);
                return (
                  <div key={g.id} className="space-y-1">
                    <p className="font-extrabold text-ink">{g.title}</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-1.5">
                      {items.map((it) => {
                        const monV = currentWeekMonThu.monday?.counts?.[it.barcode];
                        const thuV = currentWeekMonThu.thursday?.counts?.[it.barcode];
                        return (
                          <div
                            key={it.barcode}
                            className="px-2.5 py-1.5 rounded-xl bg-white border border-line flex items-center justify-between gap-1 tabular"
                          >
                            <span className="font-semibold text-ink truncate">{it.label}</span>
                            <span className="text-[11px] text-ink-soft shrink-0">
                              월:{monV ?? '-'} / 목:{thuV ?? '-'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {monThuCrossResult.mismatchShortages.length > 0 && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-3.5 space-y-2">
              <p className="text-xs font-extrabold text-amber-900">
                ⚠️ 팬티·슬리퍼 월·목 수량 불일치 보류 품목 (자동 발주 제외 — 확인 후 필요 시 발주표에 추가)
              </p>
              <div className="divide-y divide-amber-200/70">
                {monThuCrossResult.mismatchShortages.map((row) => {
                  const alreadyInAudits = audits.some((a) => a.barcode === row.item.barcode);
                  return (
                    <div
                      key={row.item.barcode}
                      className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-ink">{row.item.fullName}</span>
                        <span className="ml-2 text-amber-900 tabular">
                          월 <strong>{row.monCount}</strong> → 목 <strong>{row.thuCount}</strong> (목표 {row.item.targetCount}
                          {row.item.unitLabel})
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={alreadyInAudits || row.orderQty <= 0}
                        onClick={() => handleAddMonThuMismatchToOrder(row)}
                        className="px-3 py-1 rounded-full text-[11px] font-extrabold bg-amber-600 hover:bg-amber-700 disabled:bg-sunken disabled:text-ink-faint text-white transition-colors shrink-0"
                      >
                        {alreadyInAudits
                          ? '발주표 포함됨'
                          : row.orderQty > 0
                            ? `+ 발주표 추가 (${row.orderQty}개)`
                            : '목요일 충분'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}
      
      {/* 액션 버튼 그룹 */}
      <div className="flex flex-wrap items-center gap-2 mt-4">
        <button
          onClick={() => setShowStockSetupModal(true)}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-full text-sm font-medium text-ink-soft hover:text-ink hover:bg-sunken transition-colors bg-white border border-line"
        >
          <Package className="w-4 h-4" />
          목표 재고
          <span className="text-ink-faint tabular">{products.length}</span>
        </button>

        <button
          onClick={() => {
            setAliasTargetBarcode('');
            setShowAliasModal(true);
          }}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-full text-sm font-medium text-ink-soft hover:text-ink hover:bg-sunken transition-colors bg-white border border-line"
        >
          <ArrowRightLeft className="w-4 h-4" />
          대체 바코드
          <span className="text-ink-faint tabular">{aliases.length}</span>
        </button>

        <label className="inline-flex items-center gap-2 h-10 px-4 rounded-full text-sm font-medium text-ink-soft hover:text-ink hover:bg-sunken cursor-pointer transition-colors bg-white border border-line">
          <FileSpreadsheet className="w-4 h-4" />
          엑셀 불러오기
          <input
            type="file"
            accept=".xls,.xlsx,.csv"
            onChange={handleExcelUpload}
            className="hidden"
          />
        </label>

        <button
          type="button"
          onClick={handleManualSiteVerify}
          disabled={isVerifyingSiteOrders}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-full text-sm font-medium text-cyan-800 bg-cyan-50 hover:bg-cyan-100 border border-cyan-200 transition-colors disabled:opacity-50"
          title="유앤미(상온·저온)·생필체인(주류) 실제 사이트 주문 내역과 대조하여 누락 여부를 디스코드로 공유합니다."
        >
          <RefreshCw className={`w-4 h-4 ${isVerifyingSiteOrders ? 'animate-spin' : ''}`} />
          {isVerifyingSiteOrders ? '실제 사이트 교차검증 중...' : '🔍 실제 사이트 교차검증'}
        </button>
      </div>

      {/* 목록 */}
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 text-sm">
            {(
              [
                ['ALL', '전체'],
                ['YOUNME', '🌿 유앤미(상온)'],
                ['CHILLED', '❄️ 유앤미(저온)'],
                ['SPCHAIN', '🍺 생필체인(주류)'],
                ['COUPANG', '📦 쿠팡(수동)'],
                
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTempFilter(key)}
                className={`h-9 px-3.5 rounded-full font-medium whitespace-nowrap shrink-0 transition-colors ${
                  tempFilter === key
                    ? 'bg-ink text-white'
                    : 'text-ink-soft hover:bg-sunken'
                }`}
              >
                {label}
              </button>
            ))}
            
          {onlyOrdersFilter && (
              <button
                type="button"
                onClick={() => setOnlyOrdersFilter(false)}
                className="h-9 px-3.5 rounded-full font-medium text-xs text-sage-800 bg-sage-100 hover:bg-sage-200 transition-colors flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
                title="전체 실사 목록으로 돌아가기"
              >
                <span>🛒 발주 예정만 보는 중</span>
                <span className="font-bold ml-1">✕</span>
              </button>
            )}
            {audits.length === 0 && (
            <button
              onClick={handleRestoreAudits}
              className="h-9 px-3.5 rounded-full font-medium text-red-600 bg-red-100 hover:bg-red-200 transition-colors flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              🚨 삭제/발주 데이터 복구하기
            </button>
          )}
          {audits.length > 0 && (
            <>
              <button
                onClick={handleRestoreAudits}
                className="h-9 px-3.5 rounded-full font-medium text-amber-700 bg-amber-100/70 hover:bg-amber-200/80 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
                title="직전 발주 품목 또는 실수로 지운 실사 목록 복구"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                데이터 복구
              </button>
              <button
                onClick={handleClearAllAudits}
                className="h-9 px-3.5 rounded-full font-medium text-ink-faint hover:text-brick hover:bg-brick-soft transition-colors whitespace-nowrap shrink-0"
              >
                목록 비우기
              </button>
            </>
          )}
            {/* Worker Management Button */}
            <button
              onClick={() => setShowWorkerModal(true)}
              className="h-9 px-3.5 rounded-full font-medium text-white bg-blue-500 hover:bg-blue-600 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Users className="w-4 h-4 shrink-0" />
              👥 근무자 관리
            </button>
          </div>


          <div className="flex flex-col gap-2 w-full md:w-72">
            <div className="relative w-full">
            <Search className="w-4 h-4 text-ink-faint absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="상품명 또는 바코드"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="상품 검색"
              className="w-full h-10 pl-10 pr-4 rounded-full bg-surface border border-line text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:border-sage-300 transition-colors"
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            {sortColumn !== 'none' && (
              <button
                type="button"
                onClick={() => setSortColumn('none')}
                className="px-2 py-1 text-xs text-ink-faint hover:text-ink underline transition-colors"
              >
                정렬 초기화
              </button>
            )}
            <label className="flex items-center gap-2 text-[13px] text-ink font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={sortUnmodifiedFirst}
                onChange={(e) => {
                  setSortUnmodifiedFirst(e.target.checked);
                  if (!e.target.checked) setSessionEdited(new Set());
                }}
                className="w-4 h-4 text-sage-600 rounded border-line focus:ring-sage-500"
              />
              💡 수정 안 된 상품 위로 올리기
            </label>
          </div>
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <p className="py-16 text-center text-sm text-ink-faint">
            {combinedOrderItems.length === 0
              ? '매장에서 스캔한 재고가 아직 없습니다'
              : '검색 결과가 없습니다'}
          </p>
        ) : (
          <div className="bg-surface border border-line rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-[13px] text-ink-faint border-b border-line">
                    <th className="font-medium px-5 py-3">상품</th>
                    <th
                      onClick={() => handleToggleSort('currentStock')}
                      className="font-medium px-3 py-3 text-right whitespace-nowrap cursor-pointer hover:bg-canvas transition-colors select-none group"
                      title="클릭하여 재고 수량 내림차순/오름차순 정렬"
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>재고</span>
                        {sortColumn === 'currentStock' ? (
                          <span className="text-sage-600 font-bold">{sortOrder === 'desc' ? '▼' : '▲'}</span>
                        ) : (
                          <span className="text-ink-faint opacity-40 group-hover:opacity-100 text-xs">↕</span>
                        )}
                      </div>
                    </th>
                    <th
                      onClick={() => handleToggleSort('targetStock')}
                      className="font-medium px-3 py-3 text-center whitespace-nowrap cursor-pointer hover:bg-canvas transition-colors select-none group"
                      title="클릭하여 목표 수량 내림차순/오름차순 정렬"
                    >
                      <div className="inline-flex items-center gap-1 justify-center">
                        <span>목표</span>
                        {sortColumn === 'targetStock' ? (
                          <span className="text-sage-600 font-bold">{sortOrder === 'desc' ? '▼' : '▲'}</span>
                        ) : (
                          <span className="text-ink-faint opacity-40 group-hover:opacity-100 text-xs">↕</span>
                        )}
                      </div>
                    </th>
                    <th
                      onClick={() => handleToggleSort('minOrderQty')}
                      className="font-medium px-3 py-3 text-center whitespace-nowrap cursor-pointer hover:bg-canvas transition-colors select-none group"
                      title="클릭하여 발주 단위 내림차순/오름차순 정렬"
                    >
                      <div className="inline-flex items-center gap-1 justify-center">
                        <span>발주단위</span>
                        {sortColumn === 'minOrderQty' ? (
                          <span className="text-sage-600 font-bold">{sortOrder === 'desc' ? '▼' : '▲'}</span>
                        ) : (
                          <span className="text-ink-faint opacity-40 group-hover:opacity-100 text-xs">↕</span>
                        )}
                      </div>
                    </th>
                    <th
                      onClick={() => handleToggleSort('recommendedQty')}
                      className="font-medium px-3 py-3 text-right whitespace-nowrap cursor-pointer hover:bg-canvas transition-colors select-none group"
                      title="클릭하여 추천 수량 내림차순/오름차순 정렬"
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>추천</span>
                        {sortColumn === 'recommendedQty' ? (
                          <span className="text-sage-600 font-bold">{sortOrder === 'desc' ? '▼' : '▲'}</span>
                        ) : (
                          <span className="text-ink-faint opacity-40 group-hover:opacity-100 text-xs">↕</span>
                        )}
                      </div>
                    </th>
                    <th
                      onClick={() => handleToggleSort('finalOrderQty')}
                      className="font-medium px-3 py-3 text-center whitespace-nowrap cursor-pointer hover:bg-canvas transition-colors select-none group"
                      title="클릭하여 발주 수량 내림차순/오름차순 정렬"
                    >
                      <div className="inline-flex items-center gap-1 justify-center">
                        <span>발주 수량</span>
                        {sortColumn === 'finalOrderQty' ? (
                          <span className="text-sage-600 font-bold">{sortOrder === 'desc' ? '▼' : '▲'}</span>
                        ) : (
                          <span className="text-ink-faint opacity-40 group-hover:opacity-100 text-xs">↕</span>
                        )}
                      </div>
                    </th>
                    <th className="px-3 py-3">
                      <span className="sr-only">제외</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredItems.map((item) => {
                    const audit = audits.find((a) => a.barcode === item.barcode);
                    const { product: matchedProd } = storageService.findProduct(item.barcode);
                    const isUnregistered =
                      (!matchedProd || !matchedProd.name || matchedProd.name === '미등록 상품') &&
                      (item.productName === '미등록 상품' || !item.productName);

                    return (
                      <tr key={item.barcode} className="hover:bg-canvas/60 transition-colors">
                        {/* 상품 */}
                        <td className="px-5 py-3 max-w-md">
                          {editingBarcode === item.barcode ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveName(item.barcode);
                                  if (e.key === 'Escape') setEditingBarcode(null);
                                }}
                                placeholder="상품명"
                                autoFocus
                                className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-canvas border border-sage-300 text-sm text-ink focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveName(item.barcode)}
                                className="h-9 px-3 rounded-lg bg-sage hover:bg-sage-deep text-white text-[13px] font-medium shrink-0 transition-colors"
                              >
                                저장
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingBarcode(null)}
                                className="h-9 px-2 text-[13px] text-ink-faint hover:text-ink shrink-0 transition-colors"
                              >
                                취소
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2.5 group">
                              {(audit?.photoUrls?.length ? audit.photoUrls : audit?.photoUrl ? [audit.photoUrl] : []).map((p, i) => (
                                <button
                                  type="button"
                                  key={i}
                                  onClick={() => setPreviewPhotoUrl(p)}
                                  className="w-9 h-9 rounded-lg overflow-hidden border border-line shrink-0"
                                  aria-label="촬영한 사진 보기"
                                >
                                  <img
                                    src={p}
                                    alt=""
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              ))}

                              <span className="min-w-0">
                                {/* 1. 제품명 */}
                                <span
                                  className={`block leading-snug break-keep ${
                                    isUnregistered ? 'text-clay' : 'text-ink'
                                  }`}
                                >
                                  {item.productName}
                                </span>
                                {/* 2. 바코드 */}
                                <span className="block mt-0.5 text-[13px] text-ink-faint tabular">
                                  {item.barcode}
                                  {item.usingAliasBarcode && ` → ${item.usingAliasBarcode}`}
                                </span>
                                {/* 3. 이후 발주자(근무자) 정보 및 검수 상태 등 */}
                                {(() => {
                                  const masterProduct = products.find(p => p.barcode === item.barcode);
                                  return (
                                    <span className="flex flex-wrap items-center gap-2 mt-1">
                                      {item.workerName && (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-blue-50 text-blue-700 align-middle whitespace-nowrap">
                                          👤 {item.workerName} {item.updatedAt ? `(${item.updatedAt.replace(/:d{2}$/, '')})` : ''}
                                        </span>
                                      )}
                                      {masterProduct?.reviewStatus === 'APPROPRIATE' ? (
                                        <span className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded font-medium flex items-center gap-1 shadow-sm">
                                          ✅ 적절함 확인: {masterProduct.reviewedAt || masterProduct.updatedAt}
                                        </span>
                                      ) : (masterProduct?.reviewStatus === 'MODIFIED' || masterProduct?.updatedAt) ? (
                                        <span className="text-[11px] text-sage-700 bg-sage-50 border border-sage-200 px-1.5 py-0.5 rounded font-medium flex items-center gap-1 shadow-sm">
                                          ✏️ 수정됨: {masterProduct.updatedAt}
                                        </span>
                                      ) : (
                                        <div className="inline-flex items-center gap-1.5">
                                          <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-medium">
                                            ⚠️ 미확인
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => handleMarkReviewed(item.barcode)}
                                            className="text-[11px] text-white bg-sage hover:bg-sage-deep px-2 py-0.5 rounded font-medium transition-colors shadow-sm"
                                            title="이 상품의 현재 목표재고 및 발주단위를 영구 승인합니다."
                                          >
                                            ✅ 현재 값 적절함
                                          </button>
                                        </div>
                                      )}
                                      {masterProduct?.lastOrderDate && (
                                        <span className="text-[11px] text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded font-medium">
                                          📦 마지막 발주: {masterProduct.lastOrderDate}
                                        </span>
                                      )}
                                      {item.isDPlus1 && (
                                        <span
                                          className={`text-[11px] px-1.5 py-0.5 rounded font-bold border ${
                                            item.isDPlus1OrderedYesterday
                                              ? 'bg-rose-50 text-rose-700 border-rose-300'
                                              : 'bg-purple-50 text-purple-700 border-purple-200'
                                          }`}
                                        >
                                          {item.isDPlus1OrderedYesterday
                                            ? '🚫 D+1 전날발주 완료 (오늘 발주 자동 제외)'
                                            : '⏳ D+1 익일배송 상품'}
                                        </span>
                                      )}
                                    </span>
                                  );
                                })()}
                                {(item.productName.includes('쿠팡]') || item.productName.startsWith('CP]')) && (() => {
                                  const isChecking = coupangCheckingBarcode === item.barcode;
                                  const cartResult = coupangCartDone[item.barcode];
                                  const currentCost = item.cost || 0;
                                  return (
                                    <span className="inline-flex flex-wrap items-center gap-1.5 mt-1">
                                      <button
                                        type="button"
                                        disabled={Boolean(coupangCheckingBarcode)}
                                        onClick={() => handleCoupangSmartLink(item)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 transition-colors disabled:opacity-50"
                                        title="우리 입고가(+3% 허용, 배송비 포함 실입고가) 이하이면 자동 장바구니 담기, 초과 시 결재 요청"
                                      >
                                        {isChecking ? (
                                          <>
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                            쿠팡 가격 확인 중...
                                          </>
                                        ) : (
                                          <>
                                            <ShoppingCart className="w-3 h-3" />
                                            쿠팡 구매 링크
                                          </>
                                        )}
                                      </button>
                                      <span
                                        className={`text-[10px] px-1.5 py-0.5 rounded font-medium tabular ${
                                          currentCost > 0
                                            ? 'bg-stone-100 text-stone-600'
                                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                                        }`}
                                      >
                                        {currentCost > 0
                                          ? `입고가 ${currentCost.toLocaleString()}원`
                                          : '입고가 미등록'}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => openDirectCoupangSearch(item.productName)}
                                        title="자동 비교 없이 쿠팡 검색창만 새 탭 열기"
                                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] text-ink-faint hover:text-ink hover:bg-sunken transition-colors"
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                        직접열기
                                      </button>
                                      {cartResult && (
                                        <a
                                          href={cartResult.cartUrl || 'https://cart.coupang.com/cartView.pang'}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                                        >
                                          ✅ 장바구니 담김 ({cartResult.unitCost.toLocaleString()}원/개 · {cartResult.packQty}세트)
                                        </a>
                                      )}
                                    </span>
                                  );
                                })()}
                              </span>

                              <button
                                type="button"
                                onClick={() =>
                                  handleStartEditName(item.barcode, item.productName)
                                }
                                aria-label="상품명 수정"
                                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-all ${
                                  isUnregistered
                                    ? 'text-clay hover:bg-clay-soft'
                                    : 'text-ink-faint hover:text-ink hover:bg-sunken opacity-0 group-hover:opacity-100 focus:opacity-100'
                                }`}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>

                        {/* 재고 */}
                        <td className="px-3 py-3 text-right text-ink tabular whitespace-nowrap">
                          {item.currentStock}
                        </td>

                        {/* 목표 재고 */}
                        <td className="px-3 py-3 text-center">
                          <input
                            type="number"
                            min="0"
                            value={item.targetStock}
                            onChange={(e) =>
                              handleTargetStockChange(
                                item.barcode,
                                parseInt(e.target.value) || 0
                              )
                            }
                            aria-label="목표 재고"
                            className="w-14 h-9 text-center rounded-lg bg-canvas border border-line text-ink tabular focus:outline-none focus:border-sage-300 transition-colors"
                          />
                        </td>

                        {/* 최소 발주단위 */}
                        <td className="px-3 py-3 text-center">
                          <input
                            type="number"
                            min="1"
                            value={item.minOrderQty}
                            onChange={(e) =>
                              handleMinOrderQtyChange(
                                item.barcode,
                                parseInt(e.target.value) || 1
                              )
                            }
                            aria-label="최소 발주단위"
                            className="w-14 h-9 text-center rounded-lg bg-canvas border border-line text-ink tabular focus:outline-none focus:border-sage-300 transition-colors"
                          />
                        </td>

                        {/* 추천 */}
                        <td className="px-3 py-3 text-right tabular whitespace-nowrap">
                          <span className={item.recommendedQty > 0 ? 'text-ink' : 'text-ink-faint'}>
                            {item.recommendedQty}
                          </span>
                        </td>

                        {/* 발주 수량 */}
                        <td className="px-3 py-3">
                          <div className="flex flex-col items-center gap-1.5">
                            <div className="inline-flex items-center rounded-full border border-line overflow-hidden">
                              <button
                                type="button"
                                onClick={() =>
                                  handleStepQty(
                                    item.barcode,
                                    item.finalOrderQty,
                                    item.minOrderQty,
                                    -1
                                  )
                                }
                                disabled={item.finalOrderQty <= 0}
                                aria-label={`${item.minOrderQty}개 감소`}
                                className="w-9 h-9 text-ink-soft hover:bg-sunken disabled:text-ink-faint disabled:hover:bg-transparent transition-colors"
                              >
                                −
                              </button>
                              <input
                                type="number"
                                min="0"
                                step={item.minOrderQty}
                                value={item.finalOrderQty}
                                onChange={(e) =>
                                  handleQuantityChange(
                                    item.barcode,
                                    parseInt(e.target.value) || 0
                                  )
                                }
                                aria-label="발주 수량"
                                className={`w-14 h-9 text-center bg-transparent tabular focus:outline-none ${
                                  item.finalOrderQty > 0 ? 'text-ink font-medium' : 'text-ink-faint'
                                }`}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleStepQty(
                                    item.barcode,
                                    item.finalOrderQty,
                                    item.minOrderQty,
                                    1
                                  )
                                }
                                aria-label={`${item.minOrderQty}개 증가`}
                                className="w-9 h-9 text-ink-soft hover:bg-sunken transition-colors"
                              >
                                +
                              </button>
                            </div>

                            {item.isBelowMinQty && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleSnapToMultiple(
                                    item.barcode,
                                    item.finalOrderQty,
                                    item.minOrderQty
                                  )
                                }
                                className="inline-flex items-center gap-1 text-[13px] text-clay hover:underline whitespace-nowrap"
                              >
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                {item.minOrderQty}개 단위로 맞추기
                              </button>
                            )}
                          </div>
                        </td>

                        {/* 제외 */}
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() => handleRemoveFromOrder(item.barcode)}
                            aria-label={`${item.productName} 발주 목록에서 제외`}
                            className="w-9 h-9 rounded-full text-ink-faint hover:text-brick hover:bg-brick-soft flex items-center justify-center transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {showUnmappedModal && (
        <UnmappedGallery
          unmappedAudits={unmappedAudits}
          onProductMapped={() => { cloudSyncService.broadcastProductsUpdate('ADMIN'); loadData(); }}
          onClose={() => setShowUnmappedModal(false)}
        />
      )}

      {showAliasModal && (
        <BarcodeAliasModal
          initialOldBarcode={aliasTargetBarcode}
          onClose={() => setShowAliasModal(false)}
          />
      )}

      {showFailureModal && (
        <OrderFailureModal
          failures={failures}
          onUpdate={loadData}
          onClose={() => setShowFailureModal(false)}
          onOpenAliasModal={(code) => {
            setShowFailureModal(false);
            setAliasTargetBarcode(code);
            setShowAliasModal(true);
          }}
        />
      )}

      {showStockSetupModal && (
        <ProductStockSetupModal
          onClose={() => setShowStockSetupModal(false)}
          onUpdated={(changed) => { cloudSyncService.broadcastProductsUpdate('ADMIN', changed); loadData(); }}
        />
      )}

      {/* 사진 크게 보기 */}
      {previewPhotoUrl && (
        <div
          className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-[2px] flex items-center justify-center p-5"
          onClick={() => setPreviewPhotoUrl(null)}
        >
          <div
            className="bg-surface rounded-2xl max-w-sm w-full overflow-hidden shadow-xl animate-settle"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 h-14 flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-2 text-sm text-ink-soft">
                <ImageIcon className="w-4 h-4 text-ink-faint" />
                촬영한 사진
              </span>
              <button
                type="button"
                onClick={() => setPreviewPhotoUrl(null)}
                aria-label="닫기"
                className="w-9 h-9 -mr-2 rounded-full text-ink-faint hover:text-ink hover:bg-sunken flex items-center justify-center transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <img
              src={previewPhotoUrl}
              alt="촬영한 상품 사진"
              className="w-full max-h-96 object-contain bg-sunken"
            />
          </div>
        </div>
      )}
          
      {/* Worker Modal */}
      {showWorkerModal && (
        <div className="fixed inset-0 bg-ink/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-xl font-bold flex items-center gap-2">
                <Users className="w-6 h-6 text-blue-500" />
                근무자 관리 (전화번호 뒷자리)
              </h3>
              <button onClick={() => setShowWorkerModal(false)} className="p-2 hover:bg-sunken rounded-xl text-ink-faint">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="flex gap-2 mb-6">
              <input
                type="text"
                placeholder="이름 (예: 김알바)"
                className="flex-1 min-w-0 h-12 px-4 rounded-xl border border-line bg-sunken focus:bg-white transition-colors"
                value={newWorkerName}
                onChange={e => setNewWorkerName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && newWorkerName && newWorkerId.length === 4) {
                    e.preventDefault();
                    addWorker();
                  }
                }}
              />
              <input
                type="text"
                inputMode="numeric"
                placeholder="번호 4자리"
                maxLength={4}
                className="w-28 shrink-0 h-12 px-4 rounded-xl border border-line bg-sunken focus:bg-white text-center font-mono transition-colors"
                value={newWorkerId}
                onChange={e => {
                  const cleaned = e.target.value.replace(/[^0-9]/g, '');
                  setNewWorkerId(cleaned.length > 4 ? cleaned.slice(-4) : cleaned);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter' && newWorkerName && newWorkerId.length === 4) {
                    e.preventDefault();
                    addWorker();
                  }
                }}
              />
              <button
                onClick={addWorker}
                disabled={!newWorkerName || newWorkerId.length < 4}
                className="px-4 h-12 bg-blue-500 text-white rounded-xl font-bold disabled:opacity-50 shrink-0"
              >
                추가
              </button>
            </div>

            <div className="flex-1 overflow-y-auto min-h-[200px]">
              {workers.length === 0 ? (
                <div className="h-full flex items-center justify-center text-ink-faint">
                  등록된 근무자가 없습니다
                </div>
              ) : (
                <ul className="space-y-2">
                  {workers.map(w => (
                    <li key={w.id} className="flex items-center justify-between p-4 bg-sunken rounded-xl">
                      <div>
                        <p className="font-bold">{w.name}</p>
                        <p className="text-sm text-ink-soft mt-1">전화번호 뒷자리: {w.id}</p>
                      </div>
                      <button
                        onClick={() => removeWorker(w.id)}
                        className="p-2 text-clay hover:bg-white rounded-lg transition-colors"
                      >
                        삭제
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      <RestoreAuditModal
        isOpen={showRestoreModal}
        onClose={() => setShowRestoreModal(false)}
        onRestored={(count, sourceName) => {
          const updated = storageService.getAudits();
          setAudits(updated);
          cloudSyncService.broadcastAudits(updated, 'ADMIN');
          loadData();
          alert(`🎉 총 ${count}건 (${sourceName})이 실사 목록으로 성공적으로 복구되었습니다!`);
        }}
      />

      <CoupangApprovalModal
        isOpen={Boolean(coupangApprovalState)}
        data={coupangApprovalState?.data || null}
        orderQty={coupangApprovalState?.item.finalOrderQty || coupangApprovalState?.item.minOrderQty || 1}
        isSubmitting={coupangApprovalSubmitting}
        onClose={() => {
          if (!coupangApprovalSubmitting) setCoupangApprovalState(null);
        }}
        onApprove={handleCoupangApprovalConfirm}
        onOpenDirectSearch={(url) => {
          openDirectCoupangSearch(url);
          setCoupangApprovalState(null);
        }}
      />

      {showDiscordImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/40 backdrop-blur-sm animate-fade-in">
          <div className="bg-canvas border border-ink/10 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col">
            <div className="p-4 border-b border-ink/5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-indigo-600" />
                <h3 className="font-bold text-ink">디스코드 발주 내역으로 즉시 복원</h3>
              </div>
              <button onClick={() => setShowDiscordImportModal(false)} className="p-1 hover:bg-ink/5 rounded-lg text-ink-faint">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-sm text-ink-muted">
                디스코드 채널에 올라온 발주 알림 텍스트(📦 ...)를 복사하여 아래에 붙여넣으시면, 사이트 실사 목록에 누락 없이 즉시 자동 복원 및 동기화됩니다.
              </p>
              <textarea
                value={discordImportText}
                onChange={(e) => setDiscordImportText(e.target.value)}
                placeholder="예시:
📦 사조]로하이팝콘버터맛90g, 8802010119008, 재고: 2개
📦 코카]코카콜라캔250ml, 8801094013004, 재고: 5개..."
                rows={8}
                className="w-full p-3 rounded-xl border border-ink/10 bg-canvas text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="p-4 border-t border-ink/5 flex items-center justify-end gap-2 bg-canvas-subtle">
              <button
                onClick={() => setShowDiscordImportModal(false)}
                className="px-4 py-2 rounded-xl text-sm font-medium text-ink-muted hover:bg-ink/5"
              >
                취소
              </button>
              <button
                onClick={handleImportFromDiscord}
                className="px-4 py-2 rounded-xl text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 transition-colors shadow-sm"
              >
                복원 및 사이트 동기화
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}
</div>
  );
};
