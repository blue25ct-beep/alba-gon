import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { DecodeHintType, BarcodeFormat } from '@zxing/library';
import { CameraOff, Keyboard, Search, ChevronRight } from 'lucide-react';
import { soundManager } from '../services/sound';
import { storageService } from '../services/storage';
import { Product } from '../types';
import { cleanWorkerProductName } from '../utils/productNameFormat';
import { ProductThumbnail } from './ProductThumbnail';

interface BarcodeScannerProps {
  onDetected: (barcode: string) => void;
  onQuickZeroSave?: (product: Product) => void;
  categoryMode?: 'YOUNME' | 'CHILLED' | 'SPCHAIN';
  isPaused: boolean;
}

export const BarcodeScanner: React.FC<BarcodeScannerProps> = ({
  onDetected,
  onQuickZeroSave,
  categoryMode,
  isPaused,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
  const [manualBarcode, setManualBarcode] = useState('');
  const [matchedProducts, setMatchedProducts] = useState<Product[]>([]);
  const codeReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const lastScanTimestampRef = useRef<number>(0);

  const isSearching = isInputFocused || manualBarcode.trim().length > 0 || matchedProducts.length > 0;
  const isActuallyPaused = isPaused || isSearching;

  useEffect(() => {
    if (isActuallyPaused) {
      if (controlsRef.current) {
        controlsRef.current.stop();
        controlsRef.current = null;
      }
      setIsScanning(false);
      return;
    }

    let active = true;
    const hints = new Map();
    hints.set(DecodeHintType.TRY_HARDER, true);
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.CODE_128,
      BarcodeFormat.QR_CODE,
      BarcodeFormat.DATA_MATRIX
    ]);
    const codeReader = new BrowserMultiFormatReader(hints);
    codeReaderRef.current = codeReader;

    const startCamera = async () => {
      try {
        setCameraError(null);
        setIsScanning(true);

        // iOS(아이폰 16 등) 및 모바일 환경 최적화 후면 카메라 제약 조건
        const isIOS = typeof navigator !== 'undefined' && (
          /iPad|iPhone|iPod/.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
        );

        let constraints: MediaStreamConstraints = {
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280, max: 1920 },
            height: { ideal: 720, max: 1080 }
          }
        };

        if (!isIOS) {
          try {
            const devices = await BrowserMultiFormatReader.listVideoInputDevices();
            const backDevice = devices.find(d =>
              d.label.toLowerCase().includes('back') ||
              d.label.toLowerCase().includes('후면') ||
              d.label.toLowerCase().includes('rear')
            );
            if (backDevice && backDevice.deviceId) {
              constraints = {
                video: {
                  deviceId: { exact: backDevice.deviceId },
                  width: { ideal: 1280, max: 1920 },
                  height: { ideal: 720, max: 1080 }
                }
              };
            }
          } catch (e) {}
        }

        if (videoRef.current && active) {
          const controls = await codeReader.decodeFromConstraints(
            constraints,
            videoRef.current,
            (result) => {
              if (result && active) {
                const now = Date.now();
                // 1.5초 쿨다운: 연타 스캔 및 주변 바코드 오인식 방지
                if (now - lastScanTimestampRef.current < 1500) return;
                lastScanTimestampRef.current = now;

                soundManager.playScanSuccess();
                onDetected(result.getText().trim());
              }
            }
          );
          controlsRef.current = controls;
        }
      } catch (err: unknown) {
        if (active) {
          setCameraError(
            err instanceof Error ? err.message : '카메라 권한을 허용해주세요.'
          );
        }
      }
    };

    startCamera();

    return () => {
      active = false;
      setIsScanning(false);
      if (controlsRef.current) {
        controlsRef.current.stop();
        controlsRef.current = null;
      }
      if (videoRef.current && videoRef.current.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach((track) => track.stop());
        videoRef.current.srcObject = null;
      }
    };
  }, [isActuallyPaused, onDetected]);

  // 바코드 뒷자리 또는 다중 키워드 상품명으로 실시간 검색
  useEffect(() => {
    const trimmed = manualBarcode.trim();
    setMatchedProducts(
      trimmed.length >= 2
        ? storageService.searchProductsByPattern(trimmed, 15, { categoryMode })
        : []
    );
  }, [manualBarcode, categoryMode]);

  const handleSelectProduct = (p: Product) => {
    soundManager.playScanSuccess();
    onDetected(p.barcode);
    setManualBarcode('');
    setMatchedProducts([]);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = manualBarcode.trim();
    if (!query) return;

    if (matchedProducts.length === 1) {
      handleSelectProduct(matchedProducts[0]);
      return;
    }

    soundManager.playScanSuccess();
    onDetected(query);
    setManualBarcode('');
    setMatchedProducts([]);
  };

  // 검색어와 일치하는 자리를 굵게
  const renderHighlightedBarcode = (barcode: string, query: string) => {
    const q = query.trim();
    const idx = q ? barcode.lastIndexOf(q) : -1;
    if (idx === -1) return <span className="tabular text-ink-faint">{barcode}</span>;

    return (
      <span className="tabular text-ink-faint">
        {barcode.substring(0, idx)}
        <span className="font-semibold text-ink">
          {barcode.substring(idx, idx + q.length)}
        </span>
        {barcode.substring(idx + q.length)}
      </span>
    );
  };

  return (
    <div className="space-y-3">
      {/* 뷰파인더 */}
      <div className="relative aspect-4/3 bg-sunken rounded-2xl overflow-hidden">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover transition-opacity ${
            isActuallyPaused ? 'opacity-30' : 'opacity-100'
          }`}
        />

        {!isActuallyPaused && isScanning && !cameraError && (
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            <div className="w-3/5 h-1/3 rounded-xl ring-2 ring-white/70 shadow-[0_0_0_100vmax_rgba(46,42,37,0.28)]" />
          </div>
        )}

        {/* 직접 입력/검색 시 오버레이 안내 */}
        {isSearching && !cameraError && (
          <div className="absolute inset-0 bg-ink/40 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 p-6 text-center text-white pointer-events-none select-none">
            <Keyboard className="w-8 h-8 opacity-90 text-sage-300" />
            <p className="text-sm font-bold">상품 입력/검색 중</p>
            <p className="text-xs opacity-80">주변 바코드 오인식을 막기 위해 카메라가 멈췄습니다</p>
          </div>
        )}

        {cameraError && (
          <div className="absolute inset-0 bg-sunken flex flex-col items-center justify-center gap-2 p-6 text-center">
            <CameraOff className="w-7 h-7 text-ink-faint" />
            <p className="text-sm text-ink-soft">카메라를 열 수 없습니다</p>
            <p className="text-[13px] text-ink-faint leading-relaxed break-keep">
              아래에 바코드 뒷자리나 상품명을 입력해 주세요
            </p>
          </div>
        )}
      </div>

      {/* 직접 입력 */}
      <div className="relative">
        <form onSubmit={handleManualSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Keyboard className="w-4 h-4 text-ink-faint absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={manualBarcode}
              onChange={(e) => setManualBarcode(e.target.value)}
              onFocus={() => setIsInputFocused(true)}
              onBlur={() => setTimeout(() => setIsInputFocused(false), 250)}
              placeholder="바코드 뒷자리 또는 상품명"
              aria-label="바코드 또는 상품명 입력"
              className="w-full h-12 pl-10 pr-4 rounded-full bg-surface border border-line text-[15px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-sage-300 transition-colors"
            />
          </div>
          <button
            type="submit"
            className="h-12 px-5 rounded-full bg-sunken hover:bg-line text-sm font-medium text-ink-soft shrink-0 transition-colors"
          >
            입력
          </button>
        </form>

        {/* 일치하는 상품 */}
        {manualBarcode.trim().length >= 2 && (
          <div className="absolute left-0 right-0 bottom-full mb-2 bg-surface border border-line rounded-2xl shadow-lg overflow-hidden z-40 animate-settle">
            {matchedProducts.length > 0 ? (
              <ul className="max-h-80 overflow-y-auto divide-y divide-line">
                {matchedProducts.map((p) => {
                  const cleanName = cleanWorkerProductName(p.name);
                  return (
                    <li key={p.barcode} className="flex items-center gap-2 pr-2.5 hover:bg-sunken transition-colors">
                      <button
                        type="button"
                        onClick={() => handleSelectProduct(p)}
                        className="flex-1 min-w-0 px-3 py-2.5 text-left flex items-center gap-2.5"
                      >
                        <ProductThumbnail
                          barcode={p.barcode}
                          name={cleanName}
                          vendor={p.vendor}
                          category={p.category}
                          sizeClass="w-11 h-11"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[14px] font-medium text-ink leading-snug break-keep">
                            {cleanName}
                          </span>
                          <span className="block mt-0.5 text-[12px]">
                            {renderHighlightedBarcode(p.barcode, manualBarcode)}
                            <span className="text-ink-faint"> · 목표 {p.targetStock}개</span>
                          </span>
                        </span>
                      </button>
                      {onQuickZeroSave ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            soundManager.playScanSuccess();
                            onQuickZeroSave(p);
                            setManualBarcode('');
                            setMatchedProducts([]);
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold shrink-0 transition-colors"
                        >
                          🔴 0개
                        </button>
                      ) : (
                        <ChevronRight className="w-4 h-4 text-ink-faint shrink-0" />
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="px-4 py-5 text-center">
                <Search className="w-5 h-5 text-ink-faint mx-auto mb-2" />
                <p className="text-sm text-ink">등록되지 않은 바코드입니다</p>
                <p className="mt-1 text-[13px] text-ink-faint leading-relaxed break-keep">
                  입력을 누르면 사진 촬영으로 넘어갑니다
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
