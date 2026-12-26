import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Package,
  AlertTriangle,
  Check,
  Send,
  ScanLine,
  RotateCcw,
  MapPin,
  Smartphone,
  CheckCircle2,
  X,
  Image as ImageIcon,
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

function drawSourceToPair(
  source: CanvasImageSource,
  srcW: number,
  srcH: number
): { thumb: string; hiRes: string } {
  const hiMax = 1280;
  let hw = srcW;
  let hh = srcH;
  if (hw >= hh && hw > hiMax) {
    hh = Math.round((hh * hiMax) / hw);
    hw = hiMax;
  } else if (hh > hiMax) {
    hw = Math.round((hw * hiMax) / hh);
    hh = hiMax;
  }

  const hiCanvas = document.createElement('canvas');
  hiCanvas.width = Math.max(1, hw);
  hiCanvas.height = Math.max(1, hh);
  const hiCtx = hiCanvas.getContext('2d');
  if (!hiCtx) throw new Error('Canvas context error');
  hiCtx.drawImage(source, 0, 0, hiCanvas.width, hiCanvas.height);
  const hiRes = hiCanvas.toDataURL('image/jpeg', 0.78);

  const thumbMax = 420;
  let tw = hiCanvas.width;
  let th = hiCanvas.height;
  if (tw >= th && tw > thumbMax) {
    th = Math.round((th * thumbMax) / tw);
    tw = thumbMax;
  } else if (th > thumbMax) {
    tw = Math.round((tw * thumbMax) / th);
    th = thumbMax;
  }

  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, tw);
  thumbCanvas.height = Math.max(1, th);
  const thumbCtx = thumbCanvas.getContext('2d');
  if (!thumbCtx) {
    hiCanvas.width = 0;
    hiCanvas.height = 0;
    throw new Error('Thumb canvas context error');
  }
  thumbCtx.drawImage(hiCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
  const thumb = thumbCanvas.toDataURL('image/jpeg', 0.48);

  // 모바일 GPU/RAM 즉시 해제
  hiCanvas.width = 0;
  hiCanvas.height = 0;
  thumbCanvas.width = 0;
  thumbCanvas.height = 0;

  return { thumb, hiRes };
}

