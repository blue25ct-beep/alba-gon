
function updateEnvFile(key, value) {
  const envPaths = [
    path.resolve(__dirname, '../../.env'),
    path.resolve(__dirname, '../.env')
  ];
  for (const envPath of envPaths) {
    try {
      let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
      const regex = new RegExp(`^${key}=.*$`, 'm');
      if (regex.test(content)) {
        content = content.replace(regex, `${key}=${value}`);
      } else {
        content = content ? `${content.trim()}\n${key}=${value}\n` : `${key}=${value}\n`;
      }
      fs.writeFileSync(envPath, content, 'utf8');
    } catch (e) {}
  }
}
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const express = require('express');
const cors = require('cors');
const mqtt = require('mqtt');

// 유앤미 주문 처리 엔진
const { runDirectOrderAdd, fetchPendingDPlus1Barcodes, fetchYounmeSiteSnapshot } = require('./orderEngine');
const { getSeasonTransitionAlerts } = require('./seasonCalendar');

const BOT_VERSION = '2026-12-09.3';
const SEASON_ALERTS_SENT_FILE = path.join(__dirname, '..', 'season_alerts_sent.json');

function claimSeasonAlertKey(alertKey) {
  try {
    let sent = [];
    if (fs.existsSync(SEASON_ALERTS_SENT_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SEASON_ALERTS_SENT_FILE, 'utf8'));
      if (Array.isArray(parsed)) sent = parsed.map(String);
    }
    if (sent.includes(alertKey)) return false;
    sent.push(alertKey);
    fs.writeFileSync(SEASON_ALERTS_SENT_FILE, JSON.stringify(sent.slice(-200), null, 2), 'utf8');
    return true;
  } catch (e) {
    console.error('[시즌 알림] sent 파일 처리 오류:', e.message);
    return false;
  }
}

function runBotSeasonAlertCheck() {
  try {
    const alerts = getSeasonTransitionAlerts();
    for (const alert of alerts) {
      if (claimSeasonAlertKey(alert.alertKey)) {
        console.log(`[시즌 알림] 디스코드 발송: ${alert.alertKey}`);
        sendDiscord(alert.message);
      }
    }
  } catch (e) {
    console.error('[시즌 알림] 체크 오류:', e.message);
  }
}
// 생필체인 주문 처리 엔진
const { runSpchainOrder, fetchSpchainSiteSnapshot } = require('./spchainEngine');
// 쿠팡 최저가 비교 & 장바구니 엔진
const { checkAndCartCoupang, addCoupangToCart, openCoupangLoginSession } = require('./coupangEngine');
// 발주 교차검증 및 디스코드 리포트
const {
  reconcileOrders,
  formatReconcileDiscordReport,
  formatSearchableProductName,
  formatKstDateTime,
  splitDiscordMessage,
} = require('./orderReconciler');

const STORE_ID = process.env.YOUNME_USER_ID || '1060';
const SPCHAIN_ID = 'SPCHAIN_047458';

const BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
const FIREBASE_DB_URL = 'https://convi-30ed4-default-rtdb.asia-southeast1.firebasedatabase.app';

