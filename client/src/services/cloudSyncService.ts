import mqtt, { MqttClient } from 'mqtt';
import { AuditItem, OrderHistoryEntry } from '../types';
import { storageService } from './storage';
import { firebaseGet, firebasePut } from './firebaseSync';
import { MonThuCheckState, readLocalMonThuState, writeLocalMonThuState } from '../data/monThuCheckConfig';
import {
  StoreOpsState,
  mergeStoreOpsStates,
  readStoreOpsState,
  trimStoreOpsForSync,
  writeStoreOpsState,
} from './storeOpsStorage';

export interface AuditsSyncMessage {
  type: 'AUDITS_UPDATE' | 'AUDITS_CLEAR' | 'PRODUCTS_UPDATE' | 'PING' | 'PONG' | 'BACKUP_DATA' | 'REQUEST_RESTORE' | 'RESTORE_DATA' | 'FIREBASE_SYNC_PING';
  senderId: string;
  senderRole: 'WORKER' | 'ADMIN';
  storeId: string;
  timestamp: number;
  audits: AuditItem[];
  tombstones?: Record<string, number>;
  clearedAt?: number;
  data?: any;
  subType?: string;
  orderedBarcodes?: string[];
}

export type SyncStatus = 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';

type SyncListener = (audits: AuditItem[], message: AuditsSyncMessage) => void;
type StatusListener = (status: SyncStatus, lastSyncTime?: string) => void;
type VoidListener = () => void;
type AuthListener = (workers: any[]) => void;
type HistoryListener = (history: OrderHistoryEntry[]) => void;
type MonThuListener = (state: MonThuCheckState) => void;
type StoreOpsListener = (state: StoreOpsState) => void;

class CloudSyncService {
  private client: MqttClient | null = null;
  private currentStoreId: string = '1060';
  private mySenderId: string = '';
  private authListeners: Set<AuthListener> = new Set();
  private syncListeners: Set<SyncListener> = new Set();
  private statusListeners: Set<StatusListener> = new Set();
  private clearListeners: Set<VoidListener> = new Set();
  private productsUpdateListeners: Set<VoidListener> = new Set();
  private historyListeners: Set<HistoryListener> = new Set();
  private monThuListeners: Set<MonThuListener> = new Set();
  private storeOpsListeners: Set<StoreOpsListener> = new Set();
  private connectionStatus: SyncStatus = 'DISCONNECTED';
  private lastSyncTime: string = '';
  private pingResolvers: Set<(val: boolean) => void> = new Set();
  private pendingAuditsPayload: AuditsSyncMessage | null = null;
  private pendingAuthList: any[] | null = null;
  private pendingMonThuState: MonThuCheckState | null = null;
  private pendingStoreOpsState: StoreOpsState | null = null;
  private pendingStoreOpsPhotos: StoreOpsState['warehouseSnapshots'] | null = null;
  private pendingStoreOpsPhotosClearAt: number | null = null;
  private currentRole: 'WORKER' | 'ADMIN' = 'WORKER';
  private firebasePollTimer: ReturnType<typeof setInterval> | null = null;
  private lastFirebaseAuditTs: number = 0;
  private lastFirebaseStoreOpsTs: number = 0;
  private lastFirebasePhotosTs: number = 0;
  private lastFirebaseMonThuSig: string = '';
  private lastFirebaseAuthSig: string = '';
  private lastFirebaseHistorySig: string = '';
  private isFirebasePulling: boolean = false;