async function compressFileToPair(file: File): Promise<{ thumb: string; hiRes: string }> {
  // createImageBitmap 지원 브라우저에서는 디코딩 단계부터 저메모리 처리
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file);
      return drawSourceToPair(bitmap, bitmap.width, bitmap.height);
    } finally {
      if (bitmap) bitmap.close();
    }
  }

  // Fallback: FileReader(base64 2중 복사) 대신 ObjectURL로 단일 디코딩 후 즉시 해제
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = objectUrl;
    });
    return drawSourceToPair(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function maskWorkerName(name?: string): string {
  const s = (name || '').trim();
  if (s.length <= 1) return s;
  if (s.length === 2) return `${s[0]}*`;
  return `${s[0]}${'*'.repeat(s.length - 2)}${s[s.length - 1]}`;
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

// 7컷 각 스텝별 SVG 평면도 서는 위치(dot) 및 카메라 방향 화살표 좌표
const STEP_MAP_GUIDE: Record<
  WarehouseZoneId,
  { standX: number; standY: number; aimX: number; aimY: number; targetRect: string }
> = {
  SHOT_1_LONG_LEFT: { standX: 125, standY: 255, aimX: 125, aimY: 78, targetRect: 'LONG_LEFT' },
  SHOT_2_LONG_RIGHT: { standX: 112, standY: 112, aimX: 252, aimY: 74, targetRect: 'LONG_RIGHT' },
  SHOT_3_INNER_TOP: { standX: 170, standY: 82, aimX: 258, aimY: 126, targetRect: 'INNER_WALL' },
  SHOT_4_INNER_BOTTOM: { standX: 170, standY: 82, aimX: 258, aimY: 126, targetRect: 'INNER_WALL' },
  SHOT_5_DEAD_END: { standX: 250, standY: 100, aimX: 336, aimY: 100, targetRect: 'DEAD_END' },
  SHOT_6_ENTRANCE_TOP: { standX: 262, standY: 102, aimX: 78, aimY: 185, targetRect: 'ENTRANCE_LEFT' },
  SHOT_7_ENTRANCE_BOTTOM: { standX: 262, standY: 102, aimX: 78, aimY: 185, targetRect: 'ENTRANCE_LEFT' },
};

const WarehouseGuidedMinimap: React.FC<{
  activeZoneId: WarehouseZoneId;
  capturedMap: Partial<Record<WarehouseZoneId, { thumb: string; hiRes: string }>>;
}> = ({ activeZoneId, capturedMap }) => {
  const guide = STEP_MAP_GUIDE[activeZoneId];

  const isDoneLongLeft = Boolean(capturedMap.SHOT_1_LONG_LEFT);
  const isDoneLongRight = Boolean(capturedMap.SHOT_2_LONG_RIGHT);
  const isDoneInner = Boolean(capturedMap.SHOT_3_INNER_TOP && capturedMap.SHOT_4_INNER_BOTTOM);
  const isDoneDeadEnd = Boolean(capturedMap.SHOT_5_DEAD_END);
  const isDoneEntrance = Boolean(capturedMap.SHOT_6_ENTRANCE_TOP && capturedMap.SHOT_7_ENTRANCE_BOTTOM);

  const getFill = (key: string, done: boolean) => {
    if (guide.targetRect === key) return '#059669';
    if (done) return '#bbf7d0';
    return '#e2e8f0';
  };
  const getTextFill = (key: string, done: boolean) => {
    if (guide.targetRect === key) return '#ffffff';
    if (done) return '#065f46';
    return '#475569';
  };

  return (
    <div className="bg-canvas border border-line rounded-2xl p-2.5">
      <div className="flex items-center justify-between text-[10px] font-bold text-ink-faint px-1 mb-1.5">
        <span>🗺️ ㄱ자 창고 촬영 위치 안내</span>
        <span className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" /> 서는 곳
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-sm bg-emerald-600 inline-block" /> 찍을 선반
          </span>
        </span>
      </div>

      <svg viewBox="0 0 380 295" className="w-full h-auto bg-white rounded-xl border border-line/70">
        <defs>
          <marker
            id="wh-arrow"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 0 1 L 8 5 L 0 9 z" fill="#e11d48" />
          </marker>
        </defs>

        {/* ㄱ자 창고 통로 외곽 */}
        <path
          d="M 28 24 L 352 24 L 352 154 L 184 154 L 184 276 L 28 276 Z"
          fill="#f8fafc"
          stroke="#cbd5e1"
          strokeWidth="2"
        />

        {/* 출입구 */}
        <rect x="64" y="264" width="84" height="20" rx="5" fill="#0f172a" />
        <text x="106" y="278" textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="800">
          🚪 출입구
        </text>

        {/* 긴 벽 · 왼쪽 (1) */}
        <rect
          x="74"
          y="30"
          width="102"
          height="36"
          rx="6"
          fill={getFill('LONG_LEFT', isDoneLongLeft)}
          stroke={guide.targetRect === 'LONG_LEFT' ? '#047857' : '#94a3b8'}
          strokeWidth="1.5"
        />
        <text x="125" y="46" textAnchor="middle" fill={getTextFill('LONG_LEFT', isDoneLongLeft)} fontSize="9.5" fontWeight="800">
          긴 벽 · 왼쪽
        </text>
        <text x="125" y="58" textAnchor="middle" fill={getTextFill('LONG_LEFT', isDoneLongLeft)} fontSize="8" fontWeight="700">
          {isDoneLongLeft ? '✓ 완료' : '① 세로'}
        </text>

        {/* 긴 벽 · 오른쪽 (2) */}
        <rect
          x="182"
          y="30"
          width="126"
          height="36"
          rx="6"
          fill={getFill('LONG_RIGHT', isDoneLongRight)}
          stroke={guide.targetRect === 'LONG_RIGHT' ? '#047857' : '#94a3b8'}
          strokeWidth="1.5"
        />
        <text x="245" y="46" textAnchor="middle" fill={getTextFill('LONG_RIGHT', isDoneLongRight)} fontSize="9.5" fontWeight="800">
          긴 벽 · 오른쪽
        </text>
        <text x="245" y="58" textAnchor="middle" fill={getTextFill('LONG_RIGHT', isDoneLongRight)} fontSize="8" fontWeight="700">
          {isDoneLongRight ? '✓ 완료' : '② 세로'}
        </text>

        {/* 막다른 끝 벽 (5) */}
        <rect
          x="314"
          y="30"
          width="32"
          height="118"
          rx="6"
          fill={getFill('DEAD_END', isDoneDeadEnd)}
          stroke={guide.targetRect === 'DEAD_END' ? '#047857' : '#94a3b8'}
          strokeWidth="1.5"
        />
        <text x="330" y="84" textAnchor="middle" fill={getTextFill('DEAD_END', isDoneDeadEnd)} fontSize="8.5" fontWeight="800">
          끝 벽
        </text>
        <text x="330" y="98" textAnchor="middle" fill={getTextFill('DEAD_END', isDoneDeadEnd)} fontSize="7.5" fontWeight="700">
          {isDoneDeadEnd ? '✓' : '⑤세로'}
        </text>

        {/* 안쪽 벽 상/하 (3, 4) */}
        <rect
          x="194"
          y="118"
          width="114"
          height="30"
          rx="6"
          fill={getFill('INNER_WALL', isDoneInner)}
          stroke={guide.targetRect === 'INNER_WALL' ? '#047857' : '#94a3b8'}
          strokeWidth="1.5"
        />
        <text x="251" y="131" textAnchor="middle" fill={getTextFill('INNER_WALL', isDoneInner)} fontSize="9" fontWeight="800">
          안쪽 벽 (상/하)
        </text>
        <text x="251" y="142" textAnchor="middle" fill={getTextFill('INNER_WALL', isDoneInner)} fontSize="7.5" fontWeight="700">
          {isDoneInner ? '✓ 완료' : '③상 · ④하 가로'}
        </text>

        {/* 출입구 왼쪽 선반 상/하 (6, 7) */}
        <rect
          x="34"
          y="108"
          width="38"
          height="148"
          rx="6"
          fill={getFill('ENTRANCE_LEFT', isDoneEntrance)}
          stroke={guide.targetRect === 'ENTRANCE_LEFT' ? '#047857' : '#94a3b8'}
          strokeWidth="1.5"
        />
        <text x="53" y="170" textAnchor="middle" fill={getTextFill('ENTRANCE_LEFT', isDoneEntrance)} fontSize="8.5" fontWeight="800">
          출입구
        </text>
        <text x="53" y="182" textAnchor="middle" fill={getTextFill('ENTRANCE_LEFT', isDoneEntrance)} fontSize="8.5" fontWeight="800">
          왼쪽
        </text>
        <text x="53" y="196" textAnchor="middle" fill={getTextFill('ENTRANCE_LEFT', isDoneEntrance)} fontSize="7.5" fontWeight="700">
          {isDoneEntrance ? '✓' : '⑥⑦가로'}
        </text>

        {/* 촬영 방향 화살표 & 서는 위치 */}
        <line
          x1={guide.standX}
          y1={guide.standY}
          x2={guide.aimX}
          y2={guide.aimY}
          stroke="#e11d48"
          strokeWidth="2.5"
          strokeDasharray="4,3"
          markerEnd="url(#wh-arrow)"
        />
        <circle cx={guide.standX} cy={guide.standY} r="7" fill="#e11d48" stroke="#ffffff" strokeWidth="2" />
      </svg>
    </div>
  );
};

export const WarehouseMonitorPanel: React.FC<WarehouseMonitorPanelProps> = ({
  workerName,
  products,
  storeOps,
  onUpdateStoreOps,
  onSendDiscord,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<'PHOTOS' | 'ALERTS'>('PHOTOS');
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [capturedMap, setCapturedMap] = useState<
    Partial<Record<WarehouseZoneId, { thumb: string; hiRes: string }>>
  >({});
  const [tourNote, setTourNote] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 인앱 라이브 카메라 상태 (안드로이드 기본 카메라 앱 전환 시 메모리 부족으로 브라우저 강제 종료 방지)
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [lightChecked, setLightChecked] = useState(false);
  const [showLightPrompt, setShowLightPrompt] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const handleRequestOpenCamera = () => {
    if (!lightChecked) {
      setShowLightPrompt(true);
      return;
    }
    setCameraOpen(true);
  };

  // 주의 재고 등록 상태
  const [showScanner, setShowScanner] = useState(false);
  const [alertBarcode, setAlertBarcode] = useState('');
  const [alertProductName, setAlertProductName] = useState('');
  const [alertTag, setAlertTag] = useState<WarehouseAlertTag>('NOT_DISPLAYED');
  const [alertMemo, setAlertMemo] = useState('');

  const activeZone = WAREHOUSE_ZONES[activeIndex] || WAREHOUSE_ZONES[0];
  const currentCaptured = capturedMap[activeZone.id];
  const capturedCount = WAREHOUSE_ZONES.filter((z) => Boolean(capturedMap[z.id])).length;
  const allCaptured = capturedCount === WAREHOUSE_ZONES.length;

  const activeAlerts = useMemo(
    () => storeOps.warehouseAlerts.filter((a) => !a.resolvedAt),
    [storeOps.warehouseAlerts]
  );

  const stopCameraStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  };

  useEffect(() => {
    if (!cameraOpen) {
      stopCameraStream();
      return;
    }

    let cancelled = false;
    setCameraError(null);
    setCameraReady(false);

    const openLiveCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('이 브라우저에서는 인앱 카메라를 지원하지 않습니다. 아래 [앨범에서 선택]을 이용해 주세요.');
        return;
      }
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 960 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment' },
            audio: false,
          });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraReady(true);
        }
      } catch (err) {
        console.error('Warehouse live camera error:', err);
        if (!cancelled) {
          setCameraError('카메라 권한을 허용해 주시거나, 아래 [앨범에서 선택] 버튼을 이용해 주세요.');
        }
      }
    };

    openLiveCamera();
    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [cameraOpen]);

  const applyCapturedShot = (pair: { thumb: string; hiRes: string }, fromLiveCamera: boolean) => {
    const nextMap = {
      ...capturedMap,
      [activeZone.id]: pair,
    };
    setCapturedMap(nextMap);
    soundManager.playScanSuccess();

    const nextMissingIdx = WAREHOUSE_ZONES.findIndex(
      (z, idx) => idx > activeIndex && !nextMap[z.id]
    );
    const wrapMissingIdx =
      nextMissingIdx >= 0
        ? nextMissingIdx
        : WAREHOUSE_ZONES.findIndex((z) => !nextMap[z.id]);

    if (wrapMissingIdx >= 0) {
      const nextZone = WAREHOUSE_ZONES[wrapMissingIdx];
      setActiveIndex(wrapMissingIdx);
      onToast(
        `✅ ${activeZone.stepNumber}/7 완료!`,
        `다음: ${nextZone.stepNumber}번 ${nextZone.title} (${nextZone.orientation === 'PORTRAIT' ? '세로' : '가로'})`
      );
    } else {
      if (fromLiveCamera) {
        setCameraOpen(false);
      }
      onToast('🎉 7/7 촬영 완료!', '아래 [한 번에 전송] 버튼을 눌러주세요.');
    }
  };

  const handleLiveShutter = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    try {
      setShutterFlash(true);
      setTimeout(() => setShutterFlash(false), 160);
      const pair = drawSourceToPair(video, video.videoWidth, video.videoHeight);
      applyCapturedShot(pair, true);
    } catch (err) {
      console.error('Live shutter error:', err);
      onToast('촬영 오류', '다시 한 번 눌러주세요.');
    }
  };

  const handlePhotoCaptured = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const pair = await compressFileToPair(file);
      applyCapturedShot(pair, false);
    } catch (err) {
      console.error('Image compress error:', err);
      onToast('사진 처리 오류', '다시 선택해 주세요.');
    } finally {
      e.target.value = '';
    }
  };

  const handleUploadAllShots = async () => {
    if (capturedCount === 0 || isUploading) return;
    setIsUploading(true);
    try {
      const nowIso = new Date().toISOString();
      const nextSnapshots = { ...storeOps.warehouseSnapshots };
      const orderedHiRes: string[] = [];
      const capturedLabels: string[] = [];

      WAREHOUSE_ZONES.forEach((z) => {
        const shot = capturedMap[z.id];
        if (!shot) return;
        nextSnapshots[z.id] = {
          zoneId: z.id,
          photos: [shot.thumb],
          workerName: workerName || '근무자',
          updatedAt: nowIso,
          note: tourNote.trim() || undefined,
        };
        orderedHiRes.push(shot.hiRes);
        capturedLabels.push(`${z.stepNumber}. ${z.title}`);
      });

      const nextState: StoreOpsState = {
        ...storeOps,
        warehouseSnapshots: nextSnapshots,
        updatedAt: Date.now(),
      };
      onUpdateStoreOps(nextState);
      cloudSyncService.broadcastStoreOpsPhotos(nextSnapshots);

      const msg = [
        `📦 **[창고 전체 촬영 보고 · ${capturedCount}/${WAREHOUSE_ZONES.length}컷]** — ${formatKstDateTime()}`,
        `• **근무자**: ${workerName}`,
        `• **촬영 순서**: ${capturedLabels.join(' → ')}`,
        tourNote.trim() ? `• **메모**: ${tourNote.trim()}` : '',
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
        await sendDiscordWithImages(webhookUrl, msg, orderedHiRes, 'warehouse_tour');
      } else {
        onSendDiscord(msg);
      }

      soundManager.playSaveSuccess();
      setCapturedMap({});
      setTourNote('');
      setActiveIndex(0);
      setLightChecked(false);
      onToast(
        `📸 창고 사진 ${capturedCount}장 전송 완료!`,
        '🌙 카운터 우측 창고 불 끄기도 잊지 마세요!'
      );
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
      {/* 상단 2탭 전환: 7컷 순차 촬영 vs 주의 재고 등록 */}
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
          <span>창고 7컷 촬영 ({capturedCount}/7)</span>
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
          {/* 촬영 전 창고 불 켜기 필수 안내 배너 */}
          <div
            className={`rounded-3xl border-2 p-4 space-y-2.5 shadow-sm transition-colors ${
              lightChecked
                ? 'bg-emerald-50/70 border-emerald-300'
                : 'bg-amber-50 border-amber-300'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <span className="text-lg leading-none mt-0.5">{lightChecked ? '✅' : '💡'}</span>
              <div className="min-w-0">
                <p
                  className={`text-xs font-extrabold ${
                    lightChecked ? 'text-emerald-900' : 'text-amber-950'
                  }`}
                >
                  {lightChecked
                    ? '창고 불 켜기 확인 완료! 선명하게 촬영해 주세요'
                    : '촬영 전, 창고 불을 먼저 켜주세요!'}
                </p>
                <p
                  className={`text-xs mt-0.5 leading-snug break-keep ${
                    lightChecked ? 'text-emerald-800/90' : 'text-amber-900/90'
                  }`}
                >
                  <strong>카운터 우측 벽면 스위치</strong>로 창고 불을 켜고 찍어야 상품 라벨이 잘 보입니다.
                </p>
              </div>
            </div>
            <label className="flex items-center gap-2.5 bg-white/90 border border-amber-200/80 rounded-2xl px-3.5 py-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={lightChecked}
                onChange={(e) => setLightChecked(e.target.checked)}
                className="w-4 h-4 accent-emerald-600 rounded shrink-0"
              />
              <span className="text-xs font-extrabold text-ink">
                창고 불을 켰습니다 (카운터 우측 스위치)
              </span>
            </label>
          </div>

          {/* 1~7단계 진행 인디케이터 */}
          <div className="bg-surface border border-line rounded-3xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-ink">
                순서대로 7장만 찍으면 끝!
              </span>
              <span className="text-xs font-extrabold text-emerald-700 tabular">
                {capturedCount} / 7 완료
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {WAREHOUSE_ZONES.map((z, idx) => {
                const done = Boolean(capturedMap[z.id]);
                const isCur = idx === activeIndex;
                return (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={`h-9 rounded-xl text-xs font-extrabold flex items-center justify-center transition-all border ${
                      isCur
                        ? 'bg-emerald-600 text-white border-emerald-700 scale-105 shadow-xs'
                        : done
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                        : 'bg-canvas text-ink-faint border-line'
                    }`}
                    title={z.title}
                  >
                    {done && !isCur ? <Check className="w-4 h-4" /> : z.stepNumber}
                  </button>
                );
              })}
            </div>

            {/* 실시간 ㄱ자 평면도 가이드 */}
            <WarehouseGuidedMinimap activeZoneId={activeZone.id} capturedMap={capturedMap} />
          </div>

          {/* 현재 찍을 컷 상세 가이드 & 원터치 촬영 카드 */}
          <div className="bg-surface border border-line rounded-3xl p-5 shadow-sm space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-ink text-white tabular">
                    {activeZone.stepNumber} / 7컷
                  </span>
                  <span
                    className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 ${
                      activeZone.orientation === 'PORTRAIT'
                        ? 'bg-indigo-100 text-indigo-800'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    {activeZone.orientation === 'PORTRAIT' ? '↕️ 세로로 찍기' : '↔️ 가로로 찍기'}
                  </span>
                </div>
                <h3 className="text-base font-extrabold text-ink pt-0.5">{activeZone.title}</h3>
              </div>
            </div>

            <div className="bg-canvas border border-line/80 rounded-2xl p-3.5 space-y-1.5 text-xs">
              <p className="font-extrabold text-ink flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-rose-500 shrink-0" />
                <span>서는 위치: {activeZone.standPosition}</span>
              </p>
              <p className="text-ink-soft leading-relaxed pl-5 break-keep">
                {activeZone.description}
              </p>
            </div>

            {/* 갤러리/앨범 선택 전용 (capture 속성 제거로 안드로이드 기본 카메라 전환 시 메모리 튕김 원천 차단) */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoCaptured}
              className="hidden"
            />

            {currentCaptured ? (
              <div className="space-y-2.5">
                <div className="relative rounded-2xl overflow-hidden border-2 border-emerald-400 bg-black/5 aspect-[4/3]">
                  <img
                    src={currentCaptured.thumb}
                    alt={activeZone.title}
                    className="w-full h-full object-contain bg-ink/5"
                  />
                  <span className="absolute top-2 left-2 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {activeZone.stepNumber}번 컷 촬영됨
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleRequestOpenCamera}
                    className="h-11 rounded-2xl bg-sunken hover:bg-line/70 text-ink font-extrabold text-xs flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>다시 찍기</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-11 rounded-2xl bg-canvas hover:bg-sunken border border-line text-ink-soft font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    <ImageIcon className="w-4 h-4" />
                    <span>앨범에서 선택</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleRequestOpenCamera}
                  className="w-full h-14 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-extrabold text-base shadow-sm flex items-center justify-center gap-2 transition-all"
                >
                  <Camera className="w-5 h-5" />
                  <span>
                    {activeZone.stepNumber}번 컷 촬영하기 (
                    {activeZone.orientation === 'PORTRAIT' ? '세로' : '가로'})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full h-10 rounded-xl bg-canvas hover:bg-sunken border border-line text-ink-soft font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>미리 찍어둔 앨범 사진에서 선택</span>
                </button>
              </div>
            )}

            {/* 직전 저장된 이 구역 참고 사진 (있을 때만 작게) */}
            {storeOps.warehouseSnapshots[activeZone.id]?.photos?.[0] && !currentCaptured && (
              <div className="pt-2 border-t border-line/70 flex items-center gap-3">
                <img
                  src={storeOps.warehouseSnapshots[activeZone.id]!.photos[0]}
                  alt="직전 사진"
                  className="w-14 h-14 rounded-xl object-cover border border-line shrink-0"
                />
                <div className="text-[11px] text-ink-faint">
                  <p className="font-bold text-ink-soft">직전 촬영 참고</p>
                  <p>
                    {maskWorkerName(storeOps.warehouseSnapshots[activeZone.id]!.workerName)} ·{' '}
                    {formatDaysAgo(storeOps.warehouseSnapshots[activeZone.id]!.updatedAt)}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* 촬영본 7컷 요약 & 한 번에 전송 카드 */}
          <div className="bg-surface border border-line rounded-3xl p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between text-xs font-extrabold">
              <span className="text-ink">촬영한 사진 ({capturedCount}/7)</span>
              {allCaptured && (
                <span className="text-emerald-700">🎉 모두 촬영 완료!</span>
              )}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {WAREHOUSE_ZONES.map((z, idx) => {
                const shot = capturedMap[z.id];
                return (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={`aspect-square rounded-xl overflow-hidden border flex items-center justify-center text-[10px] font-extrabold ${
                      shot
                        ? 'border-emerald-400 bg-black/5'
                        : idx === activeIndex
                        ? 'border-emerald-600 border-dashed bg-emerald-50/60 text-emerald-700'
                        : 'border-line bg-canvas text-ink-faint'
                    }`}
                  >
                    {shot ? (
                      <img src={shot.thumb} alt={z.title} className="w-full h-full object-cover" />
                    ) : (
                      <span>{z.stepNumber}</span>
                    )}
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              placeholder="창고 전체 메모 (선택 · 예: 컵라면 박스 여유 많음)"
              value={tourNote}
              onChange={(e) => setTourNote(e.target.value)}
              className="w-full h-10 px-3.5 rounded-xl bg-sunken text-xs text-ink focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white"
            />

            <button
              type="button"
              disabled={capturedCount === 0 || isUploading}
              onClick={handleUploadAllShots}
              className={`w-full h-13 py-3 rounded-2xl font-extrabold text-sm shadow-sm flex items-center justify-center gap-2 transition-all ${
                capturedCount === 0 || isUploading
                  ? 'bg-sunken text-ink-faint cursor-not-allowed'
                  : allCaptured
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  : 'bg-sage hover:bg-sage-deep text-white'
              }`}
            >
              <Send className="w-4 h-4" />
              <span>
                {isUploading
                  ? '고화질 사진 전송 중...'
                  : allCaptured
                  ? '📤 창고 사진 7장 한 번에 전송하기'
                  : `📤 촬영한 사진 ${capturedCount}/7장 전송하기`}
              </span>
            </button>

            <p className="text-center text-[11px] font-bold text-ink-faint pt-0.5">
              🌙 촬영을 마치신 후에는 카운터 우측 창고 불을 꼭 꺼주세요
            </p>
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

      {/* 창고 불 켜기 1회 확인 팝업 (체크하지 않고 촬영 버튼 누른 경우) */}
      {showLightPrompt && (
        <div className="fixed inset-0 z-[95] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-5">
          <div className="w-full max-w-xs bg-surface rounded-3xl p-6 shadow-2xl border border-line space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-amber-100 text-2xl flex items-center justify-center mx-auto">
              💡
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-extrabold text-ink">창고 불을 켜셨나요?</h3>
              <p className="text-xs text-ink-soft leading-relaxed break-keep">
                <strong className="text-amber-800">카운터 우측 벽면 스위치</strong>로 창고 불을 먼저 켜고 촬영해 주세요.
                <br />
                (어두우면 상품 라벨이 흐리게 찍힙니다)
              </p>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setLightChecked(true);
                  setShowLightPrompt(false);
                  setCameraOpen(true);
                }}
                className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold shadow-sm"
              >
                💡 불 켰어요 · 카메라 열기
              </button>
              <button
                type="button"
                onClick={() => setShowLightPrompt(false)}
                className="w-full h-9 rounded-xl text-xs font-bold text-ink-faint hover:text-ink"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 인앱 라이브 카메라 모달 (브라우저 백그라운드 전환 없이 연속 7컷 촬영 가능 -> 안드로이드 메모리 튕김 완전 차단) */}
      {cameraOpen && (
        <div className="fixed inset-0 z-[100] bg-black flex flex-col">
          {/* 상단 가이드 헤더 */}
          <div className="px-4 pt-4 pb-3 bg-gradient-to-b from-black/90 to-black/40 text-white space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500 text-white text-xs font-extrabold tabular">
                  {activeZone.stepNumber} / 7컷
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                    activeZone.orientation === 'PORTRAIT'
                      ? 'bg-indigo-500 text-white'
                      : 'bg-amber-400 text-black'
                  }`}
                >
                  {activeZone.orientation === 'PORTRAIT' ? '↕️ 세로 촬영' : '↔️ 가로 촬영'}
                </span>
                <span className="text-xs font-bold text-white/80">
                  ({capturedCount}/7 완료)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCameraOpen(false)}
                aria-label="카메라 닫기"
                className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <p className="text-sm font-extrabold leading-tight">{activeZone.title}</p>
              <p className="text-[11px] text-white/75 mt-0.5 truncate">
                📍 {activeZone.standPosition}
              </p>
            </div>
          </div>

          {/* 중앙 라이브 뷰파인더 */}
          <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`w-full h-full object-cover ${cameraReady ? '' : 'opacity-0'}`}
            />
            {shutterFlash && (
              <div className="absolute inset-0 bg-white/80 pointer-events-none" />
            )}
            {!cameraReady && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-white/80 gap-2">
                <Camera className="w-8 h-8 animate-pulse" />
                <p className="text-sm font-bold">카메라를 켜는 중...</p>
              </div>
            )}
            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center text-white gap-3">
                <AlertTriangle className="w-9 h-9 text-amber-400" />
                <p className="text-sm font-bold leading-relaxed break-keep">{cameraError}</p>
                <button
                  type="button"
                  onClick={() => {
                    setCameraOpen(false);
                    setTimeout(() => fileInputRef.current?.click(), 50);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-white text-black text-xs font-extrabold flex items-center gap-1.5"
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>앨범에서 사진 선택</span>
                </button>
              </div>
            )}
          </div>

          {/* 하단 스텝 선택 + 대형 셔터 버튼 */}
          <div className="px-4 pt-3 pb-6 bg-black/90 space-y-3 shrink-0">
            <div className="grid grid-cols-7 gap-1.5">
              {WAREHOUSE_ZONES.map((z, idx) => {
                const done = Boolean(capturedMap[z.id]);
                const isCur = idx === activeIndex;
                return (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={`h-8 rounded-lg text-xs font-extrabold flex items-center justify-center border transition-all ${
                      isCur
                        ? 'bg-emerald-500 text-white border-emerald-300 scale-105'
                        : done
                        ? 'bg-emerald-950 text-emerald-300 border-emerald-700'
                        : 'bg-white/10 text-white/70 border-white/15'
                    }`}
                  >
                    {done && !isCur ? <Check className="w-3.5 h-3.5" /> : z.stepNumber}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => {
                  setCameraOpen(false);
                  setTimeout(() => fileInputRef.current?.click(), 50);
                }}
                className="px-3 py-2 rounded-xl bg-white/15 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <ImageIcon className="w-4 h-4" />
                <span>앨범</span>
              </button>

              <button
                type="button"
                disabled={!cameraReady}
                onClick={handleLiveShutter}
                aria-label="사진 촬영"
                className={`w-18 h-18 rounded-full border-4 border-white flex items-center justify-center transition-transform active:scale-90 ${
                  cameraReady ? 'bg-white/20' : 'opacity-40 cursor-not-allowed'
                }`}
                style={{ width: '72px', height: '72px' }}
              >
                <span className="w-14 h-14 rounded-full bg-white block" />
              </button>

              <button
                type="button"
                onClick={() => setCameraOpen(false)}
                className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold"
              >
                완료 ({capturedCount}/7)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
