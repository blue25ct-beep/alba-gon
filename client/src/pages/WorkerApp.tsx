import React, { useState, useEffect } from 'react';
import { BarcodeScanner } from '../components/BarcodeScanner';
import { QuantityModal } from '../components/QuantityModal';
import { PhotoCaptureModal } from '../components/PhotoCaptureModal';
import { AmbientQuickSearch } from '../components/AmbientQuickSearch';
import { ProductThumbnail } from '../components/ProductThumbnail';
import { MonThuCheckPanel, clearMonThuDraft } from '../components/MonThuCheckPanel';
import {
  MON_THU_CHECK_ITEMS,
  MON_THU_GROUPS,
  MonThuCheckState,
  evaluateImmediateWaterOrders,
  evaluateMonThuCrossCheck,
  getWeekMondayKey,
  readLocalMonThuState,
  resolveMonThuTargetCount,
} from '../data/monThuCheckConfig';
import { ChilledChecklistPanel, clearChilledDraftStorage, DEFAULT_CHILLED_CHECKLIST_BARCODES, DEFAULT_CHILLED_CHECKLIST_ENTRIES, CHILLED_ZONE_FLOW } from '../components/ChilledChecklistPanel';
import { LiquorChecklistPanel, clearLiquorDraftStorage, DEFAULT_LIQUOR_CHECKLIST_BARCODES, DEFAULT_LIQUOR_CHECKLIST_ENTRIES } from '../components/LiquorChecklistPanel';
import { AuditItem, Product } from '../types';
import { storageService, ORDER_SUBSTITUTE_RULES } from '../services/storage';
import { cloudSyncService, SyncStatus } from '../services/cloudSyncService';
import { Trash2, Camera, RefreshCw, Check, Lock, Send, Clock, X, Search, ClipboardCheck, Thermometer, Package, BookOpen, Sun, Moon } from 'lucide-react';
import { ShiftAttendancePanel } from '../components/ShiftAttendancePanel';
import { TemperatureCheckPanel } from '../components/TemperatureCheckPanel';
import { WarehouseMonitorPanel } from '../components/WarehouseMonitorPanel';
import { ManualModal } from '../components/ManualModal';
import { StoreOpsState, readStoreOpsState } from '../services/storeOpsStorage';
import { getKstDateKey } from '../utils/discordFormat';
import { soundManager } from '../services/sound';
import {
  formatSearchableProductName,
  formatKstDateTime,
  sendDiscordChunked,
  buildCoupangNotice,
} from '../utils/discordFormat';
import { cleanWorkerProductName } from '../utils/productNameFormat';
import { getBusinessDateKey, getBusinessDayOfWeek } from '../utils/businessDay';
import { getSeasonOrderContext } from '../utils/seasonCalendar';
import { isBundleWaterBarcode } from '../utils/stockBuckets';

const CHILLED_START_MIN = 22 * 60;      // 오후 10:00 (KST)
const CHILLED_END_MIN = 1 * 60;         // 오전 01:00 (KST)

function isChilledCheckWindowOpen(nowMs: number = Date.now()): boolean {
  const kst = new Date(nowMs + 9 * 60 * 60 * 1000);
  const mins = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  return mins >= CHILLED_START_MIN || mins < CHILLED_END_MIN;
}