  constructor() {
    let id = '';
    try {
      id = localStorage.getItem('albagom_device_id') || '';
      if (!id) {
        id = `dev_${Math.random().toString(36).substring(2, 9)}_${Date.now().toString(36)}`;
        localStorage.setItem('albagom_device_id', id);
      }
    } catch {
      id = `dev_${Math.random().toString(36).substring(2, 9)}`;
    }
    this.mySenderId = id;

    // iOS Safari / 모바일 브라우저 백그라운드 복귀 및 화면 켜짐 시 강제 재연결 및 상태 점검
    if (typeof window !== 'undefined') {
      const handleWakeup = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          console.log('[CloudSync] 화면 활성화/온라인 감지 - 실시간 연결 및 최신 상태 강제 동기화');
          if (!this.client || !this.client.connected) {
            this.reconnect();
          } else {
            // 모바일 백그라운드 중 놓친 retained 메시지 즉시 재수신
            this.resyncRetainedState();
          }
        }
      };
      document.addEventListener('visibilitychange', handleWakeup);
      window.addEventListener('pageshow', handleWakeup);
      window.addEventListener('online', handleWakeup);
    }
  }

  public resyncRetainedState() {
    void this.pullFromFirebase(false);
    if (!this.client || !this.client.connected) {
      this.reconnect();
      return;
    }
    const topicSync = `albagom-v2/stores/store_${this.currentStoreId}/audits_sync`;
    this.client.unsubscribe(topicSync, () => {
      this.client?.subscribe(topicSync, { qos: 1 });
    });
  }

  public async pullFromFirebase(auditsOnly: boolean = false): Promise<boolean> {
    if (this.isFirebasePulling) return false;
    this.isFirebasePulling = true;
    try {
      if (auditsOnly) {
        const msg = await firebaseGet<AuditsSyncMessage>(this.currentStoreId, 'audits_sync');
        if (msg && msg.timestamp && msg.timestamp > this.lastFirebaseAuditTs && msg.senderId !== this.mySenderId) {
          this.lastFirebaseAuditTs = msg.timestamp;
          this.applyAuditsSyncMessage(msg);
        }
        return true;
      }

      const storeData = await firebaseGet<Record<string, any>>(this.currentStoreId);
      if (!storeData || typeof storeData !== 'object') return false;

      // 1) 실사 목록 (audits_sync)
      if (storeData.audits_sync && typeof storeData.audits_sync === 'object') {
        const msg = storeData.audits_sync as AuditsSyncMessage;
        if (msg.timestamp && msg.timestamp > this.lastFirebaseAuditTs && msg.senderId !== this.mySenderId) {
          this.lastFirebaseAuditTs = msg.timestamp;
          this.applyAuditsSyncMessage(msg);
        }
      }

      // 2) 근무자 목록 (auth)
      if (Array.isArray(storeData.auth) && storeData.auth.length > 0) {
        const sig = JSON.stringify(storeData.auth);
        if (sig !== this.lastFirebaseAuthSig) {
          this.lastFirebaseAuthSig = sig;
          const settings = storageService.getSettings();
          settings.workers = storeData.auth;
          storageService.saveSettings(settings);
          this.authListeners.forEach((l) => l(storeData.auth));
        }
      }

      // 3) 디스코드 웹훅 설정 (worker_config)
      if (storeData.worker_config && typeof storeData.worker_config === 'object') {
        const cfg = storeData.worker_config;
        const settings = storageService.getSettings();
        let changed = false;
        if (typeof cfg.discordWebhookUrl === 'string' && cfg.discordWebhookUrl.trim() && settings.discordWebhookUrl !== cfg.discordWebhookUrl.trim()) {
          settings.discordWebhookUrl = cfg.discordWebhookUrl.trim();
          changed = true;
        }
        if (typeof cfg.warehouseDiscordWebhookUrl === 'string' && cfg.warehouseDiscordWebhookUrl.trim() && settings.warehouseDiscordWebhookUrl !== cfg.warehouseDiscordWebhookUrl.trim()) {
          settings.warehouseDiscordWebhookUrl = cfg.warehouseDiscordWebhookUrl.trim();
          changed = true;
        }
        if (typeof cfg.tempDiscordWebhookUrl === 'string' && cfg.tempDiscordWebhookUrl.trim() && settings.tempDiscordWebhookUrl !== cfg.tempDiscordWebhookUrl.trim()) {
          settings.tempDiscordWebhookUrl = cfg.tempDiscordWebhookUrl.trim();
          changed = true;
        }
        if (changed) storageService.saveSettings(settings);
      }

      // 4) 월/목 정기체크 (mon_thu_check)
      if (storeData.mon_thu_check && typeof storeData.mon_thu_check === 'object') {
        const remote = storeData.mon_thu_check as MonThuCheckState;
        const sig = JSON.stringify(remote);
        if (sig !== this.lastFirebaseMonThuSig && typeof remote.weekKey === 'string') {
          this.lastFirebaseMonThuSig = sig;
          const local = readLocalMonThuState();
          const isOlderWeek = Boolean(local?.weekKey && remote.weekKey < local.weekKey);
          const isOlderSameWeek = Boolean(
            local?.weekKey === remote.weekKey &&
              Number(local?.updatedAt || 0) > 0 &&
              Number(remote.updatedAt || 0) > 0 &&
              Number(remote.updatedAt) < Number(local?.updatedAt)
          );
          if (!isOlderWeek && !isOlderSameWeek) {
            writeLocalMonThuState(remote);
            this.monThuListeners.forEach((l) => l(remote));
          }
        }
      }

      // 5) 매장 운영 일지 (store_ops)
      if (storeData.store_ops && typeof storeData.store_ops === 'object') {
        const remoteOps = storeData.store_ops as StoreOpsState;
        const remoteTs = remoteOps.updatedAt || 0;
        if (remoteTs > this.lastFirebaseStoreOpsTs) {
          this.lastFirebaseStoreOpsTs = remoteTs;
          const merged = mergeStoreOpsStates(readStoreOpsState(), remoteOps);
          writeStoreOpsState(merged);
          this.storeOpsListeners.forEach((l) => l(merged));
        }
      }

      // 6) 창고 사진 스냅샷 (store_ops_photos)
      if (storeData.store_ops_photos && typeof storeData.store_ops_photos === 'object') {
        const photoMsg = storeData.store_ops_photos;
        const remoteTs = photoMsg.updatedAt || photoMsg.clearedAt || 0;
        if (remoteTs > this.lastFirebasePhotosTs) {
          this.lastFirebasePhotosTs = remoteTs;
          const local = readStoreOpsState();
          const localClear = local.photosClearedAt || 0;
          const remoteClear = photoMsg.clearedAt || 0;
          if (remoteClear > localClear) {
            const nextState: StoreOpsState = { ...local, warehouseSnapshots: {}, photosClearedAt: remoteClear };
            writeStoreOpsState(nextState);
            this.storeOpsListeners.forEach((l) => l(nextState));
          } else if (photoMsg.warehouseSnapshots && typeof photoMsg.warehouseSnapshots === 'object' && remoteTs >= localClear) {
            const nextState: StoreOpsState = {
              ...local,
              warehouseSnapshots: { ...local.warehouseSnapshots, ...photoMsg.warehouseSnapshots },
            };
            writeStoreOpsState(nextState);
            this.storeOpsListeners.forEach((l) => l(nextState));
          }
        }
      }

      // 7) 발주 이력 (history)
      if (Array.isArray(storeData.history) && storeData.history.length > 0) {
        const sig = `${storeData.history.length}:${storeData.history[0]?.id || ''}`;
        if (sig !== this.lastFirebaseHistorySig) {
          this.lastFirebaseHistorySig = sig;
          storageService.saveOrderHistory(storeData.history);
          this.historyListeners.forEach((l) => l(storeData.history));
        }
      }

      if (this.connectionStatus !== 'CONNECTED') {
        this.lastSyncTime = new Date().toLocaleTimeString('ko-KR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
        this.notifyStatus('CONNECTED');
      }
      return true;
    } catch (e) {
      console.warn('[FirebaseSync] 전체 동기화 오류:', e);
      return false;
    } finally {
      this.isFirebasePulling = false;
    }
  }

  public reconnect() {
    this.disconnect();
    this.connect(this.currentStoreId, this.currentRole);
  }

  public getSenderId(): string {
    return this.mySenderId;
  }

  public getStatus(): SyncStatus {
    return this.connectionStatus;
  }

  public getLastSyncTime(): string {
    return this.lastSyncTime;
  }

  public onAuthUpdate(listener: AuthListener) {
    this.authListeners.add(listener);
    return () => this.authListeners.delete(listener);
  }

  public onSync(listener: SyncListener): () => void {
    this.syncListeners.add(listener);
    return () => this.syncListeners.delete(listener);
  }

  public onClearCommand(listener: VoidListener): () => void {
    this.clearListeners.add(listener);
    return () => this.clearListeners.delete(listener);
  }

  public onProductsUpdate(listener: VoidListener): () => void {
    this.productsUpdateListeners.add(listener);
    return () => this.productsUpdateListeners.delete(listener);
  }

  public onHistoryUpdate(listener: HistoryListener): () => void {
    this.historyListeners.add(listener);
    return () => this.historyListeners.delete(listener);
  }

  public onMonThuCheckUpdate(listener: MonThuListener): () => void {
    this.monThuListeners.add(listener);
    return () => this.monThuListeners.delete(listener);
  }

  public onStoreOpsUpdate(listener: StoreOpsListener): () => void {
    this.storeOpsListeners.add(listener);
    return () => this.storeOpsListeners.delete(listener);
  }

  public onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.connectionStatus, this.lastSyncTime);
    return () => this.statusListeners.delete(listener);
  }

  private notifyStatus(status: SyncStatus) {
    this.connectionStatus = status;
    this.statusListeners.forEach((listener) => listener(status, this.lastSyncTime));
  }

  private notifySync(audits: AuditItem[], message: AuditsSyncMessage) {
    this.lastSyncTime = new Date().toLocaleTimeString('ko-KR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    this.notifyStatus('CONNECTED');
    this.syncListeners.forEach((listener) => listener(audits, message));
  }

  public connect(storeId?: string, role: 'WORKER' | 'ADMIN' = 'WORKER') {
    this.currentRole = role;
    const targetStoreId = storeId || storageService.getSettings().younmeId || '1060';
    this.currentStoreId = targetStoreId;

    // 1) 구글 Firebase Realtime Database에서 즉시 최신 데이터 로드 + 20초 주기 안전 폴링 시작
    void this.pullFromFirebase(false);
    if (!this.firebasePollTimer && typeof window !== 'undefined') {
      this.firebasePollTimer = setInterval(() => {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
          void this.pullFromFirebase(false);
        }
      }, 20000);
    }

    if (this.client && this.client.connected) {
      return;
    }

    if (this.client) {
      try { this.client.end(true); } catch(e) {}
      this.client = null;
    }

    this.notifyStatus('CONNECTING');

    const topicSync = `albagom-v2/stores/store_${this.currentStoreId}/audits_sync`;
    const brokerUrl = 'wss://broker.emqx.io:8084/mqtt';

    const clientId = `web_${role.toLowerCase()}_${this.mySenderId}_${Math.random().toString(16).substring(2, 6)}`;

    try {
      this.client = mqtt.connect(brokerUrl, {
        clientId,
        clean: true,
        connectTimeout: 6000,
        reconnectPeriod: 2000,
        keepalive: 15, // 모바일 망 끊김 감지 및 방지용 15초 keepalive
      });

      this.client.on('connect', () => {
        this.notifyStatus('CONNECTED');
        this.client?.subscribe(topicSync, { qos: 1 });
        this.client?.subscribe(`albagom-v2/stores/store_${this.currentStoreId}/products_sync`, { qos: 1 });
        this.client?.subscribe(`albagom-v2/sync/store_${this.currentStoreId}/history`, { qos: 1 });
        this.client?.subscribe(`albagom-v2/sync/store_${this.currentStoreId}/mon_thu_check`, { qos: 1 });
        this.client?.subscribe(`albagom-v2/sync/store_${this.currentStoreId}/store_ops`, { qos: 1 });
        this.client?.subscribe(`albagom-v2/sync/store_${this.currentStoreId}/store_ops_photos`, { qos: 1 });
        this.client?.subscribe(`albagom-v2/sync/store_${this.currentStoreId}/worker_config`, { qos: 1 });
        this.client?.subscribe(`albagom-v2/sync/store_${this.currentStoreId}/auth`, { qos: 1 }, (err) => {
          if (err) {
            console.error('[CloudSync] 토픽 구독 실패:', err);
            this.notifyStatus('ERROR');
          }
        });

        if (this.pendingAuthList) {
          const authTopic = `albagom-v2/sync/store_${this.currentStoreId}/auth`;
          this.client?.publish(authTopic, JSON.stringify(this.pendingAuthList), { qos: 1, retain: true }, (err) => {
            if (!err) this.pendingAuthList = null;
          });
        } else if (role === 'ADMIN') {
          // 공용 EMQX 브로커 재시작으로 retained auth / worker_config가 증발했을 때 관리자 접속 시 자동 복구
          const localSettings = storageService.getSettings();
          const localWorkers = localSettings.workers;
          if (Array.isArray(localWorkers) && localWorkers.length > 0) {
            const authTopic = `albagom-v2/sync/store_${this.currentStoreId}/auth`;
            this.client?.publish(authTopic, JSON.stringify(localWorkers), { qos: 1, retain: true });
          }
          if (
            localSettings.discordWebhookUrl?.trim() &&
            localSettings.warehouseDiscordWebhookUrl?.trim() &&
            localSettings.tempDiscordWebhookUrl?.trim()
          ) {
            const workerCfgTopic = `albagom-v2/sync/store_${this.currentStoreId}/worker_config`;
            this.client?.publish(
              workerCfgTopic,
              JSON.stringify({
                discordWebhookUrl: localSettings.discordWebhookUrl.trim(),
                warehouseDiscordWebhookUrl: localSettings.warehouseDiscordWebhookUrl.trim(),
                tempDiscordWebhookUrl: localSettings.tempDiscordWebhookUrl.trim(),
                updatedAt: Date.now(),
              }),
              { qos: 1, retain: true }
            );
          }
        }

        if (this.pendingAuditsPayload) {
          const payloadToSend = JSON.stringify(this.pendingAuditsPayload);
          this.client?.publish(topicSync, payloadToSend, { qos: 1, retain: true }, (err) => {
            if (!err) {
              console.log('[CloudSync] 대기 중이던 실사 데이터 자동 전송 완료!');
              this.pendingAuditsPayload = null;
            }
          });
        }

        if (this.pendingMonThuState) {
          const monThuTopic = `albagom-v2/sync/store_${this.currentStoreId}/mon_thu_check`;
          this.client?.publish(monThuTopic, JSON.stringify(this.pendingMonThuState), { qos: 1, retain: true }, (err) => {
            if (!err) {
              console.log('[CloudSync] 대기 중이던 월·목 정기체크 데이터 자동 전송 완료!');
              this.pendingMonThuState = null;
            }
          });
        }

        if (this.pendingStoreOpsState) {
          const opsTopic = `albagom-v2/sync/store_${this.currentStoreId}/store_ops`;
          const litePayload = trimStoreOpsForSync(this.pendingStoreOpsState);
          this.client?.publish(opsTopic, JSON.stringify(litePayload), { qos: 1, retain: true }, (err) => {
            if (!err) {
              this.pendingStoreOpsState = null;
            }
          });
        }

        if (this.pendingStoreOpsPhotosClearAt) {
          const photosTopic = `albagom-v2/sync/store_${this.currentStoreId}/store_ops_photos`;
          const clearTs = this.pendingStoreOpsPhotosClearAt;
          this.client?.publish(
            photosTopic,
            JSON.stringify({ warehouseSnapshots: {}, clearedAt: clearTs, updatedAt: clearTs }),
            { qos: 1, retain: true },
            (err) => {
              if (!err) {
                this.pendingStoreOpsPhotosClearAt = null;
              }
            }
          );
        } else if (this.pendingStoreOpsPhotos) {
          const photosTopic = `albagom-v2/sync/store_${this.currentStoreId}/store_ops_photos`;
          const clearedAt = readStoreOpsState().photosClearedAt || 0;
          this.client?.publish(
            photosTopic,
            JSON.stringify({ warehouseSnapshots: this.pendingStoreOpsPhotos, clearedAt, updatedAt: Date.now() }),
            { qos: 1, retain: true },
            (err) => {
              if (!err) {
                this.pendingStoreOpsPhotos = null;
              }
            }
          );
        }
      });

      this.client.on('message', (topic, payload) => {
        const authTopic = `albagom-v2/sync/store_${this.currentStoreId}/auth`;
        const prodTopic = `albagom-v2/stores/store_${this.currentStoreId}/products_sync`;
        if (topic === prodTopic) {
          try {
            const msg = JSON.parse(payload.toString());
            if (msg.senderId === this.mySenderId) return;
            const prodList = Array.isArray(msg.patch)
              ? msg.patch
              : (msg.data?.products || (Array.isArray(msg) ? msg : null));
            if (prodList && Array.isArray(prodList)) {
              const local = storageService.getProducts();
              const customized = storageService.getCustomizedSettings();
              const map = new Map();
              local.forEach((p) => map.set(p.barcode, p));
              prodList.forEach((p: any) => {
                const ex = map.get(p.barcode);
                const c = customized[p.barcode];
                const exIsCp = ex?.name && (ex.name.startsWith('CP]') || ex.name.includes('쿠팡]'));
                const pIsCp = p.name && (p.name.startsWith('CP]') || p.name.includes('쿠팡]'));
                const baseName = (exIsCp && !pIsCp) ? ex.name : (p.name || ex?.name);
                // 수신된 최신 마스터(p)의 목표재고/검토상태가 구형 로컬 캐시(ex)를 갱신하도록 병합
                // (현재 기기에서 직접 수정한 항목은 아래 customized 분기에서 보호)
                const base = ex ? { ...ex, ...p, name: baseName } : p;
                if (c) {
                  map.set(p.barcode, {
                    ...base,
                    name: (c.name && c.name.trim()) ? c.name : base.name,
                    targetStock: c.targetStock !== undefined ? c.targetStock : base.targetStock,
                    minOrderQty: c.minOrderQty !== undefined ? c.minOrderQty : base.minOrderQty,
                    reviewStatus: c.reviewStatus || base.reviewStatus,
                    updatedAt: c.updatedAt || base.updatedAt,
                  });
                } else {
                  map.set(p.barcode, base);
                }
              });
              const merged = Array.from(map.values());
              storageService.saveProducts(merged, false);
              this.productsUpdateListeners.forEach(l => l());
            }
          } catch (e) {
            console.error('Products sync parse error:', e);
          }
          return;
        }

        if (topic === authTopic) {
          try {
            const workers = JSON.parse(payload.toString());
            this.authListeners.forEach(l => l(workers));
          } catch (e) {
            console.error('Auth parse error:', e);
          }
          return;
        }

        const histTopic = `albagom-v2/sync/store_${this.currentStoreId}/history`;
        if (topic === histTopic) {
          try {
            const histData = JSON.parse(payload.toString());
            const list = Array.isArray(histData) ? histData : (histData.history || []);
            if (Array.isArray(list)) {
              storageService.saveOrderHistory(list, false);
              this.historyListeners.forEach(l => l(list));
            }
          } catch (e) {
            console.error('History parse error:', e);
          }
          return;
        }

        const monThuTopic = `albagom-v2/sync/store_${this.currentStoreId}/mon_thu_check`;
        if (topic === monThuTopic) {
          try {
            const parsed = JSON.parse(payload.toString()) as MonThuCheckState;
            if (parsed && typeof parsed.weekKey === 'string') {
              const local = readLocalMonThuState();
              const isOlderWeek = Boolean(local?.weekKey && parsed.weekKey < local.weekKey);
              const isOlderSameWeek = Boolean(
                local?.weekKey === parsed.weekKey &&
                  Number(local?.updatedAt || 0) > 0 &&
                  Number(parsed.updatedAt || 0) > 0 &&
                  Number(parsed.updatedAt) < Number(local?.updatedAt)
              );
              if (!isOlderWeek && !isOlderSameWeek) {
                writeLocalMonThuState(parsed);
                this.monThuListeners.forEach((l) => l(parsed));
              }
            }
          } catch (e) {
            console.error('MonThuCheck parse error:', e);
          }
          return;
        }

        const storeOpsTopic = `albagom-v2/sync/store_${this.currentStoreId}/store_ops`;
        if (topic === storeOpsTopic) {
          try {
            const parsed = JSON.parse(payload.toString()) as StoreOpsState;
            if (parsed && typeof parsed === 'object') {
              const merged = mergeStoreOpsStates(readStoreOpsState(), parsed);
              writeStoreOpsState(merged);
              this.storeOpsListeners.forEach((l) => l(merged));
            }
          } catch (e) {
            console.error('StoreOps parse error:', e);
          }
          return;
        }

        const storeOpsPhotosTopic = `albagom-v2/sync/store_${this.currentStoreId}/store_ops_photos`;
        if (topic === storeOpsPhotosTopic) {
          try {
            const parsed = JSON.parse(payload.toString());
            const incomingClearedAt = typeof parsed?.clearedAt === 'number' ? parsed.clearedAt : 0;
            const snaps = parsed?.warehouseSnapshots || (incomingClearedAt ? {} : parsed);
            if (snaps && typeof snaps === 'object') {
              const current = readStoreOpsState();
              const effectiveClearedAt = Math.max(current.photosClearedAt || 0, incomingClearedAt);
              const merged = mergeStoreOpsStates(current, {
                attendance: [],
                tempLogs: [],
                warehouseSnapshots: snaps,
                warehouseAlerts: [],
                photosClearedAt: effectiveClearedAt,
                updatedAt: parsed?.updatedAt || Date.now(),
              });
              writeStoreOpsState(merged);
              this.storeOpsListeners.forEach((l) => l(merged));
            }
          } catch (e) {
            console.error('StoreOpsPhotos parse error:', e);
          }
          return;
        }

        const workerCfgTopic = `albagom-v2/sync/store_${this.currentStoreId}/worker_config`;
        if (topic === workerCfgTopic) {
          try {
            const parsed = JSON.parse(payload.toString());
            const currentSettings = storageService.getSettings();
            const patch: Record<string, string> = {};
            const incomingUrl = typeof parsed?.discordWebhookUrl === 'string' ? parsed.discordWebhookUrl.trim() : '';
            if (incomingUrl.startsWith('https://discord.com/api/webhooks/') && (currentSettings.discordWebhookUrl || '').trim() !== incomingUrl) {
              patch.discordWebhookUrl = incomingUrl;
            }
            const incomingWhUrl = typeof parsed?.warehouseDiscordWebhookUrl === 'string' ? parsed.warehouseDiscordWebhookUrl.trim() : '';
            if (incomingWhUrl.startsWith('https://discord.com/api/webhooks/') && (currentSettings.warehouseDiscordWebhookUrl || '').trim() !== incomingWhUrl) {
              patch.warehouseDiscordWebhookUrl = incomingWhUrl;
            }
            const incomingTempUrl = typeof parsed?.tempDiscordWebhookUrl === 'string' ? parsed.tempDiscordWebhookUrl.trim() : '';
            if (incomingTempUrl.startsWith('https://discord.com/api/webhooks/') && (currentSettings.tempDiscordWebhookUrl || '').trim() !== incomingTempUrl) {
              patch.tempDiscordWebhookUrl = incomingTempUrl;
            }
            if (Object.keys(patch).length > 0) {
              storageService.saveSettings(patch);
              console.log('[CloudSync] 디스코드 웹훅 주소 자동 동기화 완료');
            }
          } catch (e) {
            console.error('WorkerConfig parse error:', e);
          }
          return;
        }

        if (topic !== topicSync) return;
        try {
          const msg: AuditsSyncMessage = JSON.parse(payload.toString());
          if (msg.senderId === this.mySenderId || (msg.senderId === 'REST_API' && msg.subType !== 'FORCE_RESTORE')) {
            return;
          }
          if (msg.type === 'FIREBASE_SYNC_PING') {
            void this.pullFromFirebase(true);
            return;
          }
          if (msg.timestamp && msg.timestamp > this.lastFirebaseAuditTs) {
            this.lastFirebaseAuditTs = msg.timestamp;
          }
          this.applyAuditsSyncMessage(msg);
        } catch (e) {
          console.error('[CloudSync] 메시지 수신 파싱 오류:', e);
        }
      });

      this.client.on('error', (err) => {
        console.error('[CloudSync] 클라이언트 오류:', err);
        this.notifyStatus('ERROR');
      });

      this.client.on('offline', () => {
        this.notifyStatus('DISCONNECTED');
      });

      this.client.on('reconnect', () => {
        this.notifyStatus('CONNECTING');
      });
    } catch (err) {
      console.error('[CloudSync] 연결 시도 오류:', err);
      this.notifyStatus('ERROR');
    }
  }

  private applyAuditsSyncMessage(msg: AuditsSyncMessage) {
    if (msg.type === 'PONG') {
      this.pingResolvers.forEach((res) => res(true));
      this.pingResolvers.clear();
      return;
    }

    if (msg.type === 'RESTORE_DATA' && msg.data) {
      if (msg.data.products) storageService.saveProducts(msg.data.products);
      if (msg.data.settings) storageService.saveSettings(msg.data.settings);
      if (msg.data.aliases) storageService.saveAliases(msg.data.aliases);
      if (msg.data.orderHistory) storageService.saveOrderHistory(msg.data.orderHistory);
      this.productsUpdateListeners.forEach((l) => l());
      alert('봇으로부터 백업 데이터를 성공적으로 복원했습니다!');
      /* reload prevented */
    } else if (msg.type === 'PRODUCTS_UPDATE') {
      this.productsUpdateListeners.forEach((l) => l());
    } else if (msg.type === 'AUDITS_UPDATE') {
      const localClearedBefore = storageService.getLastClearedAt();
      const remoteClearedAt = typeof msg.clearedAt === 'number' ? msg.clearedAt : 0;
      const effectiveClearedAt = storageService.mergeLastClearedAt(remoteClearedAt);
      if (msg.timestamp && localClearedBefore > 0 && msg.timestamp < localClearedBefore - 5000 && remoteClearedAt < localClearedBefore) {
        console.log('[CloudSync] 무시됨: 로컬 목록 비우기 이전 시각의 구형 실사 메시지');
        this.broadcastAudits(storageService.getAudits(), this.currentRole);
        return;
      }
      const validAudits = (msg.audits || []).map((a: any) => {
        const itemObj = { ...a };
        const { product } = storageService.findProduct(itemObj.barcode);
        if (product && product.name && product.name !== '미등록 상품') {
          return {
            ...itemObj,
            productName: product.name,
            isUnmapped: false,
            targetStock: (product.targetStock !== undefined && product.targetStock !== null)
              ? product.targetStock
              : (itemObj.targetStock || 1),
            minOrderQty: (product.minOrderQty !== undefined && product.minOrderQty !== null)
              ? product.minOrderQty
              : (itemObj.minOrderQty || 1),
          };
        }
        return itemObj;
      });
      if (msg.subType === 'ORDER_COMPLETED' && Array.isArray(msg.orderedBarcodes)) {
        const orderedSet = new Set(msg.orderedBarcodes);
        const current = storageService.getAudits();
        const remaining = current.filter((a: any) => !orderedSet.has(a.barcode));
        msg.orderedBarcodes.forEach((b: string) => storageService.recordDeletedTombstone(b));
        storageService.saveAudits(remaining);
        this.notifySync(remaining, msg);
        return;
      }

      const isWorkerDevice = this.currentRole === 'WORKER';
      const isIncomingFromWorker = msg.senderRole === 'WORKER';
      const mergedAudits = storageService.mergeAudits(
        validAudits,
        isWorkerDevice,
        isIncomingFromWorker,
        msg.tombstones,
        remoteClearedAt
      );
      this.notifySync(mergedAudits, msg);

      const toSig = (arr: AuditItem[]) =>
        arr
          .map((a) => `${a.barcode}:${a.id}:${a.stockCount}`)
          .sort()
          .join('|');
      const remoteFilteredSig = toSig(validAudits);
      const mergedSig = toSig(mergedAudits);
      const localTombstones = storageService.getDeletedTombstones();
      const remoteTombstones = msg.tombstones || {};
      const hasNewerTombstone = Object.entries(localTombstones).some(
        ([bc, ts]) => ts > (remoteTombstones[bc] || 0)
      );
      const hasNewerClear = effectiveClearedAt > remoteClearedAt;

      if (mergedSig !== remoteFilteredSig || hasNewerTombstone || hasNewerClear) {
        console.log(`[CloudSync] 상태 차이 감지(${this.currentRole}) -> 통합 최신 상태 재동기화 (${validAudits.length}건 -> ${mergedAudits.length}건)`);
        this.broadcastAudits(mergedAudits, this.currentRole);
      }
    } else if (msg.type === 'AUDITS_CLEAR') {
      const clearedAt = storageService.mergeLastClearedAt((msg as any).clearedAt || msg.timestamp || Date.now());
      const local = storageService.getAudits();
      const newerItems = local.filter((a) => (parseInt(a.id, 10) || 0) > clearedAt);
      if (newerItems.length > 0) {
        storageService.saveAudits(newerItems);
        this.notifySync(newerItems, msg);
        this.broadcastAudits(newerItems, this.currentRole);
        return;
      }
      storageService.clearAudits('REMOTE_CLEAR', false);
      this.clearListeners.forEach((l) => l());
      this.notifySync([], msg);
    }
  }

  
  public checkBotAlive(timeoutMs = 3000): Promise<boolean> {
    return new Promise(resolve => {
      if (!this.client || !this.client.connected) {
        resolve(false);
        return;
      }
      
      const timeout = setTimeout(() => {
        this.pingResolvers.delete(resolve);
        resolve(false);
      }, timeoutMs);
      
      this.pingResolvers.add((val) => {
        clearTimeout(timeout);
        this.pingResolvers.delete(resolve);
        resolve(val);
      });
      
      const topicSync = `albagom-v2/stores/store_${this.currentStoreId}/audits_sync`;
      const payload = {
        type: 'PING',
        senderId: this.mySenderId,
        senderRole: 'WORKER',
        storeId: this.currentStoreId,
        timestamp: Date.now(),
        audits: [],
      };
      
      this.client.publish(topicSync, JSON.stringify(payload), { qos: 1 });
    });
  }

  public broadcastAudits(audits: AuditItem[], role: 'WORKER' | 'ADMIN' = 'WORKER'): Promise<boolean> {
    return new Promise((resolve) => {
      const topicSync = `albagom-v2/stores/store_${this.currentStoreId}/audits_sync`;

      let safeAudits = audits;
      try {
        if (JSON.stringify(audits).length > 90000) {
          safeAudits = audits.map(a => a.photoUrls && a.photoUrls.length > 1 ? { ...a, photoUrls: [a.photoUrls[0]] } : a);
          if (JSON.stringify(safeAudits).length > 120000) {
            safeAudits = safeAudits.map(a => a.photoUrls && a.photoUrls.length > 0 ? { ...a, photoUrls: [] } : a);
          }
        }
      } catch (e) {}

      const tombstones = storageService.getDeletedTombstones();
      const clearedAt = storageService.getLastClearedAt();
      const payload: AuditsSyncMessage = {
        type: 'AUDITS_UPDATE',
        senderId: this.mySenderId,
        senderRole: role,
        storeId: this.currentStoreId,
        timestamp: Date.now(),
        audits: safeAudits,
        tombstones,
        clearedAt,
      };

      this.pendingAuditsPayload = payload;
      this.lastFirebaseAuditTs = payload.timestamp;

      // PC 로컬 봇 서버(localhost:3001)에도 직접 보존 (PC 브라우저인 경우)
      try {
        if (typeof window !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
          fetch('http://localhost:3001/api/audits', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audits, tombstones, clearedAt, senderId: this.mySenderId, senderRole: role }),
          }).catch(() => {});
        }
      } catch(e) {}

      // 1) 구글 Firebase Realtime Database에 최우선 영구 저장 (용량 제한·공용 브로커 유실 원천 차단)
      const fbPromise = firebasePut(this.currentStoreId, 'audits_sync', payload);

      // 2) MQTT 실시간 푸시: 3KB 초과 시 초경량 FIREBASE_SYNC_PING으로 알림만 전송하여 즉시 동기화 트리거
      const payloadStr = JSON.stringify(payload);
      const mqttBody =
        payloadStr.length <= 3000
          ? payloadStr
          : JSON.stringify({
              type: 'FIREBASE_SYNC_PING',
              senderId: this.mySenderId,
              senderRole: role,
              storeId: this.currentStoreId,
              timestamp: payload.timestamp,
              audits: [],
            });
      const mqttRetain = payloadStr.length <= 3000;

      if (this.client && this.client.connected) {
        this.client.publish(topicSync, mqttBody, { qos: 1, retain: mqttRetain }, () => {});
      }

      fbPromise.then((fbOk) => {
        if (fbOk) {
          this.pendingAuditsPayload = null;
          this.lastSyncTime = new Date().toLocaleTimeString('ko-KR', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          this.notifyStatus('CONNECTED');
          resolve(true);
          return;
        }
        // Firebase 실패 시 기존 MQTT 경로로 폴백
        if (this.client && this.client.connected) {
          this.client.publish(topicSync, payloadStr, { qos: 1, retain: true }, (err) => {
            if (!err) {
              this.pendingAuditsPayload = null;
              this.lastSyncTime = new Date().toLocaleTimeString('ko-KR', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });
              this.notifyStatus('CONNECTED');
              resolve(true);
            } else {
              resolve(false);
            }
          });
        } else {
          this.connect(this.currentStoreId, role);
          resolve(false);
        }
      });
    });
  }

    public broadcastBackup(): void {
    if (!this.client || !this.client.connected) return;
    const topicSync = 'albagom-v2/stores/store_' + this.currentStoreId + '/audits_sync';
    const payload = {
      type: 'BACKUP_DATA',
      senderId: this.mySenderId,
      senderRole: 'ADMIN',
      storeId: this.currentStoreId,
      timestamp: Date.now(),
      audits: storageService.getAudits(),
      data: {
        products: storageService.getProducts(),
        settings: storageService.getSettings(),
        aliases: storageService.getAliases(),
        orderHistory: storageService.getOrderHistory(),
      }
    };
    this.client.publish(topicSync, JSON.stringify(payload), { qos: 1, retain: false });
  }

  public requestRestore(): void {
    if (!this.client || !this.client.connected) return;
    const topicSync = 'albagom-v2/stores/store_' + this.currentStoreId + '/audits_sync';
    const payload = {
      type: 'REQUEST_RESTORE',
      senderId: this.mySenderId,
      senderRole: 'ADMIN',
      storeId: this.currentStoreId,
      timestamp: Date.now(),
      audits: [],
    };
    this.client.publish(topicSync, JSON.stringify(payload), { qos: 1 });
  }

  public broadcastProductsUpdate(role: 'WORKER' | 'ADMIN' = 'ADMIN', changedProducts?: any[]): Promise<boolean> {
    return new Promise((resolve) => {
      const topicSync = `albagom-v2/stores/store_${this.currentStoreId}/audits_sync`;
      const prodTopic = `albagom-v2/stores/store_${this.currentStoreId}/products_sync`;

      if (!this.client || !this.client.connected) {
        resolve(false);
        return;
      }

      // 1. 변경된 상품이 지정된 경우 초경량 패치(~250B)로 즉시 발행 (공용 MQTT 브로커 패킷 크기 제한 우회)
      try {
        if (Array.isArray(changedProducts) && changedProducts.length > 0 && changedProducts.length <= 50) {
          this.client.publish(prodTopic, JSON.stringify({
            senderId: this.mySenderId,
            patch: changedProducts,
            timestamp: Date.now(),
          }), { qos: 1, retain: false });
        } else {
          // 전체 동기화 시에도 400KB 초과 패킷 손실 방지를 위해 최근 수정된(updatedAt/reviewStatus) 상품 위주 패치 전송
          const products = storageService.getProducts();
          const recentlyEdited = products.filter((p) => p.updatedAt || p.reviewStatus);
          if (recentlyEdited.length > 0 && recentlyEdited.length <= 200) {
            this.client.publish(prodTopic, JSON.stringify({
              senderId: this.mySenderId,
              patch: recentlyEdited,
              timestamp: Date.now(),
            }), { qos: 1, retain: false });
          } else {
            this.client.publish(prodTopic, JSON.stringify({
              senderId: this.mySenderId,
              data: { products },
              timestamp: Date.now(),
            }), { qos: 1, retain: true });
          }
        }
      } catch (e) {
        console.error('[CloudSync] products_sync 발행 오류:', e);
      }

      // 2. Also notify via audits_sync without retain so real audits are not wiped
      const payload: AuditsSyncMessage = {
        type: 'PRODUCTS_UPDATE',
        senderId: this.mySenderId,
        senderRole: role,
        storeId: this.currentStoreId,
        timestamp: Date.now(),
        audits: storageService.getAudits(),
      };

      this.client.publish(topicSync, JSON.stringify(payload), { qos: 1, retain: false }, (err) => {
        if (err) {
          console.error('[CloudSync] 상품 업데이트 발행 실패:', err);
          resolve(false);
        } else {
          resolve(true);
        }
      });
    });
  }

  public broadcastClear(role: 'WORKER' | 'ADMIN' = 'ADMIN'): Promise<boolean> {
    return new Promise((resolve) => {
      const topicSync = `albagom-v2/stores/store_${this.currentStoreId}/audits_sync`;
      const clearedAt = Date.now();
      try { localStorage.setItem('albagom_last_cleared_at', clearedAt.toString()); } catch(e){}
      const payload: AuditsSyncMessage = {
        type: 'AUDITS_CLEAR',
        senderId: this.mySenderId,
        senderRole: role,
        storeId: this.currentStoreId,
        timestamp: clearedAt,
        clearedAt: clearedAt,
        tombstones: storageService.getDeletedTombstones(),
        audits: [],
      };

      this.pendingAuditsPayload = payload;
      this.lastFirebaseAuditTs = clearedAt;

      const fbPromise = firebasePut(this.currentStoreId, 'audits_sync', payload);
      if (this.client && this.client.connected) {
        this.client.publish(topicSync, JSON.stringify(payload), { qos: 1, retain: true }, () => {});
      }

      fbPromise.then((fbOk) => {
        if (fbOk) {
          this.pendingAuditsPayload = null;
          resolve(true);
        } else if (this.client && this.client.connected) {
          this.pendingAuditsPayload = null;
          resolve(true);
        } else {
          this.connect(this.currentStoreId, role);
          resolve(false);
        }
      });
    });
  }

  public publishAuthList(workers: any[]) {
    this.pendingAuthList = workers;
    this.lastFirebaseAuthSig = JSON.stringify(workers);
    void firebasePut(this.currentStoreId, 'auth', workers);
    if (!this.client || !this.client.connected) return;
    const topic = `albagom-v2/sync/store_${this.currentStoreId}/auth`;
    this.client.publish(topic, JSON.stringify(workers), { qos: 1, retain: true }, (err) => {
      if (!err) this.pendingAuthList = null;
    });
  }

  public resyncAuth() {
    void this.pullFromFirebase(false);
    if (!this.client || !this.client.connected) {
      this.reconnect();
      return;
    }
    const authTopic = `albagom-v2/sync/store_${this.currentStoreId}/auth`;
    this.client.unsubscribe(authTopic, () => {
      this.client?.subscribe(authTopic, { qos: 1 });
    });
  }

  public broadcastOrderHistory(history: OrderHistoryEntry[]) {
    if (Array.isArray(history) && history.length > 0) {
      this.lastFirebaseHistorySig = `${history.length}:${history[0]?.id || ''}`;
      void firebasePut(this.currentStoreId, 'history', history.slice(0, 60));
    }
    if (!this.client || !this.client.connected) return;
    const topic = `albagom-v2/sync/store_${this.currentStoreId}/history`;
    this.client.publish(topic, JSON.stringify(history), { retain: true });
  }

  public broadcastMonThuCheck(state: MonThuCheckState) {
    writeLocalMonThuState(state);
    this.pendingMonThuState = state;
    this.lastFirebaseMonThuSig = JSON.stringify(state);
    void firebasePut(this.currentStoreId, 'mon_thu_check', state);
    try {
      fetch('http://localhost:3001/api/mon-thu-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      }).catch(() => {});
    } catch {}
    if (!this.client || !this.client.connected) {
      this.reconnect();
      return;
    }
    const topic = `albagom-v2/sync/store_${this.currentStoreId}/mon_thu_check`;
    this.client.publish(topic, JSON.stringify(state), { qos: 1, retain: true }, (err) => {
      if (!err) this.pendingMonThuState = null;
    });
  }

  public broadcastStoreOps(state: StoreOpsState) {
    const stamped: StoreOpsState = { ...state, updatedAt: Date.now() };
    writeStoreOpsState(stamped);
    this.storeOpsListeners.forEach((l) => l(stamped));
    // 텍스트 기반 운영 데이터(출퇴근·온도·주의재고·NFC설정) 최근 45건만 초경량 토픽(store_ops)으로 발행
    const litePayload = trimStoreOpsForSync(stamped);
    this.pendingStoreOpsState = litePayload;
    this.lastFirebaseStoreOpsTs = stamped.updatedAt || Date.now();
    void firebasePut(this.currentStoreId, 'store_ops', litePayload);
    // PC 봇이 켜져 있으면 즉시 하드디스크(store_ops_backup.json)에 영구 저장
    try {
      fetch('http://localhost:3001/api/store-ops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stamped),
      }).catch(() => {});
    } catch {}
    if (!this.client || !this.client.connected) {
      this.reconnect();
      return;
    }
    const topic = `albagom-v2/sync/store_${this.currentStoreId}/store_ops`;
    this.client.publish(topic, JSON.stringify(litePayload), { qos: 1, retain: true }, (err) => {
      if (!err) this.pendingStoreOpsState = null;
    });
  }

  public broadcastStoreOpsPhotos(snapshots: StoreOpsState['warehouseSnapshots']) {
    this.pendingStoreOpsPhotosClearAt = null;
    this.pendingStoreOpsPhotos = snapshots;
    const clearedAt = readStoreOpsState().photosClearedAt || 0;
    const now = Date.now();
    this.lastFirebasePhotosTs = now;
    void firebasePut(this.currentStoreId, 'store_ops_photos', {
      warehouseSnapshots: snapshots,
      clearedAt,
      updatedAt: now,
    });
    if (!this.client || !this.client.connected) {
      this.reconnect();
      return;
    }
    const topic = `albagom-v2/sync/store_${this.currentStoreId}/store_ops_photos`;
    this.client.publish(
      topic,
      JSON.stringify({ warehouseSnapshots: snapshots, clearedAt, updatedAt: now }),
      { qos: 1, retain: true },
      (err) => {
        if (!err) this.pendingStoreOpsPhotos = null;
      }
    );
  }

  public clearStoreOpsPhotos() {
    const now = Date.now();
    const current = readStoreOpsState();
    const cleared: StoreOpsState = {
      ...current,
      warehouseSnapshots: {},
      photosClearedAt: now,
      updatedAt: now,
    };
    this.pendingStoreOpsPhotos = null;
    this.pendingStoreOpsPhotosClearAt = now;
    this.lastFirebasePhotosTs = now;
    // store_ops 토픽과 PC 봇(/api/store-ops)에도 photosClearedAt을 함께 기록해 재접속/동기화 시 부활 원천 차단
    this.broadcastStoreOps(cleared);
    void firebasePut(this.currentStoreId, 'store_ops_photos', {
      warehouseSnapshots: {},
      clearedAt: now,
      updatedAt: now,
    });
    try {
      fetch('http://localhost:3001/api/store-ops/clear-photos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearedAt: now }),
      }).catch(() => {});
    } catch {}
    if (!this.client || !this.client.connected) {
      this.reconnect();
      return;
    }
    const topic = `albagom-v2/sync/store_${this.currentStoreId}/store_ops_photos`;
    this.client.publish(
      topic,
      JSON.stringify({ warehouseSnapshots: {}, clearedAt: now, updatedAt: now }),
      { qos: 1, retain: true },
      (err) => {
        if (!err) this.pendingStoreOpsPhotosClearAt = null;
      }
    );
  }


  public publishSettings(settings: any) {
    const mainUrl = typeof settings?.discordWebhookUrl === 'string' ? settings.discordWebhookUrl.trim() : '';
    const whUrl = typeof settings?.warehouseDiscordWebhookUrl === 'string' ? settings.warehouseDiscordWebhookUrl.trim() : '';
    const tempUrl = typeof settings?.tempDiscordWebhookUrl === 'string' ? settings.tempDiscordWebhookUrl.trim() : '';
    if (mainUrl || whUrl || tempUrl) {
      const workerCfg = {
        discordWebhookUrl: mainUrl,
        warehouseDiscordWebhookUrl: whUrl,
        tempDiscordWebhookUrl: tempUrl,
        updatedAt: Date.now(),
      };
      void firebasePut(this.currentStoreId, 'worker_config', workerCfg);
      if (this.client && this.client.connected) {
        const workerCfgTopic = `albagom-v2/sync/store_${this.currentStoreId}/worker_config`;
        this.client.publish(workerCfgTopic, JSON.stringify(workerCfg), { qos: 1, retain: true });
      }
    }
    if (!this.client || !this.client.connected) return;
    const topic = `albagom-v2/sync/store_${this.currentStoreId}/settings`;
    this.client.publish(topic, JSON.stringify(settings), { retain: true });
  }

  public relayDiscordNotification(message: string, senderName?: string) {
    if (!message || !this.client || !this.client.connected) return;
    const topic = `albagom-v2/sync/store_${this.currentStoreId}/discord_relay`;
    this.client.publish(
      topic,
      JSON.stringify({ message, senderName: senderName || '근무자', timestamp: Date.now() }),
      { qos: 1, retain: false }
    );
  }

  public requestAutoOrderEvaluation(audits: any[], workerName: string, category: string) {
    if (!this.client || !this.client.connected) return;
    const topic = `albagom-v2/sync/store_${this.currentStoreId}/auto_order_eval`;
    this.client.publish(topic, JSON.stringify({ audits, workerName, category }), { qos: 1 });
  }

  public disconnect() {
    if (this.firebasePollTimer) {
      clearInterval(this.firebasePollTimer);
      this.firebasePollTimer = null;
    }
    if (this.client) {
      try {
        this.client.end();
      } catch {}
      this.client = null;
    }
    this.notifyStatus('DISCONNECTED');
  }
}

export const cloudSyncService = new CloudSyncService();