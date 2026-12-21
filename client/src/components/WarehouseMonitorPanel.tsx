import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Package,
  AlertTriangle,
  Check,
  Trash2,
  Plus,
  Send,
  ScanLine,
} from 'lucide-react';
import { Product } from '../types';
import {
  StoreOpsState,
  WAREHOUSE_ZONES,
  WarehouseAlertItem,
  WarehouseAlertTag,
  WarehouseZoneId,
} from '../services/storeOpsStorage';
import { storageService } from '../services/storage';
import { cloudSyncService } from '../services/cloudSyncService';
import { formatKstDateTime, sendDiscordWithImages } from '../utils/discordFormat';
import { BarcodeScanner } from './BarcodeScanner';
import { soundManager } from '../services/sound';

interface WarehouseMonitorPanelProps {
  workerName: string;
  products: Product[];
  storeOps: StoreOpsState;
  onUpdateStoreOps: (next: StoreOpsState) => void;
  onSendDiscord: (message: string) => void;
  onToast: (text: string, sub?: string) => void;
}

const TAG_META: Record<WarehouseAlertTag, { label: string; badgeClass: string }> = {
  NOT_DISPLAYED: { label: '🚫 매대 미진열', badgeClass: 'bg-rose-100 text-rose-800 border-rose-200' },
  OVERSTOCK: { label: '📦 과다 재고', badgeClass: 'bg-amber-100 text-amber-800 border-amber-200' },
  EXPIRY_SOON: { label: '⏳ 기한 임박', badgeClass: 'bg-purple-100 text-purple-800 border-purple-200' },
};

async function compressImageFile(
  file: File,
  maxSize: number,
  quality: number
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let w = img.width;
        let h = img.height;
        if (w > h && w > maxSize) {
          h = Math.round((h * maxSize) / w);
          w = maxSize;
        } else if (h > maxSize) {
          w = Math.round((w * maxSize) / h);
          h = maxSize;
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas context error'));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function formatDaysAgo(iso?: string): string {
  if (!iso) return '미촬영';
  const diffMs = Date.now() - new Date(iso).getTime();
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours < 1) return '방금 전';
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.floor(hours / 24);
  return `${days}일 전`;
}