async function fbPut(node, data) {
  try {
    const res = await fetch(`${FIREBASE_DB_URL}/stores/store_1060/${node}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.ok;
  } catch (e) {
    console.warn(`[FirebaseSync] PUT ${node} 실패:`, e.message);
    return false;
  }
}

async function fbGet(node) {
  try {
    const url = node
      ? `${FIREBASE_DB_URL}/stores/store_1060/${node}.json`
      : `${FIREBASE_DB_URL}/stores/store_1060.json`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    return json === null || json === undefined ? null : json;
  } catch (e) {
    console.warn(`[FirebaseSync] GET ${node || 'root'} 실패:`, e.message);
    return null;
  }
}

let lastSyncedFirebaseAuditTs = 0;
async function syncAuditsFromFirebase() {
  const msg = await fbGet('audits_sync');
  if (!msg || typeof msg !== 'object' || !msg.timestamp) return;
  if (msg.timestamp <= lastSyncedFirebaseAuditTs) return;

  // 로컬 백업보다 구형이면 무시
  let localTs = 0;
  try {
    if (fs.existsSync(AUDITS_BACKUP_FILE)) {
      const localData = JSON.parse(fs.readFileSync(AUDITS_BACKUP_FILE, 'utf8'));
      localTs = Number(localData.timestamp || 0);
    }
  } catch {}
  if (msg.timestamp <= localTs) {
    lastSyncedFirebaseAuditTs = msg.timestamp;
    return;
  }

  // 오전 9시 KST 영업일 기준 오늘 날짜인지 확인
  const todayBizKey = new Date(Date.now()).toISOString().slice(0, 10);
  const msgBizKey = new Date(msg.timestamp).toISOString().slice(0, 10);
  if (msgBizKey !== todayBizKey) {
    lastSyncedFirebaseAuditTs = msg.timestamp;
    return;
  }

  lastSyncedFirebaseAuditTs = msg.timestamp;
  if (msg.type === 'AUDITS_CLEAR') {
    try {
      if (fs.existsSync(AUDITS_BACKUP_FILE)) {
        const emergencyFile = path.join(__dirname, '..', 'audits_last_cleared_backup.json');
        fs.copyFileSync(AUDITS_BACKUP_FILE, emergencyFile);
        fs.unlinkSync(AUDITS_BACKUP_FILE);
      }
      console.log('[FirebaseSync] 원격 실사 비우기 동기화 반영 완료');
    } catch {}
    return;
  }

  if (msg.type === 'AUDITS_UPDATE' && Array.isArray(msg.audits)) {
    const raw = JSON.stringify(msg);
    fs.writeFileSync(AUDITS_BACKUP_FILE, raw, 'utf8');
    try {
      const archiveFile = path.join(__dirname, '..', `audits_archive_${todayBizKey}.json`);
      fs.writeFileSync(archiveFile, raw, 'utf8');
    } catch {}
    console.log(`☁️ [FirebaseSync] 최신 실사 목록 ${msg.audits.length}건 로컬 백업 동기화 완료`);
  }
}

// 봇 기동 직후 및 30초마다 구글 Firebase RTDB에서 누락된 실사 목록 자동 동기화
setTimeout(() => { void syncAuditsFromFirebase(); }, 1500);
setInterval(() => { void syncAuditsFromFirebase(); }, 30000);

const TOPIC_REQ_YOUNME = `albagom-v2/orders/store_${STORE_ID}/request`;
const TOPIC_RES_YOUNME = `albagom-v2/orders/store_${STORE_ID}/response`;
const TOPIC_PROGRESS_YOUNME = `albagom-v2/orders/store_${STORE_ID}/progress`;

const TOPIC_REQ_SPCHAIN = `albagom-v2/orders/store_${SPCHAIN_ID}/request`;
const TOPIC_RES_SPCHAIN = `albagom-v2/orders/store_${SPCHAIN_ID}/response`;
const TOPIC_PROGRESS_SPCHAIN = `albagom-v2/orders/store_${SPCHAIN_ID}/progress`;

const TOPIC_AUTH_1060 = `albagom-v2/sync/store_1060/auth`;
const AUTH_BACKUP_FILE = path.join(__dirname, '..', 'auth_backup.json');

const TOPIC_SYNC_1060 = `albagom-v2/stores/store_1060/audits_sync`;
const AUDITS_BACKUP_FILE = path.join(__dirname, '..', 'audits_backup.json');

const TOPIC_PROD_1060 = `albagom-v2/stores/store_1060/products_sync`;
const PRODUCTS_BACKUP_FILE = path.join(__dirname, '..', 'products_backup.json');

const TOPIC_SETTINGS_1060 = `albagom-v2/sync/store_1060/settings`;
const TOPIC_WORKER_CONFIG_1060 = `albagom-v2/sync/store_1060/worker_config`;
const TOPIC_DISCORD_RELAY_1060 = `albagom-v2/sync/store_1060/discord_relay`;
const SETTINGS_BACKUP_FILE = path.join(__dirname, '..', 'settings_backup.json');

const TOPIC_HISTORY_1060 = `albagom-v2/sync/store_1060/history`;
const HISTORY_BACKUP_FILE = path.join(__dirname, '..', 'order_history_backup.json');

const TOPIC_MON_THU_1060 = `albagom-v2/sync/store_1060/mon_thu_check`;
const MON_THU_BACKUP_FILE = path.join(__dirname, '..', 'mon_thu_check_backup.json');

const TOPIC_STORE_OPS_1060 = `albagom-v2/sync/store_1060/store_ops`;
const TOPIC_STORE_OPS_PHOTOS_1060 = `albagom-v2/sync/store_1060/store_ops_photos`;
const STORE_OPS_BACKUP_FILE = path.join(__dirname, '..', 'store_ops_backup.json');
const WAREHOUSE_PHOTOS_DIR = path.join(__dirname, '..', 'warehouse_photos');

function saveWarehouseSnapshotJpgsToDisk(snapshots) {
  try {
    if (!snapshots || typeof snapshots !== 'object') return;
    if (!fs.existsSync(WAREHOUSE_PHOTOS_DIR)) {
      fs.mkdirSync(WAREHOUSE_PHOTOS_DIR, { recursive: true });
    }
    Object.keys(snapshots).forEach((zId) => {
      const snap = snapshots[zId];
      if (!snap || !Array.isArray(snap.photos) || snap.photos.length === 0) return;
      const datePart = String(snap.updatedAt || new Date().toISOString()).slice(0, 10).replace(/[^0-9-]/g, '');
      snap.photos.forEach((dataUrl, idx) => {
        if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return;
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx < 0) return;
        const b64 = dataUrl.slice(commaIdx + 1);
        const safeZone = String(zId).replace(/[^a-zA-Z0-9_-]/g, '');
        const filePath = path.join(WAREHOUSE_PHOTOS_DIR, `${datePart}_${safeZone}_${idx + 1}.jpg`);
        if (!fs.existsSync(filePath)) {
          fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));
        }
      });
    });
  } catch (e) {
    console.error('[PC 저장소] 창고 JPG 파일 저장 오류:', e.message);
  }
}

const TOPIC_AUTO_ORDER_1060 = `albagom-v2/sync/store_1060/auto_order_eval`;

function readStoreOpsFromDisk() {
  try {
    if (fs.existsSync(STORE_OPS_BACKUP_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_OPS_BACKUP_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return {
          attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
          tempLogs: Array.isArray(parsed.tempLogs) ? parsed.tempLogs : [],
          warehouseSnapshots: parsed.warehouseSnapshots && typeof parsed.warehouseSnapshots === 'object' ? parsed.warehouseSnapshots : {},
          warehouseAlerts: Array.isArray(parsed.warehouseAlerts) ? parsed.warehouseAlerts : [],
          nfcConfig: parsed.nfcConfig && typeof parsed.nfcConfig === 'object' ? parsed.nfcConfig : { enabled: true, token: '', updatedAt: 0 },
          photosClearedAt: typeof parsed.photosClearedAt === 'number' ? parsed.photosClearedAt : 0,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
        };
      }
    }
  } catch (e) {
    console.error('[PC 저장소] 매장관리 데이터 읽기 오류:', e.message);
  }
  return {
    attendance: [],
    tempLogs: [],
    warehouseSnapshots: {},
    warehouseAlerts: [],
    nfcConfig: { enabled: true, token: '', updatedAt: 0 },
    photosClearedAt: 0,
    updatedAt: 0,
  };
}

function mergeAndSaveStoreOpsToDisk(incoming) {
  try {
    if (!incoming || typeof incoming !== 'object') return readStoreOpsFromDisk();
    const local = readStoreOpsFromDisk();

    const attMap = new Map();
    local.attendance.forEach((r) => { if (r && r.id) attMap.set(r.id, r); });
    (Array.isArray(incoming.attendance) ? incoming.attendance : []).forEach((r) => {
      if (!r || !r.id) return;
      const ex = attMap.get(r.id);
      if (!ex || new Date(r.updatedAt || r.clockInAt || 0).getTime() >= new Date(ex.updatedAt || ex.clockInAt || 0).getTime()) {
        attMap.set(r.id, r);
      }
    });

    const tempMap = new Map();
    local.tempLogs.forEach((t) => { if (t && t.id) tempMap.set(t.id, t); });
    (Array.isArray(incoming.tempLogs) ? incoming.tempLogs : []).forEach((t) => {
      if (!t || !t.id) return;
      const ex = tempMap.get(t.id);
      if (!ex || new Date(t.checkedAt || 0).getTime() >= new Date(ex.checkedAt || 0).getTime()) {
        tempMap.set(t.id, t);
      }
    });

    const photosClearedAt = Math.max(
      typeof local.photosClearedAt === 'number' ? local.photosClearedAt : 0,
      typeof incoming.photosClearedAt === 'number' ? incoming.photosClearedAt : 0
    );

    const snapMerged = { ...(local.warehouseSnapshots || {}) };
    if (incoming.warehouseSnapshots && typeof incoming.warehouseSnapshots === 'object') {
      Object.keys(incoming.warehouseSnapshots).forEach((zId) => {
        const rSnap = incoming.warehouseSnapshots[zId];
        const lSnap = snapMerged[zId];
        if (rSnap && (!lSnap || new Date(rSnap.updatedAt || 0).getTime() >= new Date(lSnap.updatedAt || 0).getTime())) {
          snapMerged[zId] = rSnap;
        }
      });
    }
    if (photosClearedAt > 0) {
      Object.keys(snapMerged).forEach((zId) => {
        const s = snapMerged[zId];
        const ts = s ? new Date(s.updatedAt || 0).getTime() : 0;
        if (!s || Number.isNaN(ts) || ts <= photosClearedAt) {
          delete snapMerged[zId];
        }
      });
    }

    const alertMap = new Map();
    local.warehouseAlerts.forEach((a) => { if (a && a.id) alertMap.set(a.id, a); });
    (Array.isArray(incoming.warehouseAlerts) ? incoming.warehouseAlerts : []).forEach((a) => {
      if (!a || !a.id) return;
      const ex = alertMap.get(a.id);
      if (!ex) {
        alertMap.set(a.id, a);
      } else if (a.resolvedAt && !ex.resolvedAt) {
        alertMap.set(a.id, a);
      }
    });

    let mergedNfc = local.nfcConfig || { enabled: true, token: '', updatedAt: 0 };
    if (incoming.nfcConfig && typeof incoming.nfcConfig === 'object') {
      if ((incoming.nfcConfig.updatedAt || 0) >= (mergedNfc.updatedAt || 0)) {
        mergedNfc = incoming.nfcConfig;
      }
    }

    // PC 하드디스크에는 출퇴근·온도·창고 기록을 유실 없이 전체 누적 영구 보관
    const merged = {
      attendance: Array.from(attMap.values()).sort((a, b) => new Date(b.clockInAt || 0).getTime() - new Date(a.clockInAt || 0).getTime()),
      tempLogs: Array.from(tempMap.values()).sort((a, b) => new Date(b.checkedAt || 0).getTime() - new Date(a.checkedAt || 0).getTime()),
      warehouseSnapshots: snapMerged,
      warehouseAlerts: Array.from(alertMap.values()).sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()),
      nfcConfig: mergedNfc,
      photosClearedAt,
      updatedAt: Math.max(local.updatedAt || 0, incoming.updatedAt || 0, Date.now()),
    };

    fs.writeFileSync(STORE_OPS_BACKUP_FILE, JSON.stringify(merged, null, 2), 'utf8');
    console.log(`[PC 저장소] 매장관리 데이터 영구 저장 완료 (출퇴근 ${merged.attendance.length}건 · 온도 ${merged.tempLogs.length}건 · 창고알림 ${merged.warehouseAlerts.length}건)`);
    return merged;
  } catch (e) {
    console.error('[PC 저장소] 매장관리 데이터 저장 오류:', e.message);
    return readStoreOpsFromDisk();
  }
}

const DEFAULT_DISCORD_WEBHOOK = process.env.DISCORD_WEBHOOK_URL || '';

function getOrderHistoryFromDisk() {
  try {
    if (fs.existsSync(HISTORY_BACKUP_FILE)) {
      const data = JSON.parse(fs.readFileSync(HISTORY_BACKUP_FILE, 'utf8'));
      if (Array.isArray(data)) return data;
      if (data && Array.isArray(data.history)) return data.history;
    }
  } catch (e) {
    console.error('[PC 저장소] 발주 내역 파일 읽기 오류:', e.message);
  }
  return [];
}

function saveOrderHistoryToDisk(history) {
  try {
    const list = Array.isArray(history) ? history : [];
    if (fs.existsSync(HISTORY_BACKUP_FILE)) {
      try {
        const existing = JSON.parse(fs.readFileSync(HISTORY_BACKUP_FILE, 'utf8'));
        if (JSON.stringify(existing) === JSON.stringify(list)) {
          return true;
        }
      } catch (e) {}
    }
    fs.writeFileSync(HISTORY_BACKUP_FILE, JSON.stringify(list, null, 2), 'utf8');
    console.log(`[PC 저장소] 발주 내역 총 ${list.length}건 PC 하드디스크에 영구 저장 완료!`);
    return true;
  } catch (e) {
    console.error('[PC 저장소] 발주 내역 파일 쓰기 오류:', e.message);
    return false;
  }
}

function removeSuccessfulAuditsFromDiskAndSync(barcodes) {
  try {
    if (!barcodes || barcodes.length === 0) return;
    if (fs.existsSync(AUDITS_BACKUP_FILE)) {
      const data = JSON.parse(fs.readFileSync(AUDITS_BACKUP_FILE, 'utf8'));
      let audits = data.audits || (Array.isArray(data) ? data : []);
      const barcodeSet = new Set(barcodes);
      const remaining = audits.filter(a => !barcodeSet.has(a.barcode));
      const payload = {
        type: 'AUDITS_UPDATE',
        subType: 'ORDER_COMPLETED',
        orderedBarcodes: barcodes,
        senderId: 'BOT_ORDER_SUCCESS',
        senderRole: 'ADMIN',
        storeId: '1060',
        timestamp: Date.now(),
        audits: remaining
      };
      fs.writeFileSync(AUDITS_BACKUP_FILE, JSON.stringify(payload, null, 2), 'utf8');
      lastSyncedFirebaseAuditTs = payload.timestamp;
      void fbPut('audits_sync', payload);
      if (client && client.connected) {
        const payloadStr = JSON.stringify(payload);
        if (payloadStr.length <= 3000) {
          client.publish(TOPIC_SYNC_1060, payloadStr, { retain: true });
        } else {
          client.publish(TOPIC_SYNC_1060, JSON.stringify({
            type: 'FIREBASE_SYNC_PING',
            senderId: 'BOT_ORDER_SUCCESS',
            senderRole: 'ADMIN',
            storeId: '1060',
            timestamp: payload.timestamp,
            audits: [],
          }), { qos: 1, retain: false });
        }
      }
      console.log(`🧹 [실사 목록 정리] 발주 완료 품목 ${barcodes.length}건 제거 완료 (남은 실사: ${remaining.length}건)`);
    }
  } catch (err) {
    console.error('실사 목록 정리 중 오류:', err.message);
  }
}

function addOrderHistoryEntry(entry) {
  const current = getOrderHistoryFromDisk();
  const existingIdx = current.findIndex(h => h.id === entry.id);
  if (existingIdx >= 0) {
    current[existingIdx] = entry;
  } else {
    current.unshift(entry);
  }
  const trimmed = current.slice(0, 500);
  saveOrderHistoryToDisk(trimmed);
  if (client && client.connected) {
    client.publish(TOPIC_HISTORY_1060, JSON.stringify(trimmed), { retain: true });
  }
  return trimmed;
}

function getDiscordWebhookUrl() {
  try {
    if (fs.existsSync(SETTINGS_BACKUP_FILE)) {
      const s = JSON.parse(fs.readFileSync(SETTINGS_BACKUP_FILE, 'utf8'));
      if (s.discordWebhookUrl) return s.discordWebhookUrl;
    }
  } catch (e) {}
  return process.env.DISCORD_WEBHOOK_URL || DEFAULT_DISCORD_WEBHOOK;
}

function getWarehouseDiscordWebhookUrl() {
  try {
    if (fs.existsSync(SETTINGS_BACKUP_FILE)) {
      const s = JSON.parse(fs.readFileSync(SETTINGS_BACKUP_FILE, 'utf8'));
      if (s.warehouseDiscordWebhookUrl) return s.warehouseDiscordWebhookUrl;
    }
  } catch (e) {}
  return process.env.WAREHOUSE_DISCORD_WEBHOOK_URL || '';
}

function getTempDiscordWebhookUrl() {
  try {
    if (fs.existsSync(SETTINGS_BACKUP_FILE)) {
      const s = JSON.parse(fs.readFileSync(SETTINGS_BACKUP_FILE, 'utf8'));
      if (s.tempDiscordWebhookUrl) return s.tempDiscordWebhookUrl;
    }
  } catch (e) {}
  return process.env.TEMP_DISCORD_WEBHOOK_URL || '';
}

let discordSendQueue = Promise.resolve();

function sendDiscord(message) {
  const url = getDiscordWebhookUrl();
  if (!url || !message) return;
  const chunks = splitDiscordMessage(message, 1850);
  if (chunks.length === 0) return;

  discordSendQueue = discordSendQueue.then(async () => {
    for (let i = 0; i < chunks.length; i++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: chunks[i] }),
        });
        if (!res.ok) {
          console.error(`[디스코드 알림 HTTP 오류]: ${res.status}`);
        }
      } catch (err) {
        console.error('[디스코드 알림 오류]:', err.message);
      }
      if (i < chunks.length - 1) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  });
}

function isCoupangItem(item) {
  const name = String(item?.productName || item?.name || '').trim();
  return /^CP\]/i.test(name) || name.includes('쿠팡]');
}

function notifyOrderStarted(vendorType, items = [], sourceLabel = '') {
  const validItems = (items || []).filter((it) => (Number(it.finalOrderQty) || 0) > 0);
  if (validItems.length === 0) return;

  let vendorSummary = '';
  if (vendorType === 'YOUNME') {
    const nonCp = validItems.filter((it) => !isCoupangItem(it));
    const chilledCount = nonCp.filter((it) => it.vendor === 'chilled').length;
    const ambientCount = nonCp.length - chilledCount;
    if (chilledCount > 0 && ambientCount > 0) {
      vendorSummary = `유앤미24 (상온 ${ambientCount}종 · 저온 ${chilledCount}종)`;
    } else if (chilledCount > 0) {
      vendorSummary = `유앤미24 (저온 ${chilledCount}종)`;
    } else {
      vendorSummary = `유앤미24 (상온 ${ambientCount}종)`;
    }
  } else {
    vendorSummary = `생필체인 (주류 ${validItems.length}종)`;
  }

  const srcSuffix = sourceLabel ? ` · ${sourceLabel}` : '';
  sendDiscord(
    `🚀 **[발주 시작]** ${vendorSummary} — ${formatKstDateTime()}\n` +
    `• 요청 품목: **총 ${validItems.length}종**${srcSuffix}`
  );
}

function notifyCoupangItems(items = []) {
  const cpItems = (items || []).filter((it) => isCoupangItem(it) && (Number(it.finalOrderQty) || 0) > 0);
  if (cpItems.length === 0) return;

  const lines = [
    `🛒 **[쿠팡 별도 주문 필요]** (${cpItems.length}종) — ${formatKstDateTime()}`,
    ...cpItems.map((it, idx) => {
      const name = formatSearchableProductName(it.productName || it.name || it.barcode);
      const cur = it.currentStock ?? it.stockCount;
      const tgt = it.targetStock;
      const numPart =
        cur !== undefined && tgt !== undefined
          ? `(${cur}, ${tgt} : **${it.finalOrderQty}**)`
          : `— **${it.finalOrderQty}개**`;
      return `${idx + 1}. ${name} ${numPart}`;
    }),
  ];
  sendDiscord(lines.join('\n'));
}

function reportOrderVerification(vendorType, verification, resultFailures = []) {
  if (!verification) return new Set();
  const missingBarcodes = new Set();

  const processOne = (label, v) => {
    if (!v || !v.requestedCount) return;
    const report = formatReconcileDiscordReport(label, v);
    if (report) {
      console.log(`\n${report}\n`);
      sendDiscord(report);
    }
    if (Array.isArray(v.missing)) {
      v.missing.forEach(m => {
        missingBarcodes.add(m.barcode);
        if (!resultFailures.some(f => f.barcode === m.barcode)) {
          resultFailures.push({
            id: `verify_miss_${Date.now()}_${m.barcode}`,
            barcode: m.barcode,
            productName: m.productName || m.barcode,
            failReason: 'MISSING_ON_SITE',
            failDetail: `발주 교차검증 결과 실제 ${label} 사이트 목록에서 누락됨 (요청 ${m.expectedQty}${m.unitLabel || '개'})`,
            attemptedQty: m.expectedQty,
            failedAt: new Date().toLocaleTimeString('ko-KR'),
          });
        }
      });
    }
  };

  if (vendorType === 'YOUNME') {
    if (verification.app1) processOne('유앤미24 (상온)', verification.app1);
    if (verification.app3) processOne('유앤미24 (저온)', verification.app3);
  } else if (vendorType === 'SPCHAIN') {
    processOne('생필체인 (주류)', verification);
  }

  return missingBarcodes;
}


function mergeProductsSafely(incomingProducts) {
  const currentMap = new Map();
  if (fs.existsSync(PRODUCTS_BACKUP_FILE)) {
    try {
      const raw = JSON.parse(fs.readFileSync(PRODUCTS_BACKUP_FILE, 'utf8'));
      const currentList = Array.isArray(raw) ? raw : (raw.products || []);
      currentList.forEach(p => { if (p && p.barcode) currentMap.set(p.barcode, p); });
    } catch (e) {}
  }

  // 기존 마스터가 아예 비어 있을 때만 전체 수신 허용
  const hasBase = currentMap.size > 0;

  incomingProducts.forEach(p => {
    if (!p || !p.barcode) return;
    const exist = currentMap.get(p.barcode);
    if (exist) {
      const existIsCp = exist.name && (exist.name.startsWith('CP]') || exist.name.includes('쿠팡]'));
      const incomingIsCp = p.name && (p.name.startsWith('CP]') || p.name.includes('쿠팡]'));
      const preservedName = (existIsCp && !incomingIsCp) ? exist.name : (p.name || exist.name);
      if (p.reviewStatus === 'MODIFIED' || p.targetStock !== undefined || p.minOrderQty !== undefined) {
        currentMap.set(p.barcode, { ...exist, ...p, name: preservedName });
      } else if (exist.reviewStatus === 'MODIFIED') {
        currentMap.set(p.barcode, {
          ...p,
          ...exist,
          name: preservedName,
          targetStock: exist.targetStock,
          minOrderQty: exist.minOrderQty,
          reviewStatus: exist.reviewStatus,
          updatedAt: exist.updatedAt,
        });
      } else {
        currentMap.set(p.barcode, { ...exist, ...p, name: preservedName });
      }
    } else if (!hasBase) {
      currentMap.set(p.barcode, p);
    } else {
      // 삭제 정리된 구형 상품이 구형 브라우저/MQTT 캐시에서 되살아나는 것을 차단
      // 단, 사용자가 현장에서 직접 신규 등록한 상품(미등록신상품/쿠팡)만 추가 허용
      const isUserCreated =
        p.isNewProduct ||
        p.category === '미등록신상품' ||
        Boolean(p.name && (p.name.startsWith('CP]') || p.name.includes('쿠팡]')));
      if (isUserCreated) {
        currentMap.set(p.barcode, p);
      }
    }
  });

  return Array.from(currentMap.values());
}

function getMasterProducts() {
  try {
    if (fs.existsSync(PRODUCTS_BACKUP_FILE)) {
      const data = JSON.parse(fs.readFileSync(PRODUCTS_BACKUP_FILE, 'utf8'));
      if (Array.isArray(data) && data.length > 0) return data;
      if (data && Array.isArray(data.products) && data.products.length > 0) return data.products;
    }
  } catch (e) {}

  try {
    return require('../../client/src/data/seedProducts.json');
  } catch (e) {
    return [];
  }
}

console.log('========================================================');
console.log('  [편의점 알바곤] 통합 클라우드 실시간 자동발주 봇 (V2)');
console.log(`  유앤미 매장 계정: ${STORE_ID}`);
console.log(`  생필체인 계정: ${SPCHAIN_ID}`);
console.log('  연결 브로커: EMQX (wss://broker.emqx.io:8084/mqtt)');
console.log('========================================================\n');

console.log('[1/2] EMQX 브로커에 연결 중...');
const client = mqtt.connect(BROKER_URL, {
  clientId: `alba_bot_${STORE_ID}_${Math.random().toString(16).substring(2, 8)}`,
  clean: true,
  connectTimeout: 10000,
  reconnectPeriod: 3000,
});

client.on('connect', () => {
  console.log('[2/2] 브로커 연결 성공! 주문 신호 및 데이터 대기 중...\n');
  client.subscribe([
    TOPIC_REQ_YOUNME,
    TOPIC_REQ_SPCHAIN,
    TOPIC_AUTH_1060,
    TOPIC_SYNC_1060,
    TOPIC_PROD_1060,
    TOPIC_SETTINGS_1060,
    TOPIC_AUTO_ORDER_1060,
    TOPIC_HISTORY_1060,
    TOPIC_MON_THU_1060,
    TOPIC_STORE_OPS_1060,
    TOPIC_STORE_OPS_PHOTOS_1060,
    TOPIC_DISCORD_RELAY_1060,
  ]);
  
  // 봇 재시작 시, 혹은 클라우드 리셋 시 백업된 데이터로 강제 복구
  try {
    let restored = false;
    if (fs.existsSync(AUTH_BACKUP_FILE)) {
      client.publish(TOPIC_AUTH_1060, fs.readFileSync(AUTH_BACKUP_FILE, 'utf8'), { retain: true });
      restored = true;
    }
    // 주의: 봇이 꺼져있던 동안 근무자가 스캔한 최신 클라우드 데이터를 덮어쓰지 않도록 시작 시 AUDITS_BACKUP_FILE을 강제 publish하지 않음
    if (fs.existsSync(PRODUCTS_BACKUP_FILE)) {
      try {
        const pRaw = JSON.parse(fs.readFileSync(PRODUCTS_BACKUP_FILE, 'utf8'));
        const pList = Array.isArray(pRaw) ? pRaw : (pRaw.products || []);
        client.publish(TOPIC_PROD_1060, JSON.stringify({
          senderId: 'BOT_INIT',
          timestamp: Date.now(),
          data: { products: pList }
        }), { retain: true });
        restored = true;
      } catch(e) {}
    }
    if (fs.existsSync(HISTORY_BACKUP_FILE)) {
      client.publish(TOPIC_HISTORY_1060, fs.readFileSync(HISTORY_BACKUP_FILE, 'utf8'), { retain: true });
      restored = true;
    }
    // 주의: 봇이 꺼져있던 동안 근무자가 제출한 최신 월·목 정기체크를 구버전 로컬 백업으로 덮어쓰지 않도록 시작 시 MON_THU_BACKUP_FILE을 강제 publish하지 않음
    const webhookUrl = getDiscordWebhookUrl();
    const warehouseWebhookUrl = getWarehouseDiscordWebhookUrl();
    const tempWebhookUrl = getTempDiscordWebhookUrl();
    if (webhookUrl || warehouseWebhookUrl || tempWebhookUrl) {
      client.publish(
        TOPIC_WORKER_CONFIG_1060,
        JSON.stringify({
          discordWebhookUrl: webhookUrl || '',
          warehouseDiscordWebhookUrl: warehouseWebhookUrl || '',
          tempDiscordWebhookUrl: tempWebhookUrl || '',
          updatedAt: Date.now(),
        }),
        { qos: 1, retain: true }
      );
      restored = true;
    }
    if (restored) console.log('[백업 시스템] 클라우드 데이터 복구 완료 (근무자/실사/상품/발주내역/디스코드웹훅 유지)');
  } catch(e) {}
});

client.on('message', async (topic, message) => {
  // 1. PING/PONG 및 백업 동기화
  if (topic === TOPIC_SYNC_1060) {
    try {
      const msg = JSON.parse(message.toString());
      if (msg.type === 'PING') {
        const pongPayload = JSON.stringify({
          type: 'PONG',
          senderId: 'BOT_SERVER',
          senderRole: 'ADMIN',
          storeId: '1060',
          timestamp: Date.now(),
          audits: [],
        });
        client.publish(TOPIC_SYNC_1060, pongPayload, { qos: 1 });
        return;
      }
      if (msg.type === 'FIREBASE_SYNC_PING') {
        void syncAuditsFromFirebase();
        return;
      }
      if (msg.type === 'AUDITS_UPDATE') {
        fs.writeFileSync(AUDITS_BACKUP_FILE, message.toString(), 'utf8');
        try {
          // 오전 9시 KST 영업일 기준 아카이브 파일명 (00:00~08:59 분할 방지, KST +9h - 9h = UTC + 0h)
          const dateStr = new Date(Date.now()).toISOString().slice(0, 10);
          const archiveFile = path.join(__dirname, '..', `audits_archive_${dateStr}.json`);
          fs.writeFileSync(archiveFile, message.toString(), 'utf8');
        } catch(e) {}
      } else if (msg.type === 'AUDITS_CLEAR') {
        try {
          if (fs.existsSync(AUDITS_BACKUP_FILE)) {
            const emergencyFile = path.join(__dirname, '..', 'audits_last_cleared_backup.json');
            fs.copyFileSync(AUDITS_BACKUP_FILE, emergencyFile);
            fs.unlinkSync(AUDITS_BACKUP_FILE);
          }
          console.log('[실사 초기화] 매장 실사 목록 비우기 신호 수신 -> 봇 백업 삭제 완료 (비상 아카이브 보존)');
        } catch(e) {}
      } else if (msg.type === 'BACKUP_DATA' && msg.data) {
        if (msg.data.products && Array.isArray(msg.data.products) && msg.data.products.length > 0) {
          const merged = mergeProductsSafely(msg.data.products);
          fs.writeFileSync(PRODUCTS_BACKUP_FILE, JSON.stringify(merged, null, 2), 'utf8');
          console.log(`[백업 동기화] 마스터 상품 데이터 ${merged.length}건 봇 저장 완료`);
        }
        if (msg.data.settings) {
          fs.writeFileSync(SETTINGS_BACKUP_FILE, JSON.stringify(msg.data.settings), 'utf8');
        }
      }
    } catch(e) {}
    return;
  }

  // 2. 근무자 인증 목록
  if (topic === TOPIC_AUTH_1060) {
    try { fs.writeFileSync(AUTH_BACKUP_FILE, message.toString(), 'utf8'); } catch(e){}
    return;
  }

  // 2-1. 월·목 정기체크(생수·팬티·슬리퍼) 교차검증 백업 동기화 (최신 주차·타임스탬프 보호)
  if (topic === TOPIC_MON_THU_1060) {
    try {
      const parsed = JSON.parse(message.toString());
      if (parsed && parsed.weekKey) {
        let shouldSave = true;
        if (fs.existsSync(MON_THU_BACKUP_FILE)) {
          try {
            const prev = JSON.parse(fs.readFileSync(MON_THU_BACKUP_FILE, 'utf8'));
            const prevTs = Number(prev?.updatedAt || 0);
            const nextTs = Number(parsed.updatedAt || 0);
            if (prev && prev.weekKey && parsed.weekKey < prev.weekKey) {
              shouldSave = false;
            } else if (prev && prev.weekKey === parsed.weekKey && prevTs > 0 && nextTs > 0 && nextTs < prevTs) {
              shouldSave = false;
            }
          } catch (_) {}
        }
        if (shouldSave) {
          fs.writeFileSync(MON_THU_BACKUP_FILE, JSON.stringify(parsed, null, 2), 'utf8');
          console.log(`[월·목 정기체크] 주차(${parsed.weekKey}) 데이터 백업 완료 (월:${Boolean(parsed.monday)}, 목:${Boolean(parsed.thursday)})`);
        } else {
          console.log(`[월·목 정기체크] 구버전 메시지 무시됨 (수신:${parsed.weekKey}/${parsed.updatedAt})`);
        }
      }
    } catch (e) {}
    return;
  }

  // 2-2. 매장 운영 데이터(출퇴근·설비온도·창고모니터링·NFC설정) PC 영구 저장 자동 수거
  if (topic === TOPIC_STORE_OPS_1060) {
    try {
      const parsed = JSON.parse(message.toString());
      if (parsed && typeof parsed === 'object') {
        mergeAndSaveStoreOpsToDisk(parsed);
      }
    } catch (e) {
      console.error('[매장관리 동기화] 수신 처리 오류:', e.message);
    }
    return;
  }

  // 2-3. 창고 4구역/7컷 사진 전용 토픽 수신 -> store_ops_backup.json 병합 + warehouse_photos/ JPG 아카이브 저장
  if (topic === TOPIC_STORE_OPS_PHOTOS_1060) {
    try {
      const parsed = JSON.parse(message.toString());
      const clearedAt = typeof parsed?.clearedAt === 'number' ? parsed.clearedAt : 0;
      if (clearedAt > 0) {
        const cur = readStoreOpsFromDisk();
        const effectiveClearedAt = Math.max(cur.photosClearedAt || 0, clearedAt);
        const kept = {};
        Object.keys(cur.warehouseSnapshots || {}).forEach((k) => {
          const s = cur.warehouseSnapshots[k];
          if (s && new Date(s.updatedAt || 0).getTime() > effectiveClearedAt) {
            kept[k] = s;
          }
        });
        cur.warehouseSnapshots = kept;
        cur.photosClearedAt = effectiveClearedAt;
        cur.updatedAt = Date.now();
        fs.writeFileSync(STORE_OPS_BACKUP_FILE, JSON.stringify(cur, null, 2), 'utf8');
        console.log('[창고사진 동기화] 창고 사진 전체 비우기 반영 완료');
      }
      const snaps = parsed && parsed.warehouseSnapshots ? parsed.warehouseSnapshots : (clearedAt ? {} : parsed);
      if (snaps && typeof snaps === 'object' && Object.keys(snaps).length > 0) {
        mergeAndSaveStoreOpsToDisk({ warehouseSnapshots: snaps, photosClearedAt: clearedAt, updatedAt: parsed?.updatedAt || Date.now() });
        saveWarehouseSnapshotJpgsToDisk(snaps);
      }
    } catch (e) {
      console.error('[창고사진 동기화] 수신 처리 오류:', e.message);
    }
    return;
  }

  // 3. 상품 마스터 동기화 (초경량 단건 패치 + 전체 안전 병합 지원)
  if (topic === TOPIC_PROD_1060) {
    try {
      const msg = JSON.parse(message.toString());
      if (msg.senderId === 'BOT_INIT' || msg.senderId === 'BOT_REST_API') return;
      const seedFile = path.join(__dirname, '..', '..', 'client', 'src', 'data', 'seedProducts.json');
      if (Array.isArray(msg.patch) && msg.patch.length > 0) {
        let baseList = [];
        if (fs.existsSync(PRODUCTS_BACKUP_FILE)) {
          baseList = JSON.parse(fs.readFileSync(PRODUCTS_BACKUP_FILE, 'utf8'));
        }
        const map = new Map(baseList.map(p => [p.barcode, p]));
        msg.patch.forEach(p => {
          if (!p || !p.barcode) return;
          const ex = map.get(p.barcode);
          map.set(p.barcode, ex ? { ...ex, ...p } : p);
        });
        const merged = Array.from(map.values());
        fs.writeFileSync(PRODUCTS_BACKUP_FILE, JSON.stringify(merged, null, 2), 'utf8');
        if (fs.existsSync(seedFile)) {
          try { fs.writeFileSync(seedFile, JSON.stringify(merged, null, 2), 'utf8'); } catch(e){}
        }
        const first = msg.patch[0];
        console.log(`[상품 수정 동기화] ${first.name || first.barcode} 등 ${msg.patch.length}건 봇 저장 완료 (목표:${first.targetStock}, 단위:${first.minOrderQty})`);
        return;
      }
      const products = msg.data?.products || (Array.isArray(msg) ? msg : []);
      if (products.length > 0) {
        const merged = mergeProductsSafely(products);
        fs.writeFileSync(PRODUCTS_BACKUP_FILE, JSON.stringify(merged, null, 2), 'utf8');
        if (fs.existsSync(seedFile)) {
          try { fs.writeFileSync(seedFile, JSON.stringify(merged, null, 2), 'utf8'); } catch(e){}
        }
        console.log(`[상품 동기화] 마스터 상품 데이터 ${merged.length}건 봇 저장 완료`);
      }
    } catch(e){}
    return;
  }

  // 4. 설정 동기화
  if (topic === TOPIC_SETTINGS_1060) {
    try {
      fs.writeFileSync(SETTINGS_BACKUP_FILE, message.toString(), 'utf8');
      const s = JSON.parse(message.toString());
      if (s.younmePw) {
        process.env.YOUNME_PASSWORD = s.younmePw;
        updateEnvFile('YOUNME_PASSWORD', s.younmePw);
      }
      if (s.younmeId) {
        process.env.YOUNME_USER_ID = s.younmeId;
        updateEnvFile('YOUNME_USER_ID', s.younmeId);
      }
      const mainUrl = String(s.discordWebhookUrl || getDiscordWebhookUrl() || '').trim();
      const whUrl = String(s.warehouseDiscordWebhookUrl || getWarehouseDiscordWebhookUrl() || '').trim();
      const tempUrl = String(s.tempDiscordWebhookUrl || getTempDiscordWebhookUrl() || '').trim();
      if (mainUrl || whUrl || tempUrl) {
        client.publish(
          TOPIC_WORKER_CONFIG_1060,
          JSON.stringify({
            discordWebhookUrl: mainUrl,
            warehouseDiscordWebhookUrl: whUrl,
            tempDiscordWebhookUrl: tempUrl,
            updatedAt: Date.now(),
          }),
          { qos: 1, retain: true }
        );
      }
      console.log('[설정 동기화] 점장님 설정(계정/디스코드)이 봇에 저장되었습니다.');
    } catch(e){}
    return;
  }

  // 4-1. 근무자 폰 웹훅 미동기화 시 디스코드 대리 발송 릴레이
  if (topic === TOPIC_DISCORD_RELAY_1060) {
    try {
      const msg = JSON.parse(message.toString());
      if (msg && typeof msg.message === 'string' && msg.message.trim()) {
        console.log(`[디스코드 릴레이] 근무자(${msg.senderName || '근무자'}) 알림 대리 발송`);
        sendDiscord(msg.message);
      }
    } catch (e) {}
    return;
  }

  // 5. 발주 내역 PC 동기화
  if (topic === TOPIC_HISTORY_1060) {
    try {
      const msg = JSON.parse(message.toString());
      const historyList = Array.isArray(msg) ? msg : (msg.history || []);
      if (Array.isArray(historyList)) {
        saveOrderHistoryToDisk(historyList);
      }
    } catch (e) {}
    return;
  }

  // 5. ★ 자동 발주 검토 및 실행 신호 ★
  if (topic === TOPIC_AUTO_ORDER_1060) {
    try {
      const payload = JSON.parse(message.toString());
      const { audits, workerName, category } = payload;
      
      console.log('\n========================================================');
      console.log(`🤖 [자동 발주 검토 신호 수신!] (${new Date().toLocaleTimeString('ko-KR')})`);
      console.log(`   근무자: ${workerName || '알 수 없음'}, 분류: ${category || 'YOUNME'}, 품목 수: ${audits?.length || 0}건`);

      if (!audits || audits.length === 0) {
        console.log('   [자동발주 스킵] 스캔된 항목이 0건입니다.');
        sendDiscord(`ℹ️ **[자동발주 스킵]** 근무자(${workerName})의 스캔 리스트가 0건이라 발주를 진행하지 않았습니다.`);
        return;
      }

      const masterProducts = getMasterProducts();
      console.log(`   기준 상품 마스터: 총 ${masterProducts.length}개 품목 대조 중...`);
      const productMap = new Map();
      masterProducts.forEach(p => productMap.set(p.barcode, p));

      // 미검수 품목 판별 및 발주 수량 계산
      const unverifiedItems = [];
      const orderItems = [];

      for (const audit of audits) {
        if (audit.isUnmapped) {
          unverifiedItems.push(audit.productName || `미등록 바코드 (${audit.barcode})`);
          continue;
        }

        const product = productMap.get(audit.barcode);
        // 점장님이 한 번이라도 검수(목표/단위 수정 또는 적절함 체크)한 상품인가? (updatedAt 확인)
        if (!product || !product.updatedAt) {
          unverifiedItems.push(audit.productName || product?.name || audit.barcode);
          continue;
        }

        const ORDER_SUBSTITUTE_RULES = {
          '8807949110270': {
            orderBarcode: '9908024017367',
            orderProductName: '*컵앤팩]아이스커피컵(16온스)(카페)',
            orderMinQty: 50,
            cost: 107,
            price: 0,
          },
        };

        const targetStock = (product && product.targetStock !== undefined) ? product.targetStock : (audit.targetStock !== undefined ? audit.targetStock : 1);
        const baseMinOrderQty = (product && product.minOrderQty !== undefined) ? Math.max(1, product.minOrderQty) : (audit.minOrderQty !== undefined ? Math.max(1, audit.minOrderQty) : 1);
        const currentStock = audit.stockCount || 0;
        const deficit = Math.max(0, targetStock - currentStock);

        const sub = deficit > 0 ? ORDER_SUBSTITUTE_RULES[audit.barcode] : null;
        const minOrderQty = sub ? sub.orderMinQty : baseMinOrderQty;

        const finalOrderQty = deficit === 0
          ? 0
          : deficit <= minOrderQty
          ? minOrderQty
          : Math.ceil(deficit / minOrderQty) * minOrderQty;

        if (finalOrderQty > 0) {
          orderItems.push({
            barcode: sub ? sub.orderBarcode : audit.barcode,
            productName: sub ? sub.orderProductName : (product.name || audit.productName),
            finalOrderQty,
            minOrderQty,
            cost: sub ? sub.cost : (product.cost || 0),
            price: sub ? sub.price : (product.price || 0),
          });
        }
      }

      // 미검수 신상품이 섞여 있는 경우 -> 자동 발주 중단 & 수동 발주 유도 알림
      if (unverifiedItems.length > 0) {
        const sampleList = unverifiedItems.slice(0, 3).join(', ');
        const extraCount = unverifiedItems.length > 3 ? ` 외 ${unverifiedItems.length - 3}개` : '';
        console.log(`❌ [자동발주 중단] 미검수 상품 ${unverifiedItems.length}개 발견: ${sampleList}${extraCount}`);
        sendDiscord(`⚠️ **[자동발주 중단]** 점장님이 세팅(검수)하지 않은 신상품/미등록 품목이 총 ${unverifiedItems.length}개 섞여 있어 자동 발주를 멈췄습니다!\n- 미검수 품목: **${sampleList}${extraCount}**\n👉 PC 관리자 화면에서 목표재고/단위를 확인 후 수동으로 발주해 주세요.`);
        return;
      }

      // 모든 상품이 검수되었으나 발주할 수량이 0인 경우
      if (orderItems.length === 0) {
        console.log('✅ [자동발주 스킵] 모든 품목의 재고가 충분하여 발주할 수량이 없습니다.');
        sendDiscord(`✅ **[자동발주 스킵]** 검수 완료된 상품들이나, 매장 재고가 목표수량 이상으로 충분하여 발주할 품목이 없습니다. (근무자: ${workerName})`);
        return;
      }

      const isYounme = category !== 'SPCHAIN';
      const vendorName = isYounme ? '유앤미24' : '생필체인';

      if (!isYounme) {
        console.log('⚠️ [자동발주 중단] 생필체인은 수동 발주만 지원됩니다.');
        sendDiscord(`⚠️ **[수동 발주 필요]** 주류(생필체인)는 점장님 PC에서 최종 확인 후 수동으로 발주해 주세요.`);
        return;
      }

      // 유앤미 자동 발주 실행!
      console.log(`🚀 [자동발주 가동] 모든 상품(${orderItems.length}개) 검수 확인 완료! 유앤미24 발주 엔진 시작...`);
      notifyOrderStarted('YOUNME', orderItems, `자동발주 · 근무자: ${workerName}`);
      notifyCoupangItems(orderItems);

      const sendProgress = (arg1, arg2, arg3) => {
        let percent, msg;
        if (typeof arg1 === 'object') {
          percent = arg1.percent;
          msg = arg1.message;
        } else {
          percent = arg2;
          msg = arg3;
        }
        console.log(`   [자동발주 진행] ${percent}% - ${msg}`);
      };

      try {
        const result = await runDirectOrderAdd(orderItems, sendProgress);
        console.log(`\n🎉 [자동발주 완료] 성공: ${result.successCount}건, 실패: ${result.failures.length}건`);
        
        if (result.successCount > 0) {
          const successItems = orderItems.filter(item => !result.failures.some(f => f.barcode === item.barcode));
          const totalAmount = successItems.reduce((sum, item) => sum + ((item.cost || 0) * (item.finalOrderQty || 1)), 0);
          addOrderHistoryEntry({
            id: Date.now().toString(),
            orderDate: new Date().toLocaleString('ko-KR'),
            vendor: category === 'SPCHAIN' ? 'SPCHAIN' : 'YOUNME',
            items: successItems,
            totalAmount,
          });
        }
        
        let discordMsg = `🎉 **[자동발주 완료]** 유앤미24 장바구니 담기가 성공적으로 완료되었습니다!\n- 성공: **${result.successCount}건**`;
        if (result.failures.length > 0) {
          discordMsg += `\n- 실패/품절: ${result.failures.length}건 (${result.failures.map(f => f.productName).slice(0, 3).join(', ')})`;
        }
        sendDiscord(discordMsg);
        reportOrderVerification('YOUNME', result.verification, result.failures);
      } catch (err) {
        console.error('❌ [자동발주 실패]:', err.message);
        sendDiscord(`🚨 **[자동발주 실패]** 발주 엔진 실행 중 오류가 발생했습니다: ${err.message}`);
      }

    } catch (e) {
      console.error('자동발주 처리 중 예외 발생:', e);
    }
    return;
  }

  // 6. 원격 수동 발주 요청 (AdminDashboard 웹화면에서 [발주하기] 누른 경우)
  if (topic !== TOPIC_REQ_YOUNME && topic !== TOPIC_REQ_SPCHAIN) return;

  const isYounme = topic === TOPIC_REQ_YOUNME;
  const vendorName = isYounme ? '유앤미24' : '생필체인';
  const progressTopic = isYounme ? TOPIC_PROGRESS_YOUNME : TOPIC_PROGRESS_SPCHAIN;
  const resTopic = isYounme ? TOPIC_RES_YOUNME : TOPIC_RES_SPCHAIN;

  console.log('\n========================================================');
  console.log(`🔔 [${vendorName} 원격 주문 신호 수신!] (${new Date().toLocaleTimeString('ko-KR')})`);

  let data;
  try {
    data = JSON.parse(message.toString());
  } catch (err) {
    console.error('❌ 잘못된 주문 데이터 형식:', err.message);
    return;
  }

  const { items, orderId, credentials } = data;
  console.log(`   주문 ID: ${orderId || 'N/A'}, 주문 품목 수: ${items?.length || 0}건`);
  if (credentials && credentials.pw) {
    process.env.YOUNME_PASSWORD = credentials.pw;
    if (credentials.id) process.env.YOUNME_USER_ID = credentials.id;
    updateEnvFile('YOUNME_PASSWORD', credentials.pw);
    if (credentials.id) updateEnvFile('YOUNME_USER_ID', credentials.id);
  }

  const sendProgress = (arg1, arg2, arg3) => {
    let status, percent, msg;
    if (typeof arg1 === 'object') {
      status = arg1.status || 'PROCESSING';
      percent = arg1.percent;
      msg = arg1.message;
    } else {
      status = arg1;
      percent = arg2;
      msg = arg3;
    }
    console.log(`   [진행] ${percent}% - ${msg}`);
    client.publish(progressTopic, JSON.stringify({
      orderId,
      status,
      percent,
      message: msg,
    }));
  };

  try {
    notifyOrderStarted(isYounme ? 'YOUNME' : 'SPCHAIN', items, '원격 발주');
    if (isYounme) notifyCoupangItems(items);
    sendProgress('LOGGING_IN', 15, `매장 PC에서 ${vendorName} 발주 엔진을 초기화합니다...`);

    let result;
    if (isYounme) {
      result = await runDirectOrderAdd(items, sendProgress, credentials);
    } else {
      result = await runSpchainOrder({ items }, sendProgress);
    }

    console.log(`\n✅ [${vendorName}] 처리 완료! (성공: ${result.successCount}건)`);
    const missingSet = reportOrderVerification(isYounme ? 'YOUNME' : 'SPCHAIN', result.verification, result.failures);
    
    if (result.successCount > 0) {
      const successItems = items.filter(item =>
        !result.failures.some(f => f.barcode === item.barcode) && !missingSet.has(item.barcode)
      );
      const totalAmount = successItems.reduce((sum, item) => sum + ((item.cost || 0) * (item.finalOrderQty || 1)), 0);
      addOrderHistoryEntry({
        id: orderId || Date.now().toString(),
        orderDate: new Date().toLocaleString('ko-KR'),
        vendor: isYounme ? 'YOUNME' : 'SPCHAIN',
        items: successItems,
        totalAmount,
      });
    }

    client.publish(resTopic, JSON.stringify({
      orderId,
      status: 'DONE',
      successCount: result.successCount,
      failures: result.failures,
      verification: result.verification || null,
      message: `${vendorName} 장바구니 담기 및 교차검증이 완료되었습니다!`,
    }));

  } catch (err) {
    console.error(`❌ [${vendorName}] 발주 실행 오류:`, err.message);
    sendDiscord(`❌ **[발주 오류]** ${vendorName} 원격 발주 중 오류가 발생했습니다 — ${formatKstDateTime()}\n• 사유: ${err.message}`);
    client.publish(resTopic, JSON.stringify({
      orderId,
      status: 'ERROR',
      message: `발주 실행 실패: ${err.message}`,
    }));
  }
});

client.on('error', (err) => {
  console.error('MQTT 오류:', err);
});

client.on('reconnect', () => {
  console.log('재연결 시도 중...');
});

// ========================================================
// PC 로컬 REST API 서버 (포트 3001) - 발주 내역 영구 보존 및 실시간 조회용
// ========================================================
const app = express();
app.use((req, res, next) => {
  if (req.headers['access-control-request-private-network']) {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  next();
});
app.use(cors());
app.use(express.json({ limit: '10mb' }));

app.get('/api/history', (req, res) => {
  const history = getOrderHistoryFromDisk();
  res.json({ success: true, count: history.length, history });
});

app.post('/api/history', (req, res) => {
  const { history, entry } = req.body || {};
  if (entry) {
    const updated = addOrderHistoryEntry(entry);
    return res.json({ success: true, count: updated.length, history: updated });
  }
  if (Array.isArray(history)) {
    const current = getOrderHistoryFromDisk();
    if (JSON.stringify(current) !== JSON.stringify(history)) {
      saveOrderHistoryToDisk(history);
      if (client && client.connected) {
        client.publish(TOPIC_HISTORY_1060, JSON.stringify(history), { retain: true });
      }
    }
    return res.json({ success: true, count: history.length, history });
  }
  res.status(400).json({ error: 'Invalid payload' });
});

app.post('/api/order', async (req, res) => {
  try {
    const { items, credentials } = req.body || {};
    console.log(`\n📦 [로컬 REST 발주 요청 수신] 품목 수: ${items?.length || 0}건`);

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: '주문할 품목이 없습니다.', successCount: 0, failures: [] });
    }

    if (credentials && credentials.pw) {
      process.env.YOUNME_PASSWORD = credentials.pw;
      if (credentials.id) process.env.YOUNME_USER_ID = credentials.id;
      updateEnvFile('YOUNME_PASSWORD', credentials.pw);
      if (credentials.id) updateEnvFile('YOUNME_USER_ID', credentials.id);
    }

    const sendProgress = (arg1, arg2, arg3) => {
      let percent, msg;
      if (typeof arg1 === 'object') {
        percent = arg1.percent;
        msg = arg1.message;
      } else {
        percent = arg2;
        msg = arg3;
      }
      console.log(`   [진행] ${percent}% - ${msg}`);
    };

    notifyOrderStarted('YOUNME', items, 'PC 수동발주');
    notifyCoupangItems(items);

    const result = await runDirectOrderAdd(items, sendProgress, credentials);
    const missingSet = reportOrderVerification('YOUNME', result.verification, result.failures);
    console.log(`\n🎉 [로컬 REST 발주 완료] 성공: ${result.successCount}건, 실패/누락: ${result.failures.length}건`);
    if (result.successCount > 0) {
      const successItems = items.filter(item =>
        !result.failures.some(f => f.barcode === item.barcode) && !missingSet.has(item.barcode)
      );
      removeSuccessfulAuditsFromDiskAndSync(successItems.map(i => i.barcode));
    }

    res.json(result);
  } catch (err) {
    console.error('❌ [로컬 REST 발주 실패]:', err.message);
    sendDiscord(`❌ **[발주 오류]** 유앤미24 PC 수동발주 중 오류가 발생했습니다 — ${formatKstDateTime()}\n• 사유: ${err.message}`);
    res.status(500).json({ error: err.message, successCount: 0, failures: [] });
  }
});

// 수동 교차검증 API: 실제 유앤미(상온·저온) / 생필체인(주류) 사이트 주문 내역을 읽어 요청 목록과 비교하고 디스코드 공유
app.post('/api/verify-orders', async (req, res) => {
  try {
    const { vendor = 'ALL', items = [], credentials = null } = req.body || {};
    const verification = {};

    if (vendor === 'ALL' || vendor === 'YOUNME') {
      const snap = await fetchYounmeSiteSnapshot(credentials);
      const app1Req = items.filter(i => i.vendor !== 'chilled' && i.vendor !== 'spchain').map(i => ({
        barcode: i.usingAliasBarcode || i.barcode,
        productName: i.productName,
        expectedQty: i.finalOrderQty || 1,
      }));
      const app3Req = items.filter(i => i.vendor === 'chilled').map(i => ({
        barcode: i.usingAliasBarcode || i.barcode,
        productName: i.productName,
        expectedQty: i.finalOrderQty || 1,
      }));
      verification.younme = {
        app1: app1Req.length > 0 ? reconcileOrders(app1Req, snap.app1.items, { unitLabel: '개' }) : { actualTotalOnSite: snap.app1.items.length, items: snap.app1.items },
        app3: app3Req.length > 0 ? reconcileOrders(app3Req, snap.app3.items, { unitLabel: '개' }) : { actualTotalOnSite: snap.app3.items.length, items: snap.app3.items },
      };
      if (app1Req.length > 0 || app3Req.length > 0) {
        reportOrderVerification('YOUNME', verification.younme, []);
      }
    }

    if (vendor === 'ALL' || vendor === 'SPCHAIN') {
      const spSnap = await fetchSpchainSiteSnapshot();
      const spReq = items.filter(i => i.vendor === 'spchain').map(i => {
        const boxQty = Math.max(1, Math.round((i.finalOrderQty || 1) / (i.minOrderQty || 1)));
        return {
          barcode: i.barcode,
          productName: i.productName,
          expectedQty: boxQty,
          unitLabel: '박스',
          subDetail: `${i.finalOrderQty || 1}병`,
        };
      });
      verification.spchain = spReq.length > 0
        ? reconcileOrders(spReq, spSnap, { unitLabel: '박스' })
        : { actualTotalOnSite: spSnap.length, items: spSnap };
      if (spReq.length > 0) {
        reportOrderVerification('SPCHAIN', verification.spchain, []);
      }
    }

    res.json({ success: true, verification });
  } catch (err) {
    console.error('❌ [수동 교차검증 오류]:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/history/:id', (req, res) => {
  const { id } = req.params;
  const current = getOrderHistoryFromDisk();
  const filtered = current.filter(h => h.id !== id);
  saveOrderHistoryToDisk(filtered);
  if (client && client.connected) {
    client.publish(TOPIC_HISTORY_1060, JSON.stringify(filtered), { retain: true });
  }
  res.json({ success: true, count: filtered.length, history: filtered });
});

// PC 로컬 실사 데이터 조회/저장 API

// PC 로컬 마스터 상품(목표재고/발주단위/설정상태 영구보관) 조회/저장 API
app.get('/api/products', (req, res) => {
  try {
    if (fs.existsSync(PRODUCTS_BACKUP_FILE)) {
      const data = JSON.parse(fs.readFileSync(PRODUCTS_BACKUP_FILE, 'utf8'));
      const products = Array.isArray(data) ? data : (data.products || []);
      return res.json({ success: true, count: products.length, products });
    }
  } catch (e) {
    console.error('[PC 저장소] products 읽기 오류:', e.message);
  }
  res.json({ success: true, count: 0, products: [] });
});

app.post('/api/products', (req, res) => {
  try {
    const products = req.body.products || (Array.isArray(req.body) ? req.body : []);
    if (Array.isArray(products) && products.length > 0) {
      const merged = mergeProductsSafely(products);
      fs.writeFileSync(PRODUCTS_BACKUP_FILE, JSON.stringify(merged, null, 2), 'utf8');
      const seedFile = path.join(__dirname, '..', '..', 'client', 'src', 'data', 'seedProducts.json');
      if (fs.existsSync(seedFile)) {
        try { fs.writeFileSync(seedFile, JSON.stringify(merged, null, 2), 'utf8'); } catch(e){}
      }
      console.log(`[PC 저장소] 마스터 상품 ${merged.length}건 영구 저장 완료`);

      if (client && client.connected) {
        client.publish(TOPIC_PROD_1060, JSON.stringify({
          senderId: 'BOT_REST_API',
          timestamp: Date.now(),
          data: { products: merged }
        }), { qos: 1, retain: true });
      }
      return res.json({ success: true, count: merged.length, products: merged });
    }
  } catch (e) {
    console.error('[PC 저장소] products 저장 오류:', e.message);
    return res.status(500).json({ success: false, error: e.message });
  }
  res.status(400).json({ success: false, message: '유효한 상품 배열이 제공되지 않았습니다.' });
});

app.get('/api/archived-audits', (req, res) => {
  try {
    const botDir = path.join(__dirname, '..');
    const archives = {};
    fs.readdirSync(botDir).filter(f => f.startsWith('audits_archive_')).forEach(f => {
      const dateStr = f.replace('audits_archive_', '').replace('.json', '');
      try {
        const data = JSON.parse(fs.readFileSync(path.join(botDir, f), 'utf8'));
        const list = Array.isArray(data) ? data : (data.audits || []);
        if (list.length > 0) {
          archives[dateStr] = list;
        }
      } catch(e) {}
    });
    res.json({ success: true, archives });
  } catch(e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.get('/api/audits', (req, res) => {
  try {
    if (fs.existsSync(AUDITS_BACKUP_FILE)) {
      const data = JSON.parse(fs.readFileSync(AUDITS_BACKUP_FILE, 'utf8'));
      // 오전 9시 KST 영업일 기준 (자정~오전 9시 전 야간 실사가 발주 전 초기화되지 않도록 9시간 시프트: KST +9h - 9h = UTC + 0h)
      const todayKst = new Date(Date.now()).toISOString().slice(0, 10);
      const fileKst = data.timestamp ? new Date(data.timestamp).toISOString().slice(0, 10) : todayKst;
      if (fileKst !== todayKst) {
        try {
          const archiveFile = path.join(__dirname, '..', `audits_archive_${fileKst}.json`);
          if (!fs.existsSync(archiveFile)) {
            fs.copyFileSync(AUDITS_BACKUP_FILE, archiveFile);
          }
          fs.unlinkSync(AUDITS_BACKUP_FILE);
        } catch (e) {}
        return res.json({ success: true, count: 0, audits: [] });
      }
      const audits = data.audits || (Array.isArray(data) ? data : []);
      return res.json({
        success: true,
        count: audits.length,
        timestamp: data.timestamp,
        tombstones: data.tombstones || {},
        clearedAt: data.clearedAt || 0,
        audits
      });
    }
  } catch (e) {
    console.error('[PC 저장소] audits 읽기 오류:', e.message);
  }
  res.json({ success: true, count: 0, tombstones: {}, clearedAt: 0, audits: [] });
});

app.post('/api/audits', (req, res) => {
  try {
    const { audits, tombstones, clearedAt, senderId, senderRole, subType, isClear, broadcast } = req.body || {};
    if (isClear) {
      try {
        if (fs.existsSync(AUDITS_BACKUP_FILE)) {
          const emergencyFile = path.join(__dirname, '..', 'audits_last_cleared_backup.json');
          fs.copyFileSync(AUDITS_BACKUP_FILE, emergencyFile);
          fs.unlinkSync(AUDITS_BACKUP_FILE);
        }
      } catch (e) {}
      return res.json({ success: true, count: 0, audits: [] });
    }
    if (Array.isArray(audits)) {
      const payload = {
        type: 'AUDITS_UPDATE',
        senderId: senderId || 'REST_API',
        senderRole: senderRole || 'ADMIN',
        ...(subType ? { subType } : {}),
        storeId: '1060',
        timestamp: Date.now(),
        tombstones: tombstones || {},
        clearedAt: clearedAt || 0,
        audits,
      };
      fs.writeFileSync(AUDITS_BACKUP_FILE, JSON.stringify(payload), 'utf8');
      lastSyncedFirebaseAuditTs = payload.timestamp;
      void fbPut('audits_sync', payload);
      if (broadcast === true && client && client.connected) {
        const payloadStr = JSON.stringify(payload);
        if (payloadStr.length <= 3000) {
          client.publish(TOPIC_SYNC_1060, payloadStr, { qos: 1, retain: true });
        } else {
          client.publish(TOPIC_SYNC_1060, JSON.stringify({
            type: 'FIREBASE_SYNC_PING',
            senderId: payload.senderId,
            senderRole: payload.senderRole,
            storeId: '1060',
            timestamp: payload.timestamp,
            audits: [],
          }), { qos: 1, retain: false });
        }
      }
      return res.json({ success: true, count: audits.length, audits });
    }
  } catch (e) {
    console.error('[PC 저장소] audits 저장 오류:', e.message);
  }
  res.status(400).json({ success: false, error: 'Invalid payload' });
});

app.get('/api/restore-backup', (req, res) => {
  try {
    const emergencyFile = path.join(__dirname, '..', 'audits_last_cleared_backup.json');
    if (fs.existsSync(emergencyFile)) {
      const data = JSON.parse(fs.readFileSync(emergencyFile, 'utf8'));
      const audits = data.audits || (Array.isArray(data) ? data : []);
      return res.json({
        success: true,
        count: audits.length,
        timestamp: data.timestamp,
        reason: data.reason || '직전 실사/발주 백업',
        audits
      });
    }
  } catch (e) {
    console.error('[PC 저장소] restore-backup 읽기 오류:', e.message);
  }
  res.json({ success: false, count: 0, audits: [] });
});

app.get('/api/latest-order', (req, res) => {
  try {
    const history = getOrderHistoryFromDisk();
    if (history.length > 0) {
      return res.json({ success: true, order: history[0] });
    }
  } catch (e) {}
  res.json({ success: false, order: null });
});

app.get('/api/pending-dplus1', async (req, res) => {
  try {
    const data = await fetchPendingDPlus1Barcodes();
    return res.json({ success: true, barcodes: data.barcodes || [], details: data.details || [] });
  } catch (e) {
    return res.json({ success: false, barcodes: [], details: [] });
  }
});

app.get('/api/mon-thu-check', (req, res) => {
  try {
    if (fs.existsSync(MON_THU_BACKUP_FILE)) {
      const data = JSON.parse(fs.readFileSync(MON_THU_BACKUP_FILE, 'utf8'));
      return res.json({ success: true, state: data });
    }
  } catch (e) {}
  res.json({ success: true, state: null });
});

app.post('/api/mon-thu-check', (req, res) => {
  try {
    const state = req.body;
    if (state && typeof state.weekKey === 'string') {
      fs.writeFileSync(MON_THU_BACKUP_FILE, JSON.stringify(state, null, 2), 'utf8');
      if (client && client.connected) {
        client.publish(TOPIC_MON_THU_1060, JSON.stringify(state), { qos: 1, retain: true });
      }
      return res.json({ success: true, state });
    }
  } catch (e) {
    console.error('[월·목 정기체크] 저장 오류:', e.message);
  }
  res.status(400).json({ success: false });
});

app.get('/api/store-ops', (req, res) => {
  try {
    const state = readStoreOpsFromDisk();
    return res.json({ success: true, state });
  } catch (e) {
    return res.status(500).json({ success: false, error: e.message });
  }
});

app.post('/api/store-ops', (req, res) => {
  try {
    const incoming = req.body;
    if (incoming && typeof incoming === 'object') {
      const merged = mergeAndSaveStoreOpsToDisk(incoming);
      if (incoming.warehouseSnapshots) {
        saveWarehouseSnapshotJpgsToDisk(incoming.warehouseSnapshots);
      }
      return res.json({ success: true, state: merged });
    }
  } catch (e) {
    console.error('[PC 저장소] /api/store-ops 저장 오류:', e.message);
  }
  res.status(400).json({ success: false });
});

app.post('/api/store-ops/clear-photos', (req, res) => {
  try {
    const cur = readStoreOpsFromDisk();
    const clearedAt = (req.body && typeof req.body.clearedAt === 'number') ? req.body.clearedAt : Date.now();
    cur.warehouseSnapshots = {};
    cur.photosClearedAt = Math.max(cur.photosClearedAt || 0, clearedAt);
    cur.updatedAt = Date.now();
    fs.writeFileSync(STORE_OPS_BACKUP_FILE, JSON.stringify(cur, null, 2), 'utf8');
    if (client && client.connected) {
      client.publish(
        TOPIC_STORE_OPS_PHOTOS_1060,
        JSON.stringify({ warehouseSnapshots: {}, clearedAt: cur.photosClearedAt, updatedAt: cur.updatedAt }),
        { qos: 1, retain: true }
      );
    }
    console.log('[PC 저장소] 창고 사진 현황 초기화 완료');
    return res.json({ success: true, state: cur });
  } catch (e) {
    console.error('[PC 저장소] 창고 사진 초기화 오류:', e.message);
  }
  res.status(500).json({ success: false });
});

app.post('/api/season-alert-claim', (req, res) => {
  const alertKey = req.body && typeof req.body.alertKey === 'string' ? req.body.alertKey.trim() : '';
  if (!alertKey) return res.status(400).json({ claimed: false });
  const claimed = claimSeasonAlertKey(alertKey);
  res.json({ claimed });
});

// ============================================================
// 쿠팡 입고가 기준 자동 담기 & 결재 승인 API (PC 로컬 봇)
// ============================================================
app.post('/api/coupang/check-and-cart', async (req, res) => {
  try {
    const {
      barcode,
      productName,
      targetCost = 0,
      orderQty = 1,
      minOrderQty = 1,
      savedCoupangUrl = '',
      tolerancePct = 0.03,
      autoAddIfWithinBudget = true,
    } = req.body || {};

    if (!productName) {
      return res.status(400).json({ ok: false, status: 'BAD_REQUEST', message: '상품명이 누락되었습니다.' });
    }

    console.log(
      `[쿠팡 봇] 가격 조회 시작: ${productName} (입고가: ${targetCost}원, 발주수량: ${orderQty}, 허용: +${Math.round(
        tolerancePct * 100
      )}%)`
    );

    const result = await checkAndCartCoupang({
      barcode,
      productName,
      targetCost: Number(targetCost) || 0,
      orderQty: Number(orderQty) || 1,
      minOrderQty: Number(minOrderQty) || 1,
      savedCoupangUrl,
      tolerancePct: Number(tolerancePct) >= 0 ? Number(tolerancePct) : 0.03,
      autoAddIfWithinBudget: autoAddIfWithinBudget !== false,
    });

    if (result.status === 'AUTO_ADDED' && result.best) {
      const b = result.best;
      const shipLabel = b.isRocket
        ? '로켓배송(무료)'
        : b.shippingFee > 0
        ? `일반(배송비 ${b.shippingFee.toLocaleString()}원 포함)`
        : '일반(무료배송)';
      sendDiscord(
        `🛒 **[쿠팡 자동 담기 완료]** — ${formatKstDateTime()}\n` +
          `• 상품: ${productName}\n` +
          `• 선택 상품: ${b.title}\n` +
          `• 실입고가(배송비 포함): **${b.effectiveUnitCost.toLocaleString()}원/개** (기존 입고가 ${Number(
            targetCost
          ).toLocaleString()}원 대비 ${b.diffPct >= 0 ? '+' : ''}${b.diffPct}%)\n` +
          `• 배송/수량: ${shipLabel} · ${b.packSize}개입 × ${b.packQty}세트 (총 ${b.totalOrderCost.toLocaleString()}원)`
      );
    }

    return res.json(result);
  } catch (err) {
    console.error('[쿠팡 봇] 가격 조회/담기 오류:', err);
    return res.status(500).json({
      ok: false,
      status: 'ERROR',
      message: `쿠팡 조회 중 오류가 발생했습니다: ${err.message}`,
    });
  }
});

app.post('/api/coupang/approve-cart', async (req, res) => {
  try {
    const {
      barcode,
      productName,
      prevCost = 0,
      newCost = 0,
      updateCost = true,
      candidate,
      packQty,
    } = req.body || {};

    if (!candidate || !candidate.url) {
      return res.status(400).json({ ok: false, status: 'BAD_REQUEST', message: '선택된 쿠팡 상품 정보가 없습니다.' });
    }

    const finalPackQty = Math.max(1, Math.round(Number(packQty || candidate.packQty || 1)));
    const cartRes = await addCoupangToCart({
      productUrl: candidate.url,
      packQty: finalPackQty,
    });

    if (!cartRes.ok) {
      return res.json(cartRes);
    }

    const shipLabel = candidate.isRocket
      ? '로켓배송(무료)'
      : candidate.shippingFee > 0
      ? `일반(배송비 ${Number(candidate.shippingFee).toLocaleString()}원 포함)`
      : '일반(무료배송)';

    const costLine = updateCost
      ? `• 입고가 수정: **${Number(prevCost).toLocaleString()}원 → ${Number(newCost).toLocaleString()}원/개** (사장님 결재 승인)`
      : `• 입고가 유지: **${Number(prevCost).toLocaleString()}원/개** (이번만 담기 · 실입고가 ${Number(
          candidate.effectiveUnitCost || newCost
        ).toLocaleString()}원)`;

    sendDiscord(
      `✅ **[쿠팡 결재 승인 & 장바구니 담기]** — ${formatKstDateTime()}\n` +
        `• 상품: ${productName || barcode}\n` +
        `• 선택 상품: ${candidate.title}\n` +
        `${costLine}\n` +
        `• 배송/수량: ${shipLabel} · ${candidate.packSize || 1}개입 × ${finalPackQty}세트 (총 ${Number(
          candidate.totalOrderCost || 0
        ).toLocaleString()}원)`
    );

    return res.json({
      ...cartRes,
      status: 'APPROVED_ADDED',
      updatedCost: updateCost ? Number(newCost) : Number(prevCost),
      barcode,
    });
  } catch (err) {
    console.error('[쿠팡 봇] 결재 승인 담기 오류:', err);
    return res.status(500).json({
      ok: false,
      status: 'ERROR',
      message: `쿠팡 장바구니 담기 오류: ${err.message}`,
    });
  }
});

app.post('/api/coupang/open-login', async (req, res) => {
  try {
    const result = await openCoupangLoginSession();
    return res.json(result);
  } catch (err) {
    return res.status(500).json({ ok: false, message: err.message });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', server: 'unifiedBot', botVersion: BOT_VERSION, coupangEnabled: true, historyCount: getOrderHistoryFromDisk().length });
});

// 기동 10초 후 및 매 1시간마다 발주 패턴 변경 사전 예고 / 2028년 이후 달력 만료 알림 체크
setTimeout(() => runBotSeasonAlertCheck(), 10000);
setInterval(() => runBotSeasonAlertCheck(), 60 * 60 * 1000);

const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

const BOT_PORT = process.env.BOT_PORT || 3001;
app.listen(BOT_PORT, () => {
  console.log(`[PC 저장소 서버] http://localhost:${BOT_PORT} 가동 완료 (발주 내역 영구 보존 API)`);
}).on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`[PC 저장소 서버] 포트 ${BOT_PORT}이 이미 활성화되어 있습니다.`);
  } else {
    console.error('[PC 저장소 서버 오류]:', err.message);
  }
});

