export interface ScanPassRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  outW: number;
  outH: number;
  enhanceContrast: boolean;
  inversionAttempts: 'dontInvert' | 'attemptBoth';
}

export interface CameraDeviceInfo {
  deviceId: string;
  kind?: string;
  label?: string;
}

/**
 * Computes the next scan crop/scale pass for software QR decoding (primarily iOS Safari
 * where BarcodeDetector is unavailable). Cycles tight zoomed center crops, contrast-boosted
 * crops, medium center crops, and full-frame scans so small shelf QR codes decode cleanly
 * from iPhone's sharp focus distance (20-35 cm).
 */
export function computeScanPassRect(
  vw: number,
  vh: number,
  passIndex: number,
  digitalZoom = 1
): ScanPassRect {
  const safeW = Math.max(1, Math.round(vw || 1));
  const safeH = Math.max(1, Math.round(vh || 1));
  const zoom = Math.max(1, Math.min(4, Number(digitalZoom) || 1));
  const phase = ((passIndex % 4) + 4) % 4;
  const minSide = Math.min(safeW, safeH);

  // Full-frame pass on phase 3 (when not tightly zoomed) to catch large/off-center QRs
  if (phase === 3 && zoom <= 1.1) {
    const scale = Math.min(1, 800 / Math.max(safeW, safeH));
    return {
      sx: 0,
      sy: 0,
      sw: safeW,
      sh: safeH,
      outW: Math.max(1, Math.round(safeW * scale)),
      outH: Math.max(1, Math.round(safeH * scale)),
      enhanceContrast: passIndex % 8 === 7,
      inversionAttempts: passIndex % 8 === 3 ? 'attemptBoth' : 'dontInvert',
    };
  }

  // Tight zoom crop on phases 0 & 1 (phase 1 applies adaptive contrast stretch),
  // medium crop on phase 2, wider zoomed crop on phase 3 when zoom > 1.1
  let cropRatio: number;
  if (phase === 0 || phase === 1) {
    cropRatio = zoom > 1.1 ? Math.max(0.28, 0.78 / zoom) : 0.48;
  } else if (phase === 2) {
    cropRatio = zoom > 1.1 ? Math.max(0.38, 0.92 / zoom) : 0.74;
  } else {
    cropRatio = Math.max(0.45, 1 / zoom);
  }

  const side = Math.max(1, Math.min(minSide, Math.round(minSide * cropRatio)));
  const sx = Math.max(0, Math.round((safeW - side) / 2));
  const sy = Math.max(0, Math.round((safeH - side) / 2));
  const targetMax = phase === 0 || phase === 1 ? 560 : 680;
  const dim = Math.max(1, Math.min(targetMax, side));

  return {
    sx,
    sy,
    sw: side,
    sh: side,
    outW: dim,
    outH: dim,
    enhanceContrast: phase === 1,
    inversionAttempts: phase === 1 && passIndex % 8 === 5 ? 'attemptBoth' : 'dontInvert',
  };
}

/**
 * Fast in-place luminance contrast stretch for low-contrast / dim / glare-heavy
 * warehouse shelf QR frames. Converts RGBA buffer to stretched grayscale so jsQR
 * finder-pattern thresholding locks on reliably on iOS Safari.
 */
export function enhanceContrastRgba(data: Uint8ClampedArray): Uint8ClampedArray {
  const len = data.length;
  if (len < 4) return data;

  const hist = new Uint32Array(256);
  let sampleCount = 0;
  // Stride by 4 pixels (16 bytes) for O(N/4) histogram estimation
  for (let i = 0; i < len; i += 16) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    hist[lum]++;
    sampleCount++;
  }
  if (sampleCount === 0) return data;

  // Clip 3% dark & bright outliers to ignore specular glare / dark edges
  const lowTarget = Math.max(1, Math.floor(sampleCount * 0.03));
  const highTarget = Math.max(1, Math.floor(sampleCount * 0.97));
  let acc = 0;
  let minL = 0;
  let maxL = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowTarget) {
      minL = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= highTarget) {
      maxL = v;
      break;
    }
  }

  const range = maxL - minL;
  if (range < 12) return data; // Flat/empty frame — avoid amplifying pure noise

  const invRange = 255 / range;
  for (let i = 0; i < len; i += 4) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    let out = Math.round((lum - minL) * invRange);
    if (out < 0) out = 0;
    else if (out > 255) out = 255;
    // Slight S-curve crispness around midpoint for sharper QR module edges
    out = out < 110 ? Math.max(0, Math.round(out * 0.85)) : out > 145 ? Math.min(255, Math.round(255 - (255 - out) * 0.85)) : out;
    data[i] = out;
    data[i + 1] = out;
    data[i + 2] = out;
  }
  return data;
}

/**
 * Ranks rear video input devices so iOS Safari prefers the crisp main/triple back lens
 * instead of an ultra-wide lens that blurs on close shelf QR stickers.
 */
export function listRearCameras(devices: CameraDeviceInfo[]): CameraDeviceInfo[] {
  const videos = (devices || []).filter(d => (!d.kind || d.kind === 'videoinput') && d.deviceId);
  const rear = videos.filter(d => {
    const lbl = String(d.label || '').toLowerCase();
    if (!lbl) return true;
    return !/(front|ön|facetime|user|selfie)/i.test(lbl);
  });
  const score = (label = '') => {
    const l = label.toLowerCase();
    if (/back triple|back dual wide|triple camera|dual wide/i.test(l)) return 100;
    if (/back camera|rear camera|arka kamera|environment/i.test(l) && !/ultra/i.test(l)) return 90;
    if (/telephoto|tele/i.test(l)) return 70;
    if (/ultra\s*wide/i.test(l)) return 30;
    return 50;
  };
  return rear.slice().sort((a, b) => score(b.label) - score(a.label));
}