export const WarehouseMonitorPanel: React.FC<WarehouseMonitorPanelProps> = ({
  workerName,
  products,
  storeOps,
  onUpdateStoreOps,
  onSendDiscord,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<'PHOTOS' | 'ALERTS'>('PHOTOS');
  const [selectedZone, setSelectedZone] = useState<WarehouseZoneId>('SHELF_A_SHORT');
  // 각 촬영본: thumb(MQTT/관리자용 경량) + hiRes(디스코드 고화질 첨부용)
  const [draftPhotos, setDraftPhotos] = useState<Array<{ thumb: string; hiRes: string }>>([]);
  const [zoneNote, setZoneNote] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 주의 재고 등록 상태
  const [showScanner, setShowScanner] = useState(false);
  const [alertBarcode, setAlertBarcode] = useState('');
  const [alertProductName, setAlertProductName] = useState('');
  const [alertTag, setAlertTag] = useState<WarehouseAlertTag>('NOT_DISPLAYED');
  const [alertMemo, setAlertMemo] = useState('');

  const activeZoneConfig = WAREHOUSE_ZONES.find((z) => z.id === selectedZone)!;
  const activeSnapshot = storeOps.warehouseSnapshots[selectedZone];

  const activeAlerts = useMemo(
    () => storeOps.warehouseAlerts.filter((a) => !a.resolvedAt),
    [storeOps.warehouseAlerts]
  );

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const remain = Math.max(0, 4 - draftPhotos.length);
    const chosen = Array.from(files).slice(0, remain);

    try {
      const processed = await Promise.all(
        chosen.map(async (f) => ({
          thumb: await compressImageFile(f, 420, 0.48),
          hiRes: await compressImageFile(f, 1600, 0.85),
        }))
      );
      setDraftPhotos((prev) => [...prev, ...processed].slice(0, 4));
      soundManager.playScanSuccess();
    } catch (err) {
      console.error('Image compress error:', err);
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveZoneSnapshot = async () => {
    if (draftPhotos.length === 0 || isUploading) return;
    setIsUploading(true);
    try {
      const nowIso = new Date().toISOString();
      const nextState: StoreOpsState = {
        ...storeOps,
        warehouseSnapshots: {
          ...storeOps.warehouseSnapshots,
          [selectedZone]: {
            zoneId: selectedZone,
            photos: draftPhotos.map((p) => p.thumb),
            workerName: workerName || '근무자',
            updatedAt: nowIso,
            note: zoneNote.trim() || undefined,
          },
        },
        updatedAt: Date.now(),
      };
      onUpdateStoreOps(nextState);
      cloudSyncService.broadcastStoreOpsPhotos(nextState.warehouseSnapshots);

      const msg = [
        `📦 **[창고 모니터링 · ${activeZoneConfig.title}]** — ${formatKstDateTime()}`,
        `• **근무자**: ${workerName}`,
        `• **촬영 장수**: ${draftPhotos.length}장 (고화질 분할 촬영)`,
        zoneNote.trim() ? `• **메모**: ${zoneNote.trim()}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const curSettings = storageService.getSettings();
      const webhookUrl = (
        curSettings.warehouseDiscordWebhookUrl ||
        curSettings.discordWebhookUrl ||
        ''
      ).trim();
      if (webhookUrl) {
        await sendDiscordWithImages(
          webhookUrl,
          msg,
          draftPhotos.map((p) => p.hiRes),
          selectedZone.toLowerCase()
        );
      } else {
        onSendDiscord(msg);
      }

      soundManager.playSaveSuccess();
      setDraftPhotos([]);
      setZoneNote('');
      onToast(`📸 [${activeZoneConfig.shortLabel}] 저장 완료!`, '관리자 창고 현황판 & 디스코드 전송됨');
    } finally {
      setIsUploading(false);
    }
  };

  const handleBarcodeDetected = (code: string) => {
    setAlertBarcode(code);
    const found = products.find((p) => p.barcode === code);
    if (found) {
      setAlertProductName(found.name);
    }
    setShowScanner(false);
    soundManager.playScanSuccess();
  };

  const handleAddAlert = () => {
    if (!alertProductName.trim()) return;
    const nowIso = new Date().toISOString();
    const newItem: WarehouseAlertItem = {
      id: `wh_alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      barcode: alertBarcode.trim() || undefined,
      productName: alertProductName.trim(),
      tag: alertTag,
      memo: alertMemo.trim() || undefined,
      workerName: workerName || '근무자',
      createdAt: nowIso,
    };

    onUpdateStoreOps({
      ...storeOps,
      warehouseAlerts: [newItem, ...storeOps.warehouseAlerts],
      updatedAt: Date.now(),
    });
    soundManager.playSaveSuccess();

    const msg = [
      `⚠️ **[창고 주의 재고 등록]** — ${formatKstDateTime()}`,
      `• **분류**: ${TAG_META[alertTag].label}`,
      `• **상품명**: **${newItem.productName}**${newItem.barcode ? ` (\`${newItem.barcode}\`)` : ''}`,
      `• **근무자**: ${workerName}`,
      newItem.memo ? `• **메모**: ${newItem.memo}` : '',
      `*(관리자 발주 화면에 중복 발주 경고 배지가 자동 표시됩니다)*`,
    ]
      .filter(Boolean)
      .join('\n');
    onSendDiscord(msg);

    setAlertBarcode('');
    setAlertProductName('');
    setAlertMemo('');
    onToast('⚠️ 창고 주의 재고 등록 완료!', '관리자 발주 화면에 자동 연동됩니다');
  };

  return (
    <div className="space-y-4">
      {/* 상단 2탭 전환: ㄱ자 창고 사진 vs 주의 재고 등록 */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-sunken border border-line">
        <button
          type="button"
          onClick={() => setSubTab('PHOTOS')}
          className={`h-10 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
            subTab === 'PHOTOS'
              ? 'bg-surface text-sage-deep shadow-xs border border-sage/30'
              : 'text-ink-soft hover:text-ink'
          }`}
        >
          <Camera className="w-4 h-4" />
          <span>ㄱ자 창고 사진</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('ALERTS')}
          className={`h-10 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
            subTab === 'ALERTS'
              ? 'bg-surface text-amber-800 shadow-xs border border-amber-300'
              : 'text-ink-soft hover:text-ink'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          <span>주의 재고 ({activeAlerts.length})</span>
        </button>
      </div>

      {subTab === 'PHOTOS' ? (
        <div className="space-y-4">
          {/* ㄱ자 창고 미니맵 */}
          <div className="bg-surface border border-line rounded-3xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-ink">🗺️ ㄱ자 창고 구역 선택 (통로 40cm · 높이 2m)</h3>
              <span className="text-[10px] font-bold text-ink-faint">구역당 2~4장 분할 촬영</span>
            </div>

            {/* 시각적 ㄱ자 배치도 */}
            <div className="grid grid-cols-3 gap-2 p-2.5 rounded-2xl bg-canvas border border-line/80">
              {/* 위 가로: ㄱ자 선반 A (입구 짧은쪽) + ㄱ자 선반 B (안쪽 긴쪽) */}
              <button
                type="button"
                onClick={() => {
                  setSelectedZone('SHELF_A_SHORT');
                  setDraftPhotos([]);
                }}
                className={`col-span-1 p-2.5 rounded-xl border text-left transition-all ${
                  selectedZone === 'SHELF_A_SHORT'
                    ? 'bg-sage text-white border-sage-deep shadow-sm'
                    : 'bg-white text-ink border-line hover:bg-sunken'
                }`}
              >
                <p className="text-[11px] font-extrabold leading-tight">ㄱ자 선반 A</p>
                <p className={`text-[10px] mt-0.5 ${selectedZone === 'SHELF_A_SHORT' ? 'text-white/85' : 'text-ink-faint'}`}>
                  짧은쪽 · {formatDaysAgo(storeOps.warehouseSnapshots.SHELF_A_SHORT?.updatedAt)}
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedZone('SHELF_B_LONG');
                  setDraftPhotos([]);
                }}
                className={`col-span-2 p-2.5 rounded-xl border text-left transition-all ${
                  selectedZone === 'SHELF_B_LONG'
                    ? 'bg-sage text-white border-sage-deep shadow-sm'
                    : 'bg-white text-ink border-line hover:bg-sunken'
                }`}
              >
                <p className="text-[11px] font-extrabold leading-tight">ㄱ자 선반 B (안쪽 · 긴쪽)</p>
                <p className={`text-[10px] mt-0.5 ${selectedZone === 'SHELF_B_LONG' ? 'text-white/85' : 'text-ink-faint'}`}>
                  긴 선반 · {formatDaysAgo(storeOps.warehouseSnapshots.SHELF_B_LONG?.updatedAt)}
                </p>
              </button>

              {/* 아래: 통로 + 바닥/박스 + 워크인 */}
              <button
                type="button"
                onClick={() => {
                  setSelectedZone('FLOOR_BOX');
                  setDraftPhotos([]);
                }}
                className={`col-span-2 p-2.5 rounded-xl border text-left transition-all ${
                  selectedZone === 'FLOOR_BOX'
                    ? 'bg-amber-500 text-white border-amber-600 shadow-sm'
                    : 'bg-white text-ink border-line hover:bg-sunken'
                }`}
              >
                <p className="text-[11px] font-extrabold leading-tight">📦 바닥 · 생수 · 박스 구역</p>
                <p className={`text-[10px] mt-0.5 ${selectedZone === 'FLOOR_BOX' ? 'text-white/85' : 'text-ink-faint'}`}>
                  {formatDaysAgo(storeOps.warehouseSnapshots.FLOOR_BOX?.updatedAt)}
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedZone('WALKIN_INSIDE');
                  setDraftPhotos([]);
                }}
                className={`col-span-1 p-2.5 rounded-xl border text-left transition-all ${
                  selectedZone === 'WALKIN_INSIDE'
                    ? 'bg-blue-600 text-white border-blue-700 shadow-sm'
                    : 'bg-white text-ink border-line hover:bg-sunken'
                }`}
              >
                <p className="text-[11px] font-extrabold leading-tight">❄️ 워크인</p>
                <p className={`text-[10px] mt-0.5 ${selectedZone === 'WALKIN_INSIDE' ? 'text-white/85' : 'text-ink-faint'}`}>
                  {formatDaysAgo(storeOps.warehouseSnapshots.WALKIN_INSIDE?.updatedAt)}
                </p>
              </button>
            </div>
          </div>

          {/* 선택된 구역 촬영 영역 */}
          <div className="bg-surface border border-line rounded-3xl p-5 shadow-sm space-y-4">
            <div>
              <h3 className="text-sm font-extrabold text-ink">{activeZoneConfig.title}</h3>
              <p className="text-[11px] text-ink-soft mt-0.5">{activeZoneConfig.description}</p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />

            {/* 촬영된 사진 그리드 (최대 4장) */}
            <div className="grid grid-cols-2 gap-2.5">
              {draftPhotos.map((p, idx) => (
                <div key={idx} className="relative rounded-2xl overflow-hidden border border-line aspect-[4/3] bg-sunken">
                  <img src={p.thumb} alt={`창고 ${idx + 1}`} className="w-full h-full object-cover" />
                  <span className="absolute top-1.5 left-1.5 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-ink/75 text-white">
                    {idx + 1}번 컷
                  </span>
                  <button
                    type="button"
                    onClick={() => setDraftPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-rose-600/90 text-white flex items-center justify-center"
                    aria-label="삭제"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              {draftPhotos.length < 4 && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-2xl border-2 border-dashed border-sage/50 bg-sage-50/50 hover:bg-sage-50 aspect-[4/3] flex flex-col items-center justify-center gap-1.5 text-sage-deep transition-colors"
                >
                  <Plus className="w-6 h-6" />
                  <span className="text-xs font-extrabold">
                    {draftPhotos.length === 0 ? '사진 찍기 (상단)' : `사진 추가 (${draftPhotos.length}/4)`}
                  </span>
                  <span className="text-[10px] text-sage">상·중·하 나눠서 촬영</span>
                </button>
              )}
            </div>

            <input
              type="text"
              placeholder="구역 메모 (예: 컵라면 박스 여유 많음, 생수 2L 3번들 남음)"
              value={zoneNote}
              onChange={(e) => setZoneNote(e.target.value)}
              className="w-full h-10 px-3.5 rounded-xl bg-sunken text-xs text-ink focus:outline-none focus:ring-2 focus:ring-sage focus:bg-white"
            />

            <button
              type="button"
              disabled={draftPhotos.length === 0 || isUploading}
              onClick={handleSaveZoneSnapshot}
              className={`w-full h-12 rounded-2xl font-extrabold text-sm shadow-sm flex items-center justify-center gap-2 transition-all ${
                draftPhotos.length > 0 && !isUploading
                  ? 'bg-sage hover:bg-sage-deep text-white'
                  : 'bg-sunken text-ink-faint cursor-not-allowed'
              }`}
            >
              <Send className="w-4 h-4" />
              <span>
                {isUploading
                  ? '전송 중...'
                  : `📸 ${activeZoneConfig.shortLabel} 사진 ${draftPhotos.length}장 저장 & 전송`}
              </span>
            </button>

            {/* 직전 등록된 사진 미리보기 */}
            {activeSnapshot && activeSnapshot.photos.length > 0 && (
              <div className="pt-3 border-t border-line space-y-2">
                <p className="text-[11px] font-bold text-ink-faint">
                  직전 기록: {activeSnapshot.workerName} · {formatDaysAgo(activeSnapshot.updatedAt)}
                  {activeSnapshot.note ? ` · "${activeSnapshot.note}"` : ''}
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {activeSnapshot.photos.map((src, idx) => (
                    <img
                      key={idx}
                      src={src}
                      alt={`직전 ${idx + 1}`}
                      className="w-full aspect-square object-cover rounded-xl border border-line"
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* 창고 주의 재고 등록 탭 */
        <div className="space-y-4">
          <div className="bg-surface border border-line rounded-3xl p-5 shadow-sm space-y-3.5">
            <div>
              <h3 className="text-sm font-extrabold text-ink">⚠️ 창고 주의 재고 콕 집기</h3>
              <p className="text-[11px] text-ink-soft mt-0.5">
                창고에 쌓여있거나 매대에 못 나간 상품을 등록하면 점장님 발주 화면에 중복 발주 경고가 뜹니다.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowScanner((v) => !v)}
              className="w-full h-10 rounded-xl bg-sunken hover:bg-line/60 text-xs font-extrabold text-ink flex items-center justify-center gap-1.5"
            >
              <ScanLine className="w-4 h-4" />
              <span>{showScanner ? '▲ 바코드 스캐너 닫기' : '📷 바코드 스캔으로 상품 자동 입력'}</span>
            </button>

            {showScanner && (
              <BarcodeScanner onDetected={handleBarcodeDetected} isPaused={false} />
            )}

            <div className="space-y-2.5">
              <input
                type="text"
                placeholder="상품명 입력 (바코드 스캔 시 자동 입력)"
                value={alertProductName}
                onChange={(e) => setAlertProductName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-sunken text-sm font-bold text-ink focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
              />

              <div className="grid grid-cols-3 gap-1.5">
                {(Object.keys(TAG_META) as WarehouseAlertTag[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setAlertTag(t)}
                    className={`py-2 px-1.5 rounded-xl text-[11px] font-extrabold border transition-all ${
                      alertTag === t
                        ? TAG_META[t].badgeClass + ' ring-2 ring-offset-1 ring-ink/20'
                        : 'bg-canvas text-ink-soft border-line'
                    }`}
                  >
                    {TAG_META[t].label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                placeholder="간단 메모 (예: 창고 2층에 2박스 남음, 매대 자리 없음)"
                value={alertMemo}
                onChange={(e) => setAlertMemo(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-sunken text-xs text-ink focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
              />
            </div>

            <button
              type="button"
              disabled={!alertProductName.trim()}
              onClick={handleAddAlert}
              className={`w-full h-12 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
                alertProductName.trim()
                  ? 'bg-amber-500 hover:bg-amber-600 text-white'
                  : 'bg-sunken text-ink-faint cursor-not-allowed'
              }`}
            >
              <Package className="w-4 h-4" />
              <span>창고 주의 재고 등록 & 보고</span>
            </button>
          </div>

          {/* 현재 등록된 미해결 주의 재고 목록 */}
          <div className="bg-surface border border-line rounded-3xl p-4 space-y-2.5">
            <h4 className="text-xs font-extrabold text-ink-soft">현재 창고 주의 재고 ({activeAlerts.length}건)</h4>
            {activeAlerts.length === 0 ? (
              <p className="text-xs text-ink-faint text-center py-4">등록된 주의 재고가 없습니다.</p>
            ) : (
              activeAlerts.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-2xl bg-canvas border border-line/80 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0 space-y-1">
                    <span
                      className={`inline-block text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${TAG_META[item.tag].badgeClass}`}
                    >
                      {TAG_META[item.tag].label}
                    </span>
                    <p className="text-sm font-bold text-ink break-keep">{item.productName}</p>
                    {item.memo && <p className="text-xs text-ink-soft">{item.memo}</p>}
                    <p className="text-[10px] text-ink-faint">
                      {item.workerName} · {formatDaysAgo(item.createdAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateStoreOps({
                        ...storeOps,
                        warehouseAlerts: storeOps.warehouseAlerts.map((a) =>
                          a.id === item.id ? { ...a, resolvedAt: new Date().toISOString() } : a
                        ),
                        updatedAt: Date.now(),
                      });
                      onToast('✅ 주의 재고 해결 처리됨', item.productName);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-bold shrink-0 flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    해결
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
