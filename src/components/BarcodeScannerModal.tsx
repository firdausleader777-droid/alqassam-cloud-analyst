import React, { useEffect, useRef, useState, useCallback } from 'react';
import { BrowserMultiFormatReader } from '@zxing/library';
import { X, Camera, AlertCircle, Zap, ZapOff, CheckCircle2, CornerDownLeft } from 'lucide-react';
import { playBeep, playErrorBeep, formatRupiah } from '../utils/storage';
import { Product } from '../types';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
  title?: string;
  continuous?: boolean;
  products?: Product[];
}

export function BarcodeScannerModal({
  isOpen,
  onClose,
  onScan,
  title = 'Scan Barcode Produk',
  continuous = true,
  products = []
}: BarcodeScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const zxingReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const isDecodingActiveRef = useRef<boolean>(false);
  const lastScannedRef = useRef<{ code: string; time: number } | null>(null);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isTorchAvailable, setIsTorchAvailable] = useState<boolean>(false);
  const [isTorchOn, setIsTorchOn] = useState<boolean>(false);
  const [isSuccessFlash, setIsSuccessFlash] = useState<boolean>(false);
  const [scannedFeedback, setScannedFeedback] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);
  const [sessionCount, setSessionCount] = useState<number>(0);
  const [manualCode, setManualCode] = useState<string>('');
  const [isContinuous, setIsContinuous] = useState<boolean>(continuous);

  // Stop all camera tracks and decoding engines
  const stopCamera = useCallback(() => {
    isDecodingActiveRef.current = false;
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    if (zxingReaderRef.current) {
      try {
        zxingReaderRef.current.reset();
      } catch {
        // ignore cleanup error
      }
      zxingReaderRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    setIsTorchOn(false);
  }, []);

  // Handle a successfully identified barcode string
  const handleDetectedCode = useCallback(
    (code: string) => {
      const trimmed = code.trim();
      if (!trimmed) return;

      const now = Date.now();
      const last = lastScannedRef.current;
      // Debounce: prevent duplicate trigger within 1000ms for exact same barcode
      if (last && last.code === trimmed && now - last.time < 1000) {
        return;
      }
      lastScannedRef.current = { code: trimmed, time: now };

      // Look up product if products list provided
      const matched = products.find(
        (p) =>
          p.barcode?.toLowerCase() === trimmed.toLowerCase() ||
          p.sku.toLowerCase() === trimmed.toLowerCase() ||
          p.id.toLowerCase() === trimmed.toLowerCase()
      );

      if (matched && matched.stock <= 0) {
        playErrorBeep();
        setScannedFeedback({
          text: `⚠️ Stok "${matched.name}" habis (0 pcs)`,
          isError: true
        });
        setTimeout(() => setScannedFeedback(null), 3000);
        return;
      }

      // Success scan
      playBeep();
      setIsSuccessFlash(true);
      setTimeout(() => setIsSuccessFlash(false), 250);
      setSessionCount((prev) => prev + 1);

      if (matched) {
        setScannedFeedback({
          text: `✓ ${matched.name} (${formatRupiah(matched.retail)}) masuk keranjang`
        });
      } else {
        setScannedFeedback({
          text: `✓ Barcode terdeteksi: ${trimmed}`
        });
      }
      setTimeout(() => setScannedFeedback(null), 2500);

      onScan(trimmed);

      if (!isContinuous) {
        setTimeout(() => {
          onClose();
        }, 350);
      }
    },
    [products, onScan, isContinuous, onClose]
  );

  // Toggle Hardware Torch / Flashlight
  const handleToggleTorch = async () => {
    if (!streamRef.current) return;
    const track = streamRef.current.getVideoTracks()[0];
    if (!track) return;

    try {
      const nextTorch = !isTorchOn;
      // TypeScript type assertion for hardware torch capability
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (track as any).applyConstraints({
        advanced: [{ torch: nextTorch }]
      });
      setIsTorchOn(nextTorch);
    } catch (err) {
      console.warn('Torch toggle error:', err);
    }
  };

  // Submit manual input fallback
  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    handleDetectedCode(manualCode.trim());
    setManualCode('');
  };

  // Initialize and run scanner on mount / open
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }

    setErrorMessage(null);
    setScannedFeedback(null);
    setSessionCount(0);
    isDecodingActiveRef.current = true;

    // Check camera availability
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMessage('Browser ini tidak mendukung akses kamera perangkat.');
      return;
    }

    // Constraints preferring rear macro camera with 1080p resolution
    const constraints: MediaStreamConstraints = {
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920, min: 1280 },
        height: { ideal: 1080, min: 720 }
      }
    };

    let isMounted = true;

    navigator.mediaDevices
      .getUserMedia(constraints)
      .then(async (stream) => {
        if (!isMounted || !isDecodingActiveRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        // Check torch capability
        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const caps = track.getCapabilities() as any;
          if (caps && caps.torch) {
            setIsTorchAvailable(true);
          }
        }

        const videoEl = videoRef.current;
        if (!videoEl) return;

        videoEl.srcObject = stream;
        await videoEl.play();

        // -------------------------------------------------------------
        // DUAL-ENGINE BARCODE DECODER
        // -------------------------------------------------------------
        // Engine 1: Native hardware-accelerated BarcodeDetector (Chrome/Edge/Android)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const GlobalBarcodeDetector = (window as any).BarcodeDetector;
        if (GlobalBarcodeDetector) {
          try {
            const detector = new GlobalBarcodeDetector({
              formats: [
                'ean_13',
                'ean_8',
                'upc_a',
                'upc_e',
                'code_128',
                'code_39',
                'code_93',
                'itf',
                'qr_code'
              ]
            });

            const detectFrame = async () => {
              if (!isDecodingActiveRef.current || !videoRef.current) return;
              try {
                if (videoRef.current.readyState >= 2) {
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  const barcodes: any[] = await detector.detect(videoRef.current);
                  if (barcodes && barcodes.length > 0) {
                    const firstCode = barcodes[0].rawValue;
                    if (firstCode) {
                      handleDetectedCode(firstCode);
                    }
                  }
                }
              } catch {
                // Ignore transient frame read errors
              }

              if (isDecodingActiveRef.current) {
                animationFrameRef.current = requestAnimationFrame(detectFrame);
              }
            };

            animationFrameRef.current = requestAnimationFrame(detectFrame);
            return;
          } catch (e) {
            console.warn('Native BarcodeDetector init failed, using ZXing fallback', e);
          }
        }

        // Engine 2: Fallback to ZXing MultiFormat Reader
        const zxingReader = new BrowserMultiFormatReader();
        zxingReaderRef.current = zxingReader;

        // Start continuous decoding from current stream & video element
        zxingReader.decodeFromStream(stream, videoEl, (result: any) => {
          if (!isDecodingActiveRef.current) return;
          if (result) {
            const raw = typeof result.getText === 'function' ? result.getText() : result.text;
            if (raw) {
              handleDetectedCode(raw);
            }
          }
        });
      })
      .catch((err) => {
        if (!isMounted) return;
        console.error('Camera access error:', err);
        setErrorMessage(
          'Tidak dapat mengakses kamera: ' +
            (err.name === 'NotAllowedError'
              ? 'Izin kamera ditolak. Berikan izin kamera di browser Anda.'
              : err.message || 'Perangkat kamera tidak tersedia.')
        );
      });

    return () => {
      isMounted = false;
      stopCamera();
    };
  }, [isOpen, stopCamera, handleDetectedCode]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col">
        {/* Top Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900/90">
          <div className="flex items-center gap-2 text-white font-bold text-sm">
            <Camera className="h-4 w-4 text-amber-400" />
            <span>{title}</span>
            {sessionCount > 0 && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 font-mono font-semibold">
                {sessionCount} item
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Flashlight / Torch button */}
            {isTorchAvailable && (
              <button
                type="button"
                onClick={handleToggleTorch}
                title={isTorchOn ? 'Matikan Senter' : 'Nyalakan Senter'}
                className={`p-1.5 rounded-lg border transition-all cursor-pointer ${
                  isTorchOn
                    ? 'border-amber-400 bg-amber-400/20 text-amber-300 shadow-sm'
                    : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
                }`}
              >
                {isTorchOn ? <Zap className="h-4 w-4" /> : <ZapOff className="h-4 w-4" />}
              </button>
            )}

            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Viewfinder Area */}
        <div className="relative bg-black aspect-4/3 sm:aspect-16/10 flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            className="w-full h-full object-cover"
            playsInline
            muted
            autoPlay
          />

          {/* Aiming Reticle Frame */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
            <div
              className={`w-full max-w-xs sm:max-w-sm h-36 sm:h-44 rounded-xl relative transition-all duration-200 ${
                isSuccessFlash
                  ? 'border-4 border-emerald-400 shadow-[0_0_30px_rgba(52,211,153,0.8)] scale-102 bg-emerald-500/10'
                  : 'border-2 border-amber-400/80 shadow-[0_0_15px_rgba(251,191,36,0.3)]'
              }`}
            >
              {/* Four Corner Accents */}
              <div className="absolute top-0 left-0 w-5 h-5 border-t-4 border-l-4 border-amber-400 -mt-1 -ml-1 rounded-tl"></div>
              <div className="absolute top-0 right-0 w-5 h-5 border-t-4 border-r-4 border-amber-400 -mt-1 -mr-1 rounded-tr"></div>
              <div className="absolute bottom-0 left-0 w-5 h-5 border-b-4 border-l-4 border-amber-400 -mb-1 -ml-1 rounded-bl"></div>
              <div className="absolute bottom-0 right-0 w-5 h-5 border-b-4 border-r-4 border-amber-400 -mb-1 -mr-1 rounded-br"></div>

              {/* Animated Laser Beam */}
              <div className="absolute inset-x-2 top-1/2 -translate-y-1/2 h-0.5 bg-red-500 shadow-[0_0_8px_rgba(239,68,68,1)] animate-pulse"></div>
            </div>
          </div>

          {/* Real-time Feedback Overlay Banner */}
          {scannedFeedback && (
            <div className="absolute top-4 inset-x-4 flex justify-center pointer-events-none animate-fade-in">
              <div
                className={`px-3 py-2 rounded-xl text-xs font-bold shadow-lg flex items-center gap-2 ${
                  scannedFeedback.isError
                    ? 'bg-rose-950/95 text-rose-200 border border-rose-500/50'
                    : 'bg-emerald-950/95 text-emerald-200 border border-emerald-500/50'
                }`}
              >
                {!scannedFeedback.isError && (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                )}
                <span>{scannedFeedback.text}</span>
              </div>
            </div>
          )}

          {/* Camera Error Message */}
          {errorMessage && (
            <div className="absolute inset-4 flex items-center justify-center p-4 bg-slate-900/95 rounded-xl border border-rose-500/30 text-rose-300 text-xs text-center">
              <div className="flex flex-col items-center gap-2 max-w-xs">
                <AlertCircle className="h-7 w-7 text-rose-400" />
                <span className="font-medium">{errorMessage}</span>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Controls & Fallback */}
        <div className="p-3.5 bg-slate-900 border-t border-slate-800 space-y-3">
          {/* Quick Manual Entry Bar if barcode label is smudged or damaged */}
          <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Barcode rusak? Ketik nomor barcode/SKU di sini..."
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!manualCode.trim()}
              className="flex items-center gap-1 rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 border border-slate-700 disabled:opacity-50 cursor-pointer transition-colors"
            >
              <span>Kirim</span>
              <CornerDownLeft className="h-3.5 w-3.5" />
            </button>
          </form>

          {/* Footer Status & Toggles */}
          <div className="flex items-center justify-between text-xs pt-1">
            <label className="flex items-center gap-2 text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isContinuous}
                onChange={(e) => setIsContinuous(e.target.checked)}
                className="rounded border-slate-700 bg-slate-800 text-amber-500 focus:ring-amber-500/30 h-4 w-4"
              />
              <span>Mode Tembak Berulang (Kontinyu)</span>
            </label>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-750 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors cursor-pointer"
            >
              Selesai / Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