function formatKstTime(nowMs: number = Date.now()): string {
  const kst = new Date(nowMs + 9 * 60 * 60 * 1000);
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mm = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const WorkerApp: React.FC<{ selectedCategory?: 'YOUNME' | 'CHILLED' | 'SPCHAIN' | null; onCategoryChange?: (c: 'YOUNME' | 'CHILLED' | 'SPCHAIN' | null) => void; onThemeChange?: (theme: 'sage' | 'blue' | 'neutral') => void; onTitleChange?: (title: string) => void; onSwitchMode?: (mode: 'WORKER' | 'ADMIN') => void }> = ({ selectedCategory, onCategoryChange, onThemeChange, onTitleChange, onSwitchMode }) => {
  const [audits, setAudits] = useState<AuditItem[]>(() => storageService.getAudits());
  const [activeBarcode, setActiveBarcode] = useState<string | null>(null);
  const [detectedProduct, setDetectedProduct] = useState<Product | undefined>(undefined);
  const [pendingPhotos, setPendingPhotos] = useState<string[]>([]);
  const [step, setStep] = useState<'IDLE' | 'QUANTITY' | 'PHOTO'>('IDLE');
  const [workerName, setWorkerName] = useState('주간알바');
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [loginError, setLoginError] = useState('');
  const initialWorkers = storageService.getSettings().workers || [];
  const [authList, setAuthList] = useState<any[]>(initialWorkers);
  const [requireAuth, setRequireAuth] = useState(initialWorkers.length > 0);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('DISCONNECTED');
  const [lastSyncTime, setLastSyncTime] = useState<string>('');
  const [isSending, setIsSending] = useState(false);
  const [sendSuccessMsg, setSendSuccessMsg] = useState(false);
  const [lastScanTime, setLastScanTime] = useState<number | null>(null);
  const [isCheckFinished, setIsCheckFinished] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<{ text: string; sub?: string } | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [chilledAdminBypass, setChilledAdminBypass] = useState<boolean>(false);
  const [showChilledLockModal, setShowChilledLockModal] = useState<boolean>(false);
  const [chilledUnlockPin, setChilledUnlockPin] = useState<string>('');
  const [chilledUnlockError, setChilledUnlockError] = useState<string>('');
  const [products, setProducts] = useState<Product[]>(() => storageService.getProducts());
  const [showChilledScanner, setShowChilledScanner] = useState<boolean>(false);
  const [showLiquorScanner, setShowLiquorScanner] = useState<boolean>(false);
  const [liquorGatePassed, setLiquorGatePassed] = useState<boolean>(false);
  const [liquorCheckRestock, setLiquorCheckRestock] = useState<boolean>(false);
  const [liquorCheckLabel, setLiquorCheckLabel] = useState<boolean>(false);

  const isChilledWindowOpen = isChilledCheckWindowOpen(nowMs);
  const isChilledAllowed = isChilledWindowOpen || chilledAdminBypass;
  const [ambientSubMode, setAmbientSubMode] = useState<'SCAN' | 'SEARCH' | 'MON_THU'>('SCAN');
  const [ambientPreviewImg, setAmbientPreviewImg] = useState<{ url: string; name: string } | null>(null);
  const [monThuState, setMonThuState] = useState<MonThuCheckState | null>(() => readLocalMonThuState());
  const [opsView, setOpsView] = useState<null | 'SHIFT' | 'TEMP' | 'WAREHOUSE'>(null);
  const [showManualModal, setShowManualModal] = useState<boolean>(false);
  const [storeOps, setStoreOps] = useState<StoreOpsState>(() => readStoreOpsState());

  const handleUpdateStoreOps = (next: StoreOpsState) => {
    setStoreOps(next);
    cloudSyncService.broadcastStoreOps(next);
  };

  const showQuickToast = (text: string, sub?: string) => {
    setToastMessage({ text, sub });
    setTimeout(() => setToastMessage(null), 4000);
  };

  useEffect(() => {
    const refreshNow = () => setNowMs(Date.now());
    const timer = setInterval(refreshNow, 30000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshNow();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const handleChilledAdminUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    const managerPin = storageService.getSettings().managerPin || '1180';
    if (chilledUnlockPin === managerPin) {
      setChilledAdminBypass(true);
      setShowChilledLockModal(false);
      setChilledUnlockPin('');
      setChilledUnlockError('');
      onCategoryChange?.('CHILLED');
    } else {
      setChilledUnlockError('관리자 PIN이 일치하지 않습니다.');
      setChilledUnlockPin('');
    }
  };
  
  const sendDiscordNotification = (message: string) => {
    if (!message) return;
    const webhookUrl = (storageService.getSettings().discordWebhookUrl || '').trim();
    if (webhookUrl) {
      sendDiscordChunked(webhookUrl, message);
    } else {
      // 근무자 폰에 웹훅 주소가 아직 동기화되지 않은 경우 로컬 봇을 통해 안전하게 대리 발송
      cloudSyncService.relayDiscordNotification(message, workerName);
    }
  };

  const sendUncheckedDiscordAlert = (
    title: string,
    uncheckedList: { zone: string; subLabel?: string; name: string }[],
    zoneOrder?: string[]
  ) => {
    if (!uncheckedList || uncheckedList.length === 0) return;
    const byZone = new Map<string, { subLabel?: string; name: string }[]>();
    uncheckedList.forEach((it) => {
      const z = it.zone || '기타';
      if (!byZone.has(z)) byZone.set(z, []);
      byZone.get(z)!.push({ subLabel: it.subLabel, name: it.name });
    });
    const orderedZones = zoneOrder
      ? [...zoneOrder.filter((z) => byZone.has(z)), ...[...byZone.keys()].filter((z) => !zoneOrder.includes(z))]
      : [...byZone.keys()];

    let alertMsg = `⚠️ **[미체크 항목 알림 · ${title}]** — ${formatKstDateTime()}\n` +
      `• **근무자**: ${workerName || '근무자'}\n` +
      `• **미체크 총 ${uncheckedList.length}건** (체크 누락 확인 필요)\n` +
      `────────────────────────\n`;
    orderedZones.forEach((z) => {
      const list = byZone.get(z)!;
      alertMsg += `\n**[${z}]** (미체크 ${list.length}건)\n`;
      list.forEach((it) => {
        const sub = it.subLabel ? `[${it.subLabel}] ` : '';
        alertMsg += `- ${sub}${formatSearchableProductName(it.name)}\n`;
      });
    });
    sendDiscordNotification(alertMsg);
  };

  useEffect(() => {
    const interval = setInterval(() => {
      if (lastScanTime && !isCheckFinished && audits.length > 0) {
        const diff = Date.now() - lastScanTime;
        if (diff >= 30 * 60 * 1000) { // 30 mins
          const vendorLabel =
            selectedCategory === 'SPCHAIN'
              ? '주류'
              : selectedCategory === 'CHILLED'
                ? '저온'
                : '상온';
          sendDiscordNotification(`⏰ **[스캔 일시 중단 안내]** 30분 동안 추가 스캔이 없습니다. (근무자: ${workerName}, 구분: ${vendorLabel})\n관리자 페이지에서 실사 내역을 확인해 주세요.`);
          setIsCheckFinished(true);
        }
      }
    }, 60000);
    return () => clearInterval(interval);
  }, [lastScanTime, isCheckFinished, audits.length, workerName, selectedCategory]);

  useEffect(() => {
    if (selectedCategory === 'SPCHAIN') {
      onThemeChange?.('blue');
      onTitleChange?.('🍺 주류 발주');
      // 주류 탭 매 진입 시 창고 보충·라벨 정렬 2개 체크 초기화
      setLiquorGatePassed(false);
      setLiquorCheckRestock(false);
      setLiquorCheckLabel(false);
    } else if (selectedCategory === 'CHILLED') {
      onThemeChange?.('blue');
      onTitleChange?.('❄️ 저온 발주');
    } else if (selectedCategory === 'YOUNME') {
      onThemeChange?.('sage');
      onTitleChange?.('🌿 상온 발주');
    } else {
      onThemeChange?.('neutral');
      onTitleChange?.('발주 모드 선택');
    }
  }, [selectedCategory, onThemeChange, onTitleChange]);

  useEffect(() => {
    setWorkerName(storageService.getSettings().workerName);
    // 마스터 목표재고·단종 1회성 캐시 정리(v9) — 근무자 폰에서도 구형 캐시 자동 갱신
    if (storageService.migrateLiquorTargetStocksOnce(DEFAULT_LIQUOR_CHECKLIST_BARCODES)) {
      setProducts(storageService.getProducts());
    }
    let lastClearedAt = 0;
    try { lastClearedAt = parseInt(localStorage.getItem('albagom_last_cleared_at') || '0', 10); } catch(e){}
    const initialAudits = storageService.getAudits().filter((a: any) => {
      const auditTime = parseInt(a.id, 10);
      if (!isNaN(auditTime) && auditTime < lastClearedAt) return false;
      return true;
    });
    if (initialAudits.length !== storageService.getAudits().length) {
      storageService.saveAudits(initialAudits);
    }
    setAudits(initialAudits);

    cloudSyncService.connect(undefined, 'WORKER');
    // 초기 마운트 시 구형 캐시로 클라우드를 덮어쓰지 않고, 연결 후 수신되는 클라우드 데이터와 자동 병합하도록 대기

    const unsubSync = cloudSyncService.onSync((newAudits) => {
      setAudits(newAudits);
    });

    const unsubStatus = cloudSyncService.onStatusChange((st, time) => {
      setSyncStatus(st);
      if (time) setLastSyncTime(time);
    });


    const unsubAuth = cloudSyncService.onAuthUpdate((workers) => {
      setAuthList(workers);
      
      const settings = storageService.getSettings();
      storageService.saveSettings({ ...settings, workers });

      if (workers && workers.length > 0) {
        setRequireAuth(true);
      } else {
        setRequireAuth(false);
        setIsLoggedIn(true);
      }
    });
  
    const unsubClear = cloudSyncService.onClearCommand(() => {
      clearChilledDraftStorage();
      clearLiquorDraftStorage();
      const current = storageService.getAudits();
      setAudits(current);
    });

    const handleWakeup = () => {
      if (document.visibilityState === 'visible') {
        setAudits(storageService.getAudits());
        setProducts(storageService.getProducts());
      }
    };
    document.addEventListener('visibilitychange', handleWakeup);
    window.addEventListener('pageshow', handleWakeup);

    const unsubProducts = cloudSyncService.onProductsUpdate(() => {
      setProducts(storageService.getProducts());
    });

    const unsubMonThu = cloudSyncService.onMonThuCheckUpdate((st) => {
      setMonThuState(st);
    });

    const unsubStoreOps = cloudSyncService.onStoreOpsUpdate((st) => {
      setStoreOps(st);
    });

    return () => {
      document.removeEventListener('visibilitychange', handleWakeup);
      window.removeEventListener('pageshow', handleWakeup);
      unsubSync();
      unsubStatus();
      unsubClear();
      if(typeof unsubAuth !== "undefined") unsubAuth();
      unsubProducts();
      unsubMonThu();
      unsubStoreOps();
      cloudSyncService.disconnect();
    };
  }, []);

  const handleBarcodeDetected = (rawBarcode: string) => {
    if (step !== 'IDLE') return;

    let barcode = rawBarcode.trim();
    if (barcode.startsWith('http') || barcode.includes('/01/')) {
      const gs1Match = barcode.match(/\/01\/0?(\d{13})/);
      if (gs1Match) {
        barcode = gs1Match[1];
      } else {
        const fallbackMatch = barcode.match(/0?(\d{13})(?:\?|#|$)/);
        if (fallbackMatch) {
          barcode = fallbackMatch[1];
        }
      }
    }

    if (selectedCategory === 'YOUNME' && isBundleWaterBarcode(barcode)) {
      soundManager.playScanSuccess();
      setAmbientSubMode('MON_THU');
      setToastMessage({
        text: '💧 생수는 「월·목체크」에서 번들로 입력해 주세요',
        sub: '낱개 보충 완료 후 남은 번들 개수만 선택',
      });
      setTimeout(() => setToastMessage(null), 3500);
      return;
    }

    setActiveBarcode(barcode);
    const { product } = storageService.findProduct(barcode);
    setDetectedProduct(product);

    if (product) {
      setPendingPhotos([]);
      setStep('QUANTITY');
    } else {
      setStep('PHOTO');
    }
  };

  const handlePhotoCaptured = (photos: string[]) => {
    setPendingPhotos(photos);
    setStep('QUANTITY');
  };

  const handlePhotoSkipped = () => {
    setPendingPhotos([]);
    setStep('QUANTITY');
  };

  const handleSaveQuantity = (quantity: number) => {
    if (!activeBarcode) return;

    const isUnmapped = !detectedProduct;
    const productName = detectedProduct ? detectedProduct.name : '미등록 상품';

    try {
      storageService.saveAudit({
        barcode: detectedProduct ? detectedProduct.barcode : activeBarcode,
        productName,
        stockCount: quantity,
        targetStock: detectedProduct ? detectedProduct.targetStock : 1,
        minOrderQty: detectedProduct ? detectedProduct.minOrderQty : 1,
        photoUrls: pendingPhotos,
        isUnmapped,
        workerName,
        vendor: selectedCategory === 'SPCHAIN' ? 'spchain' : selectedCategory === 'CHILLED' ? 'chilled' : 'younme',
      });

      const isFirstScan = (audits.length === 0 || lastScanTime === null);
      
      const updated = storageService.getAudits();
      setAudits(updated);
      handleCloseModals();

      cloudSyncService.broadcastAudits(updated, 'WORKER');
      
      setLastScanTime(Date.now());
      setIsCheckFinished(false);

      // 성공 사운드 및 즉각적인 토스트 피드백 제공
      soundManager.playSaveSuccess();
      const savedBarcode = detectedProduct ? detectedProduct.barcode : activeBarcode;
      const target = detectedProduct ? detectedProduct.targetStock : 1;
      const baseMinQty = detectedProduct ? Math.max(1, detectedProduct.minOrderQty) : 1;
      const shortage = Math.max(0, target - quantity);
      const subRule = shortage > 0 ? ORDER_SUBSTITUTE_RULES[savedBarcode] : undefined;
      const minQty = subRule ? subRule.orderMinQty : baseMinQty;
      const orderQty = shortage > 0 ? Math.ceil(shortage / minQty) * minQty : 0;
      const discordProductName = subRule ? subRule.orderProductName : productName;
      setToastMessage({
        text: `✅ ${cleanWorkerProductName(productName)} (재고 ${quantity}개 저장 완료)`,
        sub: shortage > 0 ? `👉 재고 부족 (목표 ${target}개)` : '👉 재고 충분',
      });
      setTimeout(() => setToastMessage(null), 3500);

      // 점장님 실시간 확인 및 데이터 유실 방지를 위한 디스코드 실시간 전송
      if (orderQty > 0) {
        sendDiscordNotification(`📦 ${formatSearchableProductName(discordProductName)} (${quantity}, ${target} : **${orderQty}**)`);
      }

      if (isFirstScan) {
        const vendorLabel = selectedCategory === 'SPCHAIN' ? '생필체인(주류)' : '유앤미24(상온)';
        sendDiscordNotification(`🚀 **[발주 시작]** 근무자(${workerName})가 **${vendorLabel}** 발주 스캔을 시작했습니다. (${formatKstDateTime()})`);
        // 점장님 PC는 상시 켜져 있지 않고 발주 시에만 가동되므로 클라우드(MQTT Retain)에 안전 보관됨
      } else if (isCheckFinished) {
        const vendorLabel = selectedCategory === 'SPCHAIN' ? '생필체인(주류)' : '유앤미24(상온)';
        sendDiscordNotification(`⚠️ **[발주 추가 진행]** 완료 보고가 끝난 후, 근무자(${workerName})가 ${vendorLabel} 상품을 추가로 스캔하기 시작했습니다! 점장님, 발주 넣기 전 추가된 내역을 꼭 확인해 주세요.`);
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'QuotaExceededError') {
        alert('저장 공간이 꽉 찼습니다! 기존 실사 목록을 먼저 본사로 전송하고 비워주세요.');
      } else {
        alert('저장 중 오류가 발생했습니다.');
      }
    }
  };

  // 상온 월·목 정기체크 (생수·팬티·삼선슬리퍼 24종) 제출 및 교차검증 처리
  const handleSubmitMonThuCheck = (payload: {
    counts: Record<string, number>;
    waterRestockedConfirmed: boolean;
    slot: 'monday' | 'thursday';
    weekKey: string;
    dateKey: string;
    dayOfWeek: number;
  }) => {
    const nowStr = formatKstDateTime();
    const snapshot = {
      dateKey: payload.dateKey,
      dayOfWeek: payload.dayOfWeek,
      workerName: workerName || '근무자',
      submittedAt: nowStr,
      timestamp: Date.now(),
      waterRestockedConfirmed: payload.waterRestockedConfirmed,
      counts: payload.counts,
    };

    const baseState: MonThuCheckState =
      monThuState && monThuState.weekKey === payload.weekKey
        ? { ...monThuState, updatedAt: Date.now() }
        : { weekKey: payload.weekKey, updatedAt: Date.now() };

    const nextState: MonThuCheckState = {
      ...baseState,
      [payload.slot]: snapshot,
      updatedAt: Date.now(),
    };

    setMonThuState(nextState);
    cloudSyncService.broadcastMonThuCheck(nextState);
    clearMonThuDraft();
    soundManager.playSaveSuccess();

    // 1) 생수 5종(requireCrossCheck=false): 월·목 구분 없이 체크 즉시 목표 미만이면 발주표에 바로 반영
    const waterOrders = evaluateImmediateWaterOrders(payload.counts, products);
    const existingAuditsMap = new Map(storageService.getAudits().map((a) => [a.barcode, a]));
    let auditsDirty = false;

    MON_THU_CHECK_ITEMS.filter((it) => !it.requireCrossCheck).forEach((item) => {
      const cnt = payload.counts[item.barcode];
      if (typeof cnt !== 'number') return;
      const master = products.find((p) => p.barcode === item.barcode);
      const liveTargetCount = resolveMonThuTargetCount(item, products);
      if (cnt < liveTargetCount || existingAuditsMap.has(item.barcode)) {
        storageService.saveAudit({
          barcode: item.barcode,
          productName: master?.name || item.fullName,
          stockCount: cnt * item.unitMultiplier,
          targetStock: liveTargetCount * item.unitMultiplier,
          minOrderQty: item.unitMultiplier,
          photoUrls: [],
          isUnmapped: false,
          workerName: `${workerName || '근무자'}(생수즉시)`,
          vendor: 'younme',
          category: master?.category || '상온',
        });
        auditsDirty = true;
      }
    });

    const buildWaterDiscordBlock = () => {
      if (waterOrders.length === 0) {
        return `💧 **[생수 즉시 발주]**\n  ✨ 생수 5종 모두 목표 번들 이상으로 충분합니다.\n`;
      }
      let s = `💧 **[생수 즉시 발주 반영 · ${waterOrders.length}종]** (관리자 발주표 자동 편성)\n`;
      waterOrders.forEach((w, idx) => {
        s += `${idx + 1}. **${w.item.fullName}** (${w.currentCount}번들 / 목표 ${w.item.targetCount}번들 → 발주 **${w.shortageUnits}번들 · ${w.orderQty}병**)\n`;
      });
      return s;
    };

    if (payload.slot === 'monday') {
      if (auditsDirty) {
        const updated = storageService.getAudits();
        setAudits(updated);
        cloudSyncService.broadcastAudits(updated, 'WORKER');
      }

      // 월요일(1차): 생수는 즉시 발주 반영 / 팬티·슬리퍼는 1차 기록만 보관
      let msg =
        `📋 **[정기체크 1차(월) 완료 · 생수 즉시발주 + 팬티·슬리퍼 기록]** — ${nowStr}\n` +
        `• **근무자**: ${workerName || '근무자'}\n` +
        `• **생수 보충**: ✅ 워크인 쿨러·상온 진열대 낱개 보충 완료 후 번들 확인\n` +
        `• **안내**: 생수는 즉시 발주 반영되며, **팬티·슬리퍼는 목요일 2차 체크와 숫자가 동일할 때만** 발주 확정됩니다.\n` +
        `────────────────────────\n` +
        buildWaterDiscordBlock() +
        `\n📋 **[팬티·슬리퍼 1차(월) 기록 현황]**\n`;
      for (const g of MON_THU_GROUPS.filter((grp) => grp.section !== 'WATER')) {
        const items = MON_THU_CHECK_ITEMS.filter((it) => it.group === g.id);
        const line = items
          .map((it) => {
            const v = payload.counts[it.barcode];
            const mark = v < it.targetCount ? '🔴' : '';
            return `${mark}${it.label}: ${v}${it.unitLabel}`;
          })
          .join(' / ');
        msg += `**${g.title.replace(/\s*\(월·목 일치 시 발주\)/, '')}**\n  ${line}\n`;
      }
      sendDiscordNotification(msg);

      setToastMessage({
        text: `📋 월요일 정기체크 완료! (생수 발주 ${waterOrders.length}건 즉시 반영)`,
        sub: '팬티·슬리퍼는 목요일 2차 체크와 일치 시 발주 확정됩니다.',
      });
      setTimeout(() => setToastMessage(null), 4500);
      return;
    }

    // 목요일(2차): 생수는 위에서 이미 즉시 반영 완료 + 팬티·슬리퍼 19종만 직전 월요일과 엄격 일치 교차검증
    const result = evaluateMonThuCrossCheck(nextState, products);

    if (result.hasMonday) {
      if (result.confirmedOrders.length > 0) {
        result.confirmedOrders.forEach((row) => {
          const master = products.find((p) => p.barcode === row.item.barcode);
          storageService.saveAudit({
            barcode: row.item.barcode,
            productName: master?.name || row.item.fullName,
            stockCount: (row.thuCount ?? 0) * row.item.unitMultiplier,
            targetStock: row.item.targetCount * row.item.unitMultiplier,
            minOrderQty: row.item.unitMultiplier,
            photoUrls: [],
            isUnmapped: false,
            workerName: `${workerName || '근무자'}(월목일치)`,
            vendor: 'younme',
            category: master?.category || '상온',
          });
          auditsDirty = true;
        });
      }

      if (auditsDirty) {
        const updated = storageService.getAudits();
        setAudits(updated);
        cloudSyncService.broadcastAudits(updated, 'WORKER');
      }

      let msg =
        `✅ **[정기체크 2차(목) 완료 · 생수 즉시발주 + 팬티·슬리퍼 교차검증]** — ${nowStr}\n` +
        `• **1차(월)**: ${nextState.monday?.workerName || '-'} (${nextState.monday?.submittedAt || '-'})\n` +
        `• **2차(목)**: ${workerName || '근무자'} (${nowStr}) · 생수 낱개 보충 완료\n` +
        `• **결과**: 💧 생수 즉시 **${waterOrders.length}건** | 🔴 팬티·슬리퍼 일치 확정 **${result.confirmedOrders.length}건** | ⚠️ 불일치 보류 **${result.mismatchShortages.length}건**\n` +
        `────────────────────────\n` +
        buildWaterDiscordBlock() +
        `\n`;

      if (result.confirmedOrders.length > 0) {
        msg += `🔴 **[팬티·슬리퍼 발주 확정 · 월=목 동일 & 부족]** (관리자 발주표 자동 편성)\n`;
        result.confirmedOrders.forEach((row, idx) => {
          msg += `${idx + 1}. **${row.item.fullName}** (월 ${row.monCount} = 목 ${row.thuCount} / 목표 ${row.item.targetCount}${row.item.unitLabel} → 발주 **${row.orderQty}개**)\n`;
        });
      } else {
        msg += `✨ 팬티·슬리퍼 중 월·목 일치하는 부족 품목은 0건입니다.\n`;
      }

      if (result.mismatchShortages.length > 0) {
        msg += `\n⚠️ **[팬티·슬리퍼 수량 불일치 보류 · 월≠목]** (자동 발주 제외 · 관리자 화면에서 확인 가능)\n`;
        result.mismatchShortages.forEach((row, idx) => {
          msg += `${idx + 1}. ${row.item.fullName} (월 ${row.monCount} → 목 ${row.thuCount} / 목표 ${row.item.targetCount}${row.item.unitLabel})\n`;
        });
      }
      sendDiscordNotification(msg);

      setToastMessage({
        text: `✅ 목요일 정기체크 완료! (생수 ${waterOrders.length}건 · 일치 ${result.confirmedOrders.length}건 반영)`,
        sub:
          result.mismatchShortages.length > 0
            ? `팬티·슬리퍼 불일치 ${result.mismatchShortages.length}건은 보류 처리되었습니다.`
            : '발주 대상이 관리자 발주표에 자동 반영되었습니다.',
      });
      setTimeout(() => setToastMessage(null), 4500);
    } else {
      // 이번 주 월요일 기록이 없는 상태에서 목요일 체크 시: 생수는 즉시 발주 반영, 팬티·슬리퍼만 보류
      if (auditsDirty) {
        const updated = storageService.getAudits();
        setAudits(updated);
        cloudSyncService.broadcastAudits(updated, 'WORKER');
      }

      let msg =
        `⚠️ **[정기체크 2차(목) 완료 · 생수 즉시발주 / 팬티·슬리퍼 월요일 기록 없음]** — ${nowStr}\n` +
        `• **근무자**: ${workerName || '근무자'} (생수 낱개 보충 완료)\n` +
        `• **안내**: 생수는 즉시 발주표에 반영했습니다. 팬티·슬리퍼는 이번 주 월요일 기록이 없어 자동 발주를 보류했으니 관리자 화면에서 확인해 주세요.\n` +
        `────────────────────────\n` +
        buildWaterDiscordBlock() +
        `\n📋 **[팬티·슬리퍼 목요일 입력 현황]**\n`;
      for (const g of MON_THU_GROUPS.filter((grp) => grp.section !== 'WATER')) {
        const items = MON_THU_CHECK_ITEMS.filter((it) => it.group === g.id);
        const line = items
          .map((it) => {
            const v = payload.counts[it.barcode];
            const mark = v < it.targetCount ? '🔴' : '';
            return `${mark}${it.label}: ${v}${it.unitLabel}`;
          })
          .join(' / ');
        msg += `**${g.title.replace(/\s*\(월·목 일치 시 발주\)/, '')}**\n  ${line}\n`;
      }
      sendDiscordNotification(msg);

      setToastMessage({
        text: `✅ 생수 ${waterOrders.length}건 즉시 발주 반영 완료!`,
        sub: '팬티·슬리퍼는 월요일 기록이 없어 관리자 확인 대기 중입니다.',
      });
      setTimeout(() => setToastMessage(null), 4500);
    }
  };

  const handleCloseModals = () => {
    setStep('IDLE');
    setActiveBarcode(null);
    setDetectedProduct(undefined);
    setPendingPhotos([]);
  };

  const handleDeleteAudit = (id: string) => {
    storageService.deleteAudit(id);
    const updated = storageService.getAudits();
    setAudits(updated);
    cloudSyncService.broadcastAudits(updated, 'WORKER');
  };

  // ★ 통합 발주 완료 & 관리자/디스코드 전송 핸들러
  // 기존의 '지금 보내기'(웹 동기화만)와 '발주 완료 알림 보내기'(디스코드만)를 하나로 완전 통합!
  const handleCompleteAuditAndSend = async () => {
    if (filteredAudits.length === 0) {
      alert('스캔한 실사 내역이 없습니다.');
      return;
    }

    setIsSending(true);
    const vendorLabel =
      selectedCategory === 'SPCHAIN'
        ? '생필체인(주류)'
        : selectedCategory === 'CHILLED'
          ? '유앤미24(저온)'
          : '유앤미24(상온)';

    // 1. 발주 필요 품목 계산 (근무자는 제외 판단 없이 실사 재고 기준으로 기계적으로 발주 목록 작성)
    const orderItems = filteredAudits.map(a => {
      const p = storageService.findProduct(a.barcode).product;
      const target = a.targetStock ?? p?.targetStock ?? 1;
      const baseMinQty = a.minOrderQty ?? p?.minOrderQty ?? 1;
      const shortage = Math.max(0, target - a.stockCount);
      const subRule = shortage > 0 ? ORDER_SUBSTITUTE_RULES[a.barcode] : undefined;
      const minQty = subRule ? subRule.orderMinQty : baseMinQty;
      const orderQty = shortage > 0 ? Math.ceil(shortage / minQty) * minQty : 0;
      const productName = subRule ? subRule.orderProductName : a.productName;
      return { ...a, productName, target, minQty, orderQty };
    });

    const itemsToOrder = orderItems.filter(it => it.orderQty > 0);

    // 2. 관리자 화면으로 100% 최신 실사 목록 즉시 동기화 (타임스탬프 갱신)
    const now = Date.now();
    const refreshed = audits.map((a, idx) => ({
      ...a,
      id: (now + idx).toString()
    }));
    storageService.saveAudits(refreshed);
    setAudits(refreshed);
    await cloudSyncService.broadcastAudits(refreshed, 'WORKER');

    // 3. 점장님 디스코드 웹훅으로 최종 보고서 리스트 전송 (품절🔴/부족🟡 구분 + 저온 구역별 묶기 + 검색용 띄어쓰기 + 2000자 자동 분할)
    const soldOutCount = itemsToOrder.filter((it) => it.stockCount === 0).length;
    const lowStockCount = itemsToOrder.length - soldOutCount;

    let discordText = `🏁 **[실사 완료 및 발주 요청 - ${vendorLabel}]** — ${formatKstDateTime()}\n` +
      `• **근무자**: ${workerName || '근무자'}\n` +
      `• **실사 현황**: 총 ${filteredAudits.length}개 확인 (발주 대상: **${itemsToOrder.length}건** · 🔴 품절 ${soldOutCount} / 🟡 부족 ${lowStockCount})\n` +
      `• **표기**: (현재 재고, 목표 재고 : 발주 수량)\n` +
      `────────────────────────\n`;

    if (itemsToOrder.length === 0) {
      discordText += `✨ 모든 품목의 재고가 충분하여 발주 대상 품목이 없습니다.`;
    } else if (selectedCategory === 'CHILLED') {
      const zoneOrder = [
        '🥗 쇼케이스 A',
        '🥛 쇼케이스 B',
        '🧺 하단 바구니',
        '🧊 얼음컵 냉동고',
        '🥶 수직 냉동고 A',
        '🥶 수직 냉동고 B',
        '🍞 빵 진열대',
      ];
      const byZone = new Map<string, typeof itemsToOrder>();
      itemsToOrder.forEach((it) => {
        const z = DEFAULT_CHILLED_CHECKLIST_BARCODES[it.barcode]?.zone || '📦 기타 저온';
        if (!byZone.has(z)) byZone.set(z, []);
        byZone.get(z)!.push(it);
      });
      const orderedZones = [
        ...zoneOrder.filter((z) => byZone.has(z)),
        ...[...byZone.keys()].filter((z) => !zoneOrder.includes(z)),
      ];
      orderedZones.forEach((z) => {
        const zItems = byZone.get(z)!;
        const sorted = [...zItems].sort((a, b) => (a.stockCount === 0 ? 0 : 1) - (b.stockCount === 0 ? 0 : 1));
        discordText += `\n**[${z}]** (${sorted.length}건)\n`;
        sorted.forEach((it) => {
          const icon = it.stockCount === 0 ? '🔴' : '🟡';
          discordText += `${icon} **${formatSearchableProductName(it.productName)}** (${it.stockCount}, ${it.target} : **${it.orderQty}**)\n`;
        });
      });
    } else if (selectedCategory === 'SPCHAIN') {
      const zoneOrder = [
        '🍺 A 상단 (1~4단)',
        '🍺 A 하단 (5~7단)',
        '🍶 B 상단 (1~3단)',
        '🍶 B 하단 (4~7단)',
        '📦 기타 등록 주류',
      ];
      const byZone = new Map<string, typeof itemsToOrder>();
      itemsToOrder.forEach((it) => {
        const z = DEFAULT_LIQUOR_CHECKLIST_BARCODES[it.barcode]?.zone || '📦 기타 등록 주류';
        if (!byZone.has(z)) byZone.set(z, []);
        byZone.get(z)!.push(it);
      });
      const orderedZones = [
        ...zoneOrder.filter((z) => byZone.has(z)),
        ...[...byZone.keys()].filter((z) => !zoneOrder.includes(z)),
      ];
      orderedZones.forEach((z) => {
        const zItems = byZone.get(z)!;
        const sorted = [...zItems].sort((a, b) => (a.stockCount === 0 ? 0 : 1) - (b.stockCount === 0 ? 0 : 1));
        discordText += `\n**[${z}]** (${sorted.length}건)\n`;
        sorted.forEach((it) => {
          const icon = it.stockCount === 0 ? '🔴' : '🟡';
          discordText += `${icon} **${formatSearchableProductName(it.productName)}** (${it.stockCount}, ${it.target} : **${it.orderQty}**)\n`;
        });
      });
    } else {
      const soldOut = itemsToOrder.filter((it) => it.stockCount === 0);
      const lowStock = itemsToOrder.filter((it) => it.stockCount > 0);
      if (soldOut.length > 0) {
        discordText += `\n🔴 **완전 품절 (${soldOut.length}건)**\n`;
        soldOut.forEach((it, idx) => {
          discordText += `${idx + 1}. **${formatSearchableProductName(it.productName)}** (${it.stockCount}, ${it.target} : **${it.orderQty}**)\n`;
        });
      }
      if (lowStock.length > 0) {
        discordText += `\n🟡 **재고 부족 (${lowStock.length}건)**\n`;
        lowStock.forEach((it, idx) => {
          discordText += `${idx + 1}. **${formatSearchableProductName(it.productName)}** (${it.stockCount}, ${it.target} : **${it.orderQty}**)\n`;
        });
      }
    }

    sendDiscordNotification(discordText);
    const cpNotice = buildCoupangNotice(itemsToOrder);
    if (cpNotice) {
      sendDiscordNotification(cpNotice);
    }

    // 체크리스트(저온/주류) 미체크 항목이 있으면 디스코드로 별도 경고 알림 전송
    if (selectedCategory === 'CHILLED') {
      const checkedBarcodes = new Set(filteredAudits.map((a) => a.barcode));
      const todayDay = getBusinessDayOfWeek();
      const prodMap = new Map(products.map((p) => [p.barcode, p]));
      const uncheckedChilled: { zone: string; subLabel?: string; name: string }[] = [];
      const seasonIsWinter = getSeasonOrderContext().isWinter;
      DEFAULT_CHILLED_CHECKLIST_ENTRIES.forEach(([bc, cfg]) => {
        if (cfg.excludeInWinter && seasonIsWinter) return;
        if (cfg.activeDays && !cfg.activeDays.includes(todayDay)) return;
        if (!checkedBarcodes.has(bc)) {
          const p = prodMap.get(bc);
          uncheckedChilled.push({
            zone: cfg.zone,
            subLabel: cfg.subLabel,
            name: cfg.displayName || p?.name || bc,
          });
        }
      });
      sendUncheckedDiscordAlert('저온 전체', uncheckedChilled, CHILLED_ZONE_FLOW);
    } else if (selectedCategory === 'SPCHAIN') {
      const checkedBarcodes = new Set(filteredAudits.map((a) => a.barcode));
      const prodMap = new Map(products.map((p) => [p.barcode, p]));
      const uncheckedLiquor: { zone: string; subLabel?: string; name: string }[] = [];
      DEFAULT_LIQUOR_CHECKLIST_ENTRIES.forEach(([bc, cfg]) => {
        if (!checkedBarcodes.has(bc)) {
          const p = prodMap.get(bc);
          uncheckedLiquor.push({
            zone: cfg.zone,
            subLabel: cfg.subLabel,
            name: cfg.displayName || p?.name || bc,
          });
        }
      });
      sendUncheckedDiscordAlert('주류 전체', uncheckedLiquor, [
        '🍺 A 상단 (1~4단)',
        '🍺 A 하단 (5~7단)',
        '🍶 B 상단 (1~3단)',
        '🍶 B 하단 (4~7단)',
      ]);
    }

    // 4. 자동발주 봇 실행 신호는 점장님 요청으로 비활성화 (점장님이 관리자 화면에서 직접 확인 후 수동 발주)

    setIsSending(false);
    setIsCheckFinished(true);
    setSendSuccessMsg(true);
    setTimeout(() => setSendSuccessMsg(false), 4000);

    alert(`✅ 실사 내역(${filteredAudits.length}건)과 발주 대상(${itemsToOrder.length}건)이 모두 성공적으로 전송되었습니다!`);
  };

  const handleShareListToDiscord = async () => {
    if (audits.length === 0) {
      alert('공유할 실사 내역이 없습니다.');
      return;
    }
    const vendorLabel = selectedCategory === 'SPCHAIN' ? '생필체인(주류/저온)' : '유앤미24(상온/냉장)';
    const orderItems = audits.map(a => {
      const p = storageService.findProduct(a.barcode).product;
      const target = a.targetStock ?? p?.targetStock ?? 1;
      const minQty = a.minOrderQty ?? p?.minOrderQty ?? 1;
      const shortage = Math.max(0, target - a.stockCount);
      const orderQty = shortage > 0 ? Math.ceil(shortage / minQty) * minQty : 0;
      return { ...a, target, minQty, orderQty };
    });

    const itemsToOrder = orderItems.filter(it => it.orderQty > 0);
    const dateStr = new Date().toLocaleString('ko-KR');

    let text = `📢 **[발주 리스트 공유 - ${vendorLabel}]**\n작성자: **${workerName || '근무자'}** | ${dateStr}\n총 ${orderItems.length}개 실사 (발주 대상: ${itemsToOrder.length}건)\n────────────────────────\n`;

    if (itemsToOrder.length === 0) {
      text += `✨ 모든 상품의 재고가 충분합니다. (발주 필요 품목 없음)`;
    } else {
      itemsToOrder.forEach((it, idx) => {
        text += `${idx + 1}. **${formatSearchableProductName(it.productName)}** (${it.stockCount}, ${it.target} : **${it.orderQty}**)\n`;
      });
    }

    sendDiscordNotification(text);
    try { await navigator.clipboard.writeText(text); } catch(e){}
    alert(`✅ 디스코드로 발주 리스트(${itemsToOrder.length}건)를 공유했습니다!\n(클립보드에도 복사되었습니다)`);
  };

  
  const isConnected = syncStatus === 'CONNECTED';

  const getProductCategory = (barcode: string) => {
    const product = storageService.findProduct(barcode).product;
    return product ? product.category : '상온';
  };

  const filteredAudits = selectedCategory === null ? [] : audits.filter((a: AuditItem) => {
    const cat = getProductCategory(a.barcode);
    const isChilledCat = cat?.includes('저온') || cat?.includes('냉장') || cat?.includes('냉동');
    if (selectedCategory === 'CHILLED') return a.vendor === 'chilled' || (!a.vendor && isChilledCat);
    if (selectedCategory === 'YOUNME') return a.vendor === 'younme' || (!a.vendor && !isChilledCat && cat !== '주류');
    if (selectedCategory === 'SPCHAIN') return a.vendor === 'spchain' || (!a.vendor && cat === '주류');
    return true;
  });

  const unmappedCount = filteredAudits.filter((a: AuditItem) => a.isUnmapped).length;

  
  if (requireAuth && !isLoggedIn) {
    const handleLogin = (e: React.FormEvent) => {
      e.preventDefault();
      const cleanedPin = pinInput.trim().replace(/[^0-9]/g, '');
      const settings = storageService.getSettings();
      const managerPin = String(settings.managerPin || '1180').trim();
      if (cleanedPin === managerPin) {
        if (onSwitchMode) {
          onSwitchMode('ADMIN');
          setPinInput('');
          setLoginError('');
          return;
        }
      }

      const mergedWorkers = [
        ...(Array.isArray(authList) ? authList : []),
        ...(Array.isArray(settings.workers) ? settings.workers : []),
      ];
      const worker = mergedWorkers.find(
        (w) => String(w.id || '').trim().replace(/[^0-9]/g, '') === cleanedPin
      );
      if (worker) {
        setWorkerName(worker.name);
        setIsLoggedIn(true);
        setLoginError('');
      } else {
        setLoginError('등록되지 않은 번호입니다. (신규 등록 직후라면 아래 새로고침을 눌러주세요)');
        setPinInput('');
      }
    };

    return (
      <div className="fixed inset-0 top-16 bg-canvas flex flex-col items-center justify-center p-6 z-40">
        <div className="w-full max-w-sm bg-white rounded-3xl p-8 shadow-sm border border-line text-center">
          <div className="w-16 h-16 bg-sage-50 rounded-full flex items-center justify-center mx-auto mb-6">
            <Lock className="w-8 h-8 text-sage" />
          </div>
          <h2 className="text-2xl font-bold text-ink mb-2">근무자 로그인</h2>
          <p className="text-ink-soft mb-8 break-keep">
            전화번호 뒷자리 4자리를 입력해주세요.
          </p>
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <input
                type="password"
                pattern="[0-9]*"
                inputMode="numeric"
                autoComplete="off"
                placeholder=""
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  setLoginError('');
                }}
                className="w-full h-14 bg-sunken rounded-2xl text-center text-xl tracking-[0.5em] focus:outline-none focus:ring-2 focus:ring-sage focus:bg-white transition-all font-mono"
                autoFocus
              />
              {loginError && (
                <p className="text-clay text-sm font-medium mt-2 break-keep">{loginError}</p>
              )}
            </div>
            <button
              type="submit"
              disabled={!pinInput.trim()}
              className="w-full h-14 bg-sage hover:bg-sage-deep text-white rounded-2xl text-lg font-bold transition-colors disabled:opacity-50"
            >
              접속하기
            </button>
          </form>
          <div className="mt-5 pt-4 border-t border-line/60 flex items-center justify-between text-xs text-ink-faint">
            <span>
              {syncStatus === 'CONNECTED'
                ? `🟢 클라우드 연결됨 (${authList.length}명)`
                : syncStatus === 'CONNECTING'
                ? '🟡 근무자 목록 동기화 중...'
                : `⚪ 오프라인 기본목록 (${authList.length}명)`}
            </span>
            <button
              type="button"
              onClick={() => {
                cloudSyncService.resyncAuth();
                setLoginError('');
              }}
              className="inline-flex items-center gap-1 text-sage font-semibold hover:underline"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              목록 새로고침
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (selectedCategory === null && opsView !== null) {
    const opsTitle =
      opsView === 'SHIFT'
        ? '⏰ 출퇴근 기록'
        : opsView === 'TEMP'
        ? '🌡️ 설비 온도 체크'
        : '📦 창고 모니터링';
    return (
      <div className="max-w-md mx-auto px-5 py-6 space-y-5 pb-24 relative">
        {toastMessage && (
          <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-ink/95 text-white px-5 py-3 rounded-2xl shadow-2xl flex flex-col items-center gap-0.5 border border-white/10 animate-rise pointer-events-none max-w-[90vw] text-center">
            <span className="font-bold text-sm text-emerald-400">{toastMessage.text}</span>
            {toastMessage.sub && <span className="text-xs text-white/90">{toastMessage.sub}</span>}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setOpsView(null)}
            className="text-sm font-medium text-ink-soft hover:text-ink flex items-center gap-1 bg-surface py-2 px-4 rounded-full border border-line shrink-0"
          >
            ← 홈으로
          </button>
          <span className="text-sm font-extrabold text-ink truncate">{opsTitle}</span>
        </div>

        {opsView === 'SHIFT' && (
          <ShiftAttendancePanel
            workerName={workerName}
            storeOps={storeOps}
            onUpdateStoreOps={handleUpdateStoreOps}
            onSendDiscord={sendDiscordNotification}
            onOpenTempCheck={() => setOpsView('TEMP')}
            onToast={showQuickToast}
          />
        )}

        {opsView === 'TEMP' && (
          <TemperatureCheckPanel
            workerName={workerName}
            storeOps={storeOps}
            onUpdateStoreOps={handleUpdateStoreOps}
            onSendDiscord={sendDiscordNotification}
            onToast={showQuickToast}
          />
        )}

        {opsView === 'WAREHOUSE' && (
          <WarehouseMonitorPanel
            workerName={workerName}
            products={products}
            storeOps={storeOps}
            onUpdateStoreOps={handleUpdateStoreOps}
            onSendDiscord={sendDiscordNotification}
            onToast={showQuickToast}
          />
        )}
      </div>
    );
  }

  if (selectedCategory === null) {
    const todayKey = getKstDateKey();
    const myActiveShift = storeOps.attendance.find((r) => r.workerName === workerName && !r.clockOutAt);
    const isTodayTempDone = storeOps.tempLogs.some((t) => t.dateKey === todayKey);
    const activeWarehouseAlertsCount = storeOps.warehouseAlerts.filter((a) => !a.resolvedAt).length;

    return (
      <div className="max-w-md mx-auto px-5 py-8 space-y-6 flex flex-col min-h-[80vh] justify-center">
        <div className="text-center space-y-1">
          <p className="text-xs font-bold text-ink-faint">{workerName} 님, 오늘도 화이팅!</p>
          <h2 className="text-2xl font-bold text-ink">어떤 작업을 시작할까요?</h2>
        </div>

        {/* 섹션 1: 발주 체크 */}
        <div className="space-y-2.5 w-full">
          <p className="text-xs font-extrabold text-ink-faint px-1">📦 발주 체크</p>
          <div className="flex flex-col gap-3 w-full">
          <button
            onClick={() => onCategoryChange?.('YOUNME')}
            className="w-full h-24 rounded-3xl bg-sage-50 hover:bg-sage-100 border border-sage-200 text-sage-deep font-bold text-xl transition-colors shadow-sm flex flex-col items-center justify-center gap-2"
          >
            <span>🌿 상온</span>
            <span className="text-sm font-medium text-sage opacity-80">(상온 발주)</span>
          </button>

          <button
            onClick={() => {
              if (isChilledAllowed) {
                onCategoryChange?.('CHILLED');
              } else {
                setChilledUnlockPin('');
                setChilledUnlockError('');
                setShowChilledLockModal(true);
              }
            }}
            className={`w-full h-24 rounded-3xl border font-bold text-xl transition-colors shadow-sm flex flex-col items-center justify-center gap-1.5 ${
              isChilledAllowed
                ? 'bg-cyan-50 hover:bg-cyan-100 border-cyan-200 text-cyan-900'
                : 'bg-sunken/80 hover:bg-sunken border-line text-ink-soft'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              {!isChilledAllowed && <Lock className="w-5 h-5 text-ink-faint" />}
              <span>❄️ 저온</span>
            </span>
            {isChilledAllowed ? (
              <span className="text-sm font-medium text-cyan-700 opacity-90">
                {!isChilledWindowOpen && chilledAdminBypass
                  ? '🔓 관리자 임시 해제됨 (냉장 · 냉동 발주)'
                  : '(냉장 · 냉동 발주 · 22:00~01:00)'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink-faint">
                <Clock className="w-3.5 h-3.5" />
                오후 10:00 ~ 오전 1:00 체크 가능 (현재 {formatKstTime(nowMs)})
              </span>
            )}
          </button>
          
          <button
            onClick={() => onCategoryChange?.('SPCHAIN')}
            className="w-full h-24 rounded-3xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 font-bold text-xl transition-colors shadow-sm flex flex-col items-center justify-center gap-2"
          >
            <span>🍺 주류</span>
            <span className="text-sm font-medium text-blue-600 opacity-80">(생필체인 발주)</span>
          </button>
          </div>
        </div>

        {/* 섹션 2: 매장 관리 (출퇴근·오픈마감 / 설비 온도체크 / 창고 모니터링 / 교육 매뉴얼) */}
        <div className="space-y-2.5 w-full pt-2 border-t border-line/80">
          <p className="text-xs font-extrabold text-ink-faint px-1">📋 매장 관리</p>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setOpsView('SHIFT')}
              className={`col-span-2 p-4 rounded-3xl border text-left transition-all shadow-sm flex items-center justify-between gap-3 ${
                myActiveShift
                  ? 'bg-indigo-50 hover:bg-indigo-100/80 border-indigo-200 text-indigo-950'
                  : 'bg-amber-50 hover:bg-amber-100/80 border-amber-200 text-amber-950'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                    myActiveShift ? 'bg-indigo-600 text-white' : 'bg-amber-500 text-white'
                  }`}
                >
                  {myActiveShift ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold">
                    {myActiveShift ? '퇴근 기록하기' : '출근 기록하기'}
                  </p>
                  <p className="text-[11px] opacity-80 truncate">
                    {myActiveShift ? '현재 근무 중 · 원터치 퇴근 기록' : '원터치 출근 시각 자동 기록'}
                  </p>
                </div>
              </div>
              <span
                className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full shrink-0 ${
                  myActiveShift ? 'bg-indigo-600 text-white' : 'bg-amber-500 text-white'
                }`}
              >
                {myActiveShift ? '근무 중' : '출근 전'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setOpsView('TEMP')}
              className="p-4 rounded-3xl bg-surface hover:bg-cyan-50/60 border border-line text-left transition-all shadow-sm space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <Thermometer className="w-5 h-5 text-cyan-600" />
                <span
                  className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                    isTodayTempDone ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                  }`}
                >
                  {isTodayTempDone ? '오늘 완료' : '미체크'}
                </span>
              </div>
              <p className="text-sm font-extrabold text-ink">설비 온도 체크</p>
              <p className="text-[11px] text-ink-faint leading-snug">냉장·냉동 5개 설비</p>
            </button>

            <button
              type="button"
              onClick={() => setOpsView('WAREHOUSE')}
              className="p-4 rounded-3xl bg-surface hover:bg-sage-50/60 border border-line text-left transition-all shadow-sm space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <Package className="w-5 h-5 text-sage-deep" />
                {activeWarehouseAlertsCount > 0 && (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                    주의 {activeWarehouseAlertsCount}
                  </span>
                )}
              </div>
              <p className="text-sm font-extrabold text-ink">창고 모니터링</p>
              <p className="text-[11px] text-ink-faint leading-snug">ㄱ자 사진 · 주의 재고</p>
            </button>

            <button
              type="button"
              onClick={() => setShowManualModal(true)}
              className="col-span-2 py-3 px-4 rounded-2xl bg-canvas hover:bg-sunken border border-line text-xs font-extrabold text-ink-soft flex items-center justify-center gap-2 transition-colors"
            >
              <BookOpen className="w-4 h-4 text-sage-deep" />
              <span>📖 근무자 1페이지 핵심 매뉴얼 보기</span>
            </button>
          </div>
        </div>

        {showManualModal && <ManualModal onClose={() => setShowManualModal(false)} />}

        {/* 저온 체크 시간 제한 안내 + 점장님 PIN 임시 해제 모달 */}
        {showChilledLockModal && (
          <div className="fixed inset-0 z-50 bg-ink/50 backdrop-blur-[2px] flex items-center justify-center p-5">
            <div className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-line animate-rise">
              <div className="flex items-start justify-between mb-3">
                <div className="w-11 h-11 rounded-2xl bg-cyan-50 border border-cyan-100 flex items-center justify-center">
                  <Clock className="w-5 h-5 text-cyan-700" />
                </div>
                <button
                  type="button"
                  onClick={() => setShowChilledLockModal(false)}
                  className="w-8 h-8 rounded-full text-ink-faint hover:text-ink hover:bg-sunken flex items-center justify-center"
                  aria-label="닫기"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <h3 className="text-lg font-extrabold text-ink">저온 체크 시간이 아닙니다</h3>
              <p className="text-sm text-ink-soft mt-1.5 leading-relaxed break-keep">
                저온 체크는 <strong className="text-cyan-800">오후 10시 ~ 오전 1시</strong> 사이에만 진행할 수 있습니다.
              </p>
              <div className="mt-3 px-3.5 py-2 rounded-xl bg-sunken text-xs font-semibold text-ink-soft flex items-center justify-between">
                <span>현재 한국 시각</span>
                <span className="tabular font-bold text-ink">{formatKstTime(nowMs)}</span>
              </div>

              <form onSubmit={handleChilledAdminUnlock} className="mt-5 pt-4 border-t border-line space-y-2.5">
                <label className="block text-[11px] font-bold text-ink-faint">
                  🔑 점장님 PIN으로 임시 해제 (테스트·예외용)
                </label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    pattern="[0-9]*"
                    inputMode="numeric"
                    placeholder="관리자 PIN"
                    value={chilledUnlockPin}
                    onChange={(e) => {
                      setChilledUnlockPin(e.target.value);
                      setChilledUnlockError('');
                    }}
                    className="flex-1 h-10 px-3 rounded-xl bg-sunken text-center text-sm tracking-[0.25em] font-mono focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:bg-white"
                  />
                  <button
                    type="submit"
                    disabled={!chilledUnlockPin}
                    className="px-4 h-10 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold transition-colors disabled:opacity-40 shrink-0"
                  >
                    해제
                  </button>
                </div>
                {chilledUnlockError && (
                  <p className="text-xs font-medium text-clay">{chilledUnlockError}</p>
                )}
              </form>

              <button
                type="button"
                onClick={() => setShowChilledLockModal(false)}
                className="mt-4 w-full h-11 rounded-2xl bg-sunken hover:bg-line/60 text-ink font-bold text-sm transition-colors"
              >
                확인
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto px-5 py-6 space-y-6 pb-24 relative">
      {/* 실시간 피드백 토스트 알림 */}
      {toastMessage && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-ink/95 text-white px-5 py-3 rounded-2xl shadow-2xl flex flex-col items-center gap-0.5 border border-white/10 animate-rise pointer-events-none max-w-[90vw] text-center">
          <span className="font-bold text-sm text-emerald-400">{toastMessage.text}</span>
          {toastMessage.sub && <span className="text-xs text-white/90">{toastMessage.sub}</span>}
        </div>
      )}

      <div className="text-center text-ink-faint text-xs py-1">최종 업데이트: {__BUILD_TIME__}</div>
      {/* 오늘 실사 현황 */}
      <section>
        <div className="mb-4 flex items-center gap-2">
          <button type="button" onClick={() => onCategoryChange?.(null)}
            className="text-sm font-medium text-ink-soft hover:text-ink flex items-center gap-1 bg-surface py-2 px-4 rounded-full border border-line shrink-0"
          >
            ← 뒤로가기
          </button>

          {!isCheckFinished && !(selectedCategory === 'CHILLED' && !isChilledAllowed) && (
            <button
              type="button"
              onClick={handleCompleteAuditAndSend}
              disabled={isSending || filteredAudits.length === 0}
              className="text-sm font-bold text-white bg-sage hover:bg-sage-deep flex items-center justify-center gap-1.5 py-2 px-4 rounded-full shadow-sm transition-colors ml-auto truncate disabled:opacity-50"
            >
              {isSending ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : sendSuccessMsg ? (
                <Check className="w-4 h-4" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>{sendSuccessMsg ? '전송 완료됨' : '🏁 실사 완료 및 전송'}</span>
            </button>
          )}
        </div>
        <div className="flex items-baseline justify-between">
          <div>
            <p className="text-sm text-ink-faint">{workerName}</p>
            <p className="mt-1 text-[28px] leading-none font-semibold text-ink tabular">
              {filteredAudits.length}
              <span className="ml-1.5 text-base font-normal text-ink-faint">개 확인</span>
            </p>
          </div>

          <div className="flex items-center gap-1.5 text-[13px] text-ink-faint">
            <span
              className={`w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-sage' : 'bg-clay'}`}
              aria-hidden
            />
            <span>{isConnected ? '연결됨' : '연결 중'}</span>
          </div>
        </div>

        {unmappedCount > 0 && (
          <p className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-clay">
            <Camera className="w-3.5 h-3.5" />
            사진으로 남긴 미등록 {unmappedCount}개
          </p>
        )}
      </section>

      {/* 저온(CHILLED) 전용 원터치 체크리스트 — 허용 시간(22:00~01:00) 외 2중 잠금 */}
      {selectedCategory === 'CHILLED' && !isChilledAllowed && (
        <div className="bg-surface border border-line rounded-3xl p-6 shadow-sm text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-sunken flex items-center justify-center">
            <Lock className="w-7 h-7 text-ink-soft" />
          </div>
          <div>
            <h3 className="text-lg font-extrabold text-ink">저온 체크 가능 시간이 아닙니다</h3>
            <p className="text-sm text-ink-soft mt-1.5 leading-relaxed break-keep">
              저온 체크는 <strong className="text-cyan-800">오후 10:00 ~ 오전 1:00</strong> 사이에만 가능합니다.
              <br />
              <span className="text-xs text-ink-faint">현재 한국 시각: {formatKstTime(nowMs)} · 작성 중이던 임시 내역은 안전하게 보관됩니다.</span>
            </p>
          </div>
          <form onSubmit={handleChilledAdminUnlock} className="pt-3 border-t border-line space-y-2 text-left">
            <label className="block text-[11px] font-bold text-ink-faint">
              🔑 점장님 PIN으로 임시 해제
            </label>
            <div className="flex gap-2">
              <input
                type="password"
                pattern="[0-9]*"
                inputMode="numeric"
                placeholder="관리자 PIN"
                value={chilledUnlockPin}
                onChange={(e) => {
                  setChilledUnlockPin(e.target.value);
                  setChilledUnlockError('');
                }}
                className="flex-1 h-10 px-3 rounded-xl bg-sunken text-center text-sm tracking-[0.25em] font-mono focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:bg-white"
              />
              <button
                type="submit"
                disabled={!chilledUnlockPin}
                className="px-4 h-10 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold transition-colors disabled:opacity-40 shrink-0"
              >
                해제
              </button>
            </div>
            {chilledUnlockError && (
              <p className="text-xs font-medium text-clay">{chilledUnlockError}</p>
            )}
          </form>
        </div>
      )}

      {selectedCategory === 'CHILLED' && isChilledAllowed && (
        <div className="space-y-4">
          <ChilledChecklistPanel
            products={products}
            existingAudits={audits}
            onFirstCheck={() => {
              try {
                const todayKey = getBusinessDateKey();
                const notifiedKey = localStorage.getItem('albagom_chilled_start_notified_date');
                if (notifiedKey !== todayKey) {
                  localStorage.setItem('albagom_chilled_start_notified_date', todayKey);
                  sendDiscordNotification(
                    `🚀 **[발주 시작]** 근무자(${workerName || '근무자'})가 **❄️ 저온(냉장·냉동)** 체크를 시작했습니다. (${formatKstDateTime()})`
                  );
                }
              } catch {}
            }}
            onAutoSaveChecklist={(items) => {
              if (items.length === 0) return;
              items.forEach((it) => {
                storageService.saveAudit({
                  barcode: it.barcode,
                  productName: it.productName,
                  stockCount: it.stockCount,
                  targetStock: it.targetStock,
                  minOrderQty: it.minOrderQty,
                  photoUrls: [],
                  isUnmapped: false,
                  workerName,
                  vendor: it.vendor || 'chilled',
                  category: it.category || '저온냉장',
                });
              });
              const updated = storageService.getAudits();
              setAudits(updated);
              cloudSyncService.broadcastAudits(updated, 'WORKER');
            }}
            onRemoveAuditBarcodes={(barcodes) => {
              barcodes.forEach((bc) => storageService.deleteAudit(bc));
              const updated = storageService.getAudits();
              setAudits(updated);
              cloudSyncService.broadcastAudits(updated, 'WORKER');
            }}
            onSubmitChecklist={async (items, groupLabel, uncheckedItems) => {
              items.forEach((it) => {
                storageService.saveAudit({
                  barcode: it.barcode,
                  productName: it.productName,
                  stockCount: it.stockCount,
                  targetStock: it.targetStock,
                  minOrderQty: it.minOrderQty,
                  photoUrls: [],
                  isUnmapped: false,
                  workerName,
                  vendor: it.vendor || 'chilled',
                  category: it.category || '저온냉장',
                });
              });
              const updated = storageService.getAudits();
              setAudits(updated);
              cloudSyncService.broadcastAudits(updated, 'WORKER');
              soundManager.playSaveSuccess();

              // 구역별 디스코드 즉시 전송 (근무자는 제외 판단 없이 실사 기준 발주 리스트 작성)
              const evaluated = items.map((it) => {
                const p = storageService.findProduct(it.barcode).product;
                const target = it.targetStock ?? p?.targetStock ?? 1;
                const minQty = it.minOrderQty ?? p?.minOrderQty ?? 1;
                const shortage = Math.max(0, target - it.stockCount);
                const orderQty = shortage > 0 ? Math.ceil(shortage / minQty) * minQty : 0;
                return { ...it, target, minQty, orderQty };
              });
              const itemsToOrder = evaluated.filter((it) => it.orderQty > 0);
              const soldOutCount = itemsToOrder.filter((it) => it.stockCount === 0).length;
              const lowStockCount = itemsToOrder.length - soldOutCount;

              let msg = `✅ **[저온 실사 완료 · ${groupLabel}]** — ${formatKstDateTime()}\n` +
                `• **근무자**: ${workerName || '근무자'}\n` +
                `• **실사 현황**: 총 ${items.length}개 확인 (발주 대상: **${itemsToOrder.length}건** · 🔴 품절 ${soldOutCount} / 🟡 부족 ${lowStockCount})\n` +
                `• **표기**: (현재 재고, 목표 재고 : 발주 수량)\n` +
                `────────────────────────\n`;

              if (itemsToOrder.length === 0) {
                msg += `✨ 모든 품목의 재고가 충분하여 발주 대상 품목이 없습니다.`;
              } else {
                const zoneOrder = [
                  '🥗 쇼케이스 A',
                  '🥛 쇼케이스 B',
                  '🧺 하단 바구니',
                  '🧊 얼음컵 냉동고',
                  '🥶 수직 냉동고 A',
                  '🥶 수직 냉동고 B',
                  '🍞 빵 진열대',
                ];
                const byZone = new Map<string, typeof itemsToOrder>();
                itemsToOrder.forEach((it) => {
                  const z = DEFAULT_CHILLED_CHECKLIST_BARCODES[it.barcode]?.zone || '📦 기타 저온';
                  if (!byZone.has(z)) byZone.set(z, []);
                  byZone.get(z)!.push(it);
                });
                const orderedZones = [
                  ...zoneOrder.filter((z) => byZone.has(z)),
                  ...[...byZone.keys()].filter((z) => !zoneOrder.includes(z)),
                ];
                orderedZones.forEach((z) => {
                  const zItems = byZone.get(z)!;
                  const sorted = [...zItems].sort((a, b) => (a.stockCount === 0 ? 0 : 1) - (b.stockCount === 0 ? 0 : 1));
                  msg += `\n**[${z}]** (${sorted.length}건)\n`;
                  sorted.forEach((it) => {
                    const icon = it.stockCount === 0 ? '🔴' : '🟡';
                    msg += `${icon} **${formatSearchableProductName(it.productName)}** (${it.stockCount}, ${it.target} : **${it.orderQty}**)\n`;
                  });
                });
              }

              sendDiscordNotification(msg);
              const cpNotice = buildCoupangNotice(itemsToOrder);
              if (cpNotice) {
                sendDiscordNotification(cpNotice);
              }
              sendUncheckedDiscordAlert(groupLabel, uncheckedItems, CHILLED_ZONE_FLOW);

              setToastMessage({
                text: `✅ [${groupLabel}] 전송 완료!`,
                sub:
                  uncheckedItems.length > 0
                    ? `총 ${items.length}종 확인 완료 (미체크 ${uncheckedItems.length}종 포함)`
                    : `총 ${items.length}종 확인 완료`,
              });
              setTimeout(() => setToastMessage(null), 4000);
            }}
          />

          <button
            type="button"
            onClick={() => setShowChilledScanner((v) => !v)}
            className="w-full py-3 rounded-2xl bg-surface border border-line text-xs font-bold text-ink-soft hover:text-ink hover:bg-sunken transition-colors"
          >
            {showChilledScanner ? '▲ 보조 바코드 스캐너 접기' : '📷 체크표에 없는 저온 상품 바코드 스캔하기'}
          </button>
          {showChilledScanner && (
            <BarcodeScanner onDetected={handleBarcodeDetected} isPaused={step !== 'IDLE'} />
          )}
        </div>
      )}

      {/* 주류(SPCHAIN) 전용 원터치 사진 체크리스트 — 매 진입 2개 체크 확인 */}
      {selectedCategory === 'SPCHAIN' && (
        <div className="space-y-4">
          {!liquorGatePassed ? (
            <div className="bg-surface border border-blue-200 rounded-3xl p-5 shadow-sm space-y-4">
              <div className="space-y-1">
                <span className="inline-block text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                  🍺 주류 체크 전 확인
                </span>
                <h2 className="text-lg font-extrabold text-ink leading-snug">
                  체크 전 2가지만 확인해 주세요
                </h2>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    soundManager.playScanSuccess();
                    setLiquorCheckRestock((v) => !v);
                  }}
                  className={`w-full flex items-center gap-3 p-3.5 rounded-2xl border text-left transition-all ${
                    liquorCheckRestock
                      ? 'bg-blue-50 border-blue-500 text-blue-900'
                      : 'bg-canvas border-line text-ink hover:bg-sunken'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border-2 text-xs font-extrabold transition-colors ${
                      liquorCheckRestock
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white border-line text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold leading-snug">창고 재고 → 냉장고 먼저 보충</p>
                    <p className="text-[11px] text-ink-soft">중복 발주 방지</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundManager.playScanSuccess();
                    setLiquorCheckLabel((v) => !v);
                  }}
                  className={`w-full flex items-center gap-3 p-3.5 rounded-2xl border text-left transition-all ${
                    liquorCheckLabel
                      ? 'bg-blue-50 border-blue-500 text-blue-900'
                      : 'bg-canvas border-line text-ink hover:bg-sunken'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border-2 text-xs font-extrabold transition-colors ${
                      liquorCheckLabel
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white border-line text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold leading-snug">앞면 라벨이 정면으로 보이게 진열</p>
                  </div>
                </button>
              </div>

              <button
                type="button"
                disabled={!liquorCheckRestock || !liquorCheckLabel}
                onClick={() => {
                  soundManager.playScanSuccess();
                  setLiquorGatePassed(true);
                  try {
                    const todayKey = getBusinessDateKey();
                    const notifiedKey = localStorage.getItem('albagom_liquor_start_notified_date');
                    if (notifiedKey !== todayKey) {
                      localStorage.setItem('albagom_liquor_start_notified_date', todayKey);
                      sendDiscordNotification(
                        `🚀 **[주류 발주 시작 · 보충/진열 확인 완료]** 근무자(${workerName || '근무자'})가 창고 보충·앞면 라벨 정렬을 확인하고 **🍺 주류** 체크를 시작했습니다. (${formatKstDateTime()})`
                      );
                    }
                  } catch {}
                }}
                className={`w-full py-3.5 rounded-2xl font-extrabold text-sm shadow-sm transition-all ${
                  liquorCheckRestock && liquorCheckLabel
                    ? 'bg-blue-600 hover:bg-blue-700 text-white'
                    : 'bg-sunken text-ink-faint cursor-not-allowed'
                }`}
              >
                {liquorCheckRestock && liquorCheckLabel
                  ? '✅ 확인 완료 · 주류 체크 시작하기'
                  : '위 2가지를 체크해 주세요'}
              </button>
            </div>
          ) : (
            <>
              <LiquorChecklistPanel
                products={products}
                existingAudits={audits}
                onFirstCheck={() => {
                  try {
                    const todayKey = getBusinessDateKey();
                    const notifiedKey = localStorage.getItem('albagom_liquor_start_notified_date');
                    if (notifiedKey !== todayKey) {
                      localStorage.setItem('albagom_liquor_start_notified_date', todayKey);
                      sendDiscordNotification(
                        `🚀 **[발주 시작]** 근무자(${workerName || '근무자'})가 **🍺 주류(생필체인)** 체크를 시작했습니다. (${formatKstDateTime()})`
                      );
                    }
                  } catch {}
                }}
                onAutoSaveChecklist={(items) => {
                  if (items.length === 0) return;
                  items.forEach((it) => {
                    storageService.saveAudit({
                      barcode: it.barcode,
                      productName: it.productName,
                      stockCount: it.stockCount,
                      targetStock: it.targetStock,
                      minOrderQty: it.minOrderQty,
                      photoUrls: [],
                      isUnmapped: false,
                      workerName,
                      vendor: it.vendor,
                      category: '주류',
                    });
                  });
                  const updated = storageService.getAudits();
                  setAudits(updated);
                  cloudSyncService.broadcastAudits(updated, 'WORKER');
                }}
                onRemoveAuditBarcodes={(barcodes) => {
                  barcodes.forEach((bc) => storageService.deleteAudit(bc));
                  const updated = storageService.getAudits();
                  setAudits(updated);
                  cloudSyncService.broadcastAudits(updated, 'WORKER');
                }}
                onSubmitChecklist={(items, groupLabel, uncheckedItems) => {
                  items.forEach((it) => {
                    storageService.saveAudit({
                      barcode: it.barcode,
                      productName: it.productName,
                      stockCount: it.stockCount,
                      targetStock: it.targetStock,
                      minOrderQty: it.minOrderQty,
                      photoUrls: [],
                      isUnmapped: false,
                      workerName,
                      vendor: it.vendor,
                      category: '주류',
                    });
                  });
                  const updated = storageService.getAudits();
                  setAudits(updated);
                  cloudSyncService.broadcastAudits(updated, 'WORKER');
                  soundManager.playSaveSuccess();

                  const orderList = items.filter((it) => it.stockCount < it.targetStock);
                  const sufficientCount = items.length - orderList.length;
                  let msg = `✅ **[주류 실사 완료 · ${groupLabel}]**\n`;
                  msg += `• 근무자: ${workerName || '근무자'} (${formatKstDateTime()})\n`;
                  msg += `• 발주 요청: **${orderList.length}종** / 충분: ${sufficientCount}종 (총 ${items.length}종 체크)\n`;
                  if (orderList.length > 0) {
                    msg += `────────────────────────\n`;
                    orderList.forEach((it, idx) => {
                      msg += `${idx + 1}. 🔴 **${formatSearchableProductName(it.productName)}** (1박스 · ${it.minOrderQty}입)\n`;
                    });
                  } else {
                    msg += `• 발주 필요 품목 없음 (전 품목 충분)\n`;
                  }
                  sendDiscordNotification(msg);
                  sendUncheckedDiscordAlert(`주류 · ${groupLabel}`, uncheckedItems);

                  setToastMessage({
                    text: `✅ [${groupLabel}] 완료 및 전송!`,
                    sub:
                      uncheckedItems.length > 0
                        ? `발주 ${orderList.length}종 · 충분 ${sufficientCount}종 · 미체크 ${uncheckedItems.length}종 알림 전송`
                        : `발주 요청 ${orderList.length}종 · 충분 ${sufficientCount}종`,
                  });
                  setTimeout(() => setToastMessage(null), 4000);
                }}
              />

              <button
                type="button"
                onClick={() => setShowLiquorScanner((v) => !v)}
                className="w-full py-3 rounded-2xl bg-surface border border-line text-xs font-bold text-ink-soft hover:text-ink hover:bg-sunken transition-colors"
              >
                {showLiquorScanner ? '▲ 보조 바코드 스캐너 접기' : '📷 체크표에 없는 주류 바코드 스캔하기'}
              </button>
              {showLiquorScanner && (
                <BarcodeScanner onDetected={handleBarcodeDetected} isPaused={step !== 'IDLE'} />
              )}
            </>
          )}
        </div>
      )}

      {/* 상온(YOUNME) 전용: 바코드 스캔 ↔ 빈칸 사진 검색 ↔ 월·목 정기체크 3모드 전환 */}
      {selectedCategory === 'YOUNME' && (() => {
        const bizToday = getBusinessDateKey();
        const bizDow = getBusinessDayOfWeek();
        const curWeekKey = getWeekMondayKey();
        const alreadySubmittedToday = Boolean(
          monThuState &&
          monThuState.weekKey === curWeekKey &&
          (monThuState.monday?.dateKey === bizToday || monThuState.thursday?.dateKey === bizToday)
        );
        const needMonThuBadge = (bizDow === 1 || bizDow === 4) && !alreadySubmittedToday;

        return (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-sunken border border-line">
              <button
                type="button"
                onClick={() => setAmbientSubMode('SCAN')}
                className={`h-10 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 transition-all ${
                  ambientSubMode === 'SCAN'
                    ? 'bg-surface text-sage shadow-xs border border-sage/30'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>스캔</span>
              </button>
              <button
                type="button"
                onClick={() => setAmbientSubMode('SEARCH')}
                className={`h-10 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 transition-all ${
                  ambientSubMode === 'SEARCH'
                    ? 'bg-surface text-sage shadow-xs border border-sage/30'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>사진검색</span>
              </button>
              <button
                type="button"
                onClick={() => setAmbientSubMode('MON_THU')}
                className={`relative h-10 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 transition-all ${
                  ambientSubMode === 'MON_THU'
                    ? 'bg-surface text-sage shadow-xs border border-sage/30'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>월·목체크</span>
                {needMonThuBadge && (
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse absolute top-1.5 right-1.5" />
                )}
              </button>
            </div>

            {ambientSubMode === 'SCAN' ? (
              <BarcodeScanner
                onDetected={handleBarcodeDetected}
                categoryMode="YOUNME"
                isPaused={step !== 'IDLE'}
              />
            ) : ambientSubMode === 'SEARCH' ? (
              <AmbientQuickSearch
                products={products}
                existingAudits={audits}
                onSelectForQuantity={handleBarcodeDetected}
                onPreviewImage={(url, name) => setAmbientPreviewImg({ url, name })}
                onOpenMonThuCheck={() => setAmbientSubMode('MON_THU')}
              />
            ) : (
              <MonThuCheckPanel
                products={products}
                onSubmitMonThuCheck={handleSubmitMonThuCheck}
                onPreviewImage={(url, name) => setAmbientPreviewImg({ url, name })}
                alreadySubmittedToday={alreadySubmittedToday}
              />
            )}
          </div>
        );
      })()}

      {/* 스캔 목록 (상온 전용 — 저온·주류는 위 체크표에서 통합 관리하므로 숨김) */}
      {selectedCategory === 'YOUNME' && (
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-ink-soft">스캔한 재고</h2>
          {filteredAudits.length > 0 && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (confirm('스캔한 목록을 모두 비우시겠습니까?')) {
                    storageService.clearAudits();
                    cloudSyncService.broadcastClear('WORKER');
                    setAudits([]);
                  }
                }}
                className="text-[12px] font-medium text-brick hover:underline"
              >
                목록 비우기
              </button>
              <button
                type="button"
                onClick={handleCompleteAuditAndSend}
                disabled={isSending || filteredAudits.length === 0}
                className="inline-flex items-center gap-1 text-[12px] font-bold text-white bg-sage hover:bg-sage-deep px-3 py-1.5 rounded-full shadow-xs transition-colors disabled:opacity-50"
                title="관리자 화면과 디스코드로 실사 및 발주 리스트를 한번에 전송합니다"
              >
                {isSending ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : sendSuccessMsg ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>{sendSuccessMsg ? '전송 완료' : '실사 완료 전송'}</span>
              </button>
            </div>
          )}
        </div>

        {filteredAudits.length === 0 ? (
          <p className="py-12 text-center text-sm text-ink-faint leading-relaxed text-balance break-keep">
            상품 바코드를 비추면 자동으로 인식합니다
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {filteredAudits.map((item) => {
              const target = item.targetStock ?? 1;
              const isSoldOut = item.stockCount === 0;
              const isShort = item.stockCount > 0 && item.stockCount < target;
              const cleanName = cleanWorkerProductName(item.productName);
              return (
                <li
                  key={item.id}
                  onClick={() => handleBarcodeDetected(item.barcode)}
                  className="py-3 flex items-center gap-3 cursor-pointer hover:bg-sunken active:bg-sunken/80 rounded-2xl px-2.5 -mx-2.5 transition-colors group"
                  title="터치하여 수량 수정"
                >
                  <ProductThumbnail
                    barcode={item.barcode}
                    name={cleanName}
                    vendor={item.vendor}
                    category={item.category}
                    sizeClass="w-11 h-11"
                    onPreview={(url, name) => setAmbientPreviewImg({ url, name })}
                  />

                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] text-ink leading-snug break-keep group-hover:text-sage font-medium transition-colors">
                      {cleanName}
                      {item.isUnmapped && (
                        <span className="ml-1.5 align-middle text-[12px] text-clay">사진</span>
                      )}
                    </p>
                    <p className="mt-0.5 text-[12px] text-ink-faint tabular">
                      {item.barcode} · 목표: {target}개 · {item.updatedAt}
                    </p>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-xl border text-[13px] font-extrabold tabular shrink-0 transition-colors ${
                      isSoldOut
                        ? 'bg-rose-50 border-rose-200 text-rose-700'
                        : isShort
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    }`}
                  >
                    {isSoldOut ? '🔴 0개' : isShort ? `🟡 ${item.stockCount}개` : `🟢 ${item.stockCount}개`}
                  </span>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteAudit(item.id);
                    }}
                    aria-label={`${cleanName} 삭제`}
                    className="w-9 h-9 rounded-full text-ink-faint hover:text-brick hover:bg-brick-soft flex items-center justify-center shrink-0 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {lastSyncTime && filteredAudits.length > 0 && (
          <p className="pt-1 text-[13px] text-ink-faint">마지막 전송 {lastSyncTime}</p>
        )}
      </section>
      )}

      {step === 'PHOTO' && activeBarcode && (
        <PhotoCaptureModal
          barcode={activeBarcode}
          onCaptured={handlePhotoCaptured}
          onSkip={handlePhotoSkipped}
          onClose={handleCloseModals}
        />
      )}

      {step === 'QUANTITY' && activeBarcode && (() => {
          const currentAudit = audits.find(a => a.barcode === activeBarcode);
          return (
            <QuantityModal
              barcode={activeBarcode}
              product={detectedProduct}
              initialQuantity={currentAudit ? currentAudit.stockCount : 1}
              onSave={handleSaveQuantity}
              onClose={handleCloseModals}
            />
          );
        })()}

      {/* 단품 사진 크게 보기 모달 */}
      {ambientPreviewImg && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setAmbientPreviewImg(null)}
        >
          <div
            className="bg-white rounded-3xl p-4 max-w-xs w-full space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-ink truncate">{ambientPreviewImg.name}</p>
              <button
                type="button"
                onClick={() => setAmbientPreviewImg(null)}
                className="w-8 h-8 rounded-full bg-sunken flex items-center justify-center text-ink-soft"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-square bg-white rounded-2xl overflow-hidden flex items-center justify-center">
              <img src={ambientPreviewImg.url} alt={ambientPreviewImg.name} className="w-full h-full object-contain" />
            </div>
          </div>
        </div>
      )}
          </div>
  );
};
