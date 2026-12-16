export type DepotKey = 'ELEKTRIK' | 'MEKANIK';
export type DepotTargetMode = 'AUTO' | DepotKey;

export interface QrStockItem {
  id: string;
  code?: string;
  name?: string;
  depot?: string;
  shelf?: string;
  unit?: string;
  stock?: number;
}

export interface DualDepotMatch {
  depotKey: DepotKey;
  item: QrStockItem;
}

export interface DualDepotResolution {
  status: 'found' | 'ambiguous' | 'not_found';
  depotKey?: DepotKey;
  item?: QrStockItem;
  matches: DualDepotMatch[];
}

export function normQrKey(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I')
    .replace(/Ş/g, 'S')
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

export function flatQrKey(value: unknown): string {
  return normQrKey(value).replace(/_/g, '');
}

export function isIsgCabinetQrCode(raw: string): boolean {
  const q = normQrKey(raw);
  if (!q) return false;
  if (['ISG_DOLAP', 'ISGDOLAP', 'ISG_DOLABI', 'ISGDOLABI', 'KKD_DOLAP', 'KKDDOLAP', 'KKD_DOLABI', 'ISG'].includes(q)) {
    return true;
  }
  return /^(ISG|KKD)/.test(q) && /DOLAP|DOLABI|CABINET/.test(q);
}

export function detectPreferredDepotOrder(
  qrCode: string,
  targetMode: DepotTargetMode,
  configuredDepots: DepotKey[]
): DepotKey[] {
  const available = configuredDepots.filter((d, i) => configuredDepots.indexOf(d) === i);
  if (!available.length) return [];
  if (targetMode === 'ELEKTRIK' || targetMode === 'MEKANIK') {
    return available.includes(targetMode) ? [targetMode] : [];
  }
  const q = normQrKey(qrCode);
  const preferMech =
    isIsgCabinetQrCode(qrCode) ||
    /^(MEK|MEKANIK|ISG|KKD)(_|$|\d)/.test(q);
  const preferElec = /^(ELK|ELEKTRIK|ELETRIK)(_|$|\d)/.test(q);

  if (preferMech && available.includes('MEKANIK')) {
    return ['MEKANIK', ...available.filter((d) => d !== 'MEKANIK')];
  }
  if (preferElec && available.includes('ELEKTRIK')) {
    return ['ELEKTRIK', ...available.filter((d) => d !== 'ELEKTRIK')];
  }
  return available;
}

export function matchItemInDepotStock(list: QrStockItem[], qrCode: string): QrStockItem | null {
  if (!Array.isArray(list) || !qrCode) return null;
  const clean = String(qrCode || '').trim();
  const q = normQrKey(clean);
  if (!q) return null;
  let found = list.find((x) => normQrKey(x.id) === q || normQrKey(x.code) === q);
  if (found) return found;
  const fq = flatQrKey(clean);
  if (fq) {
    found = list.find((x) => flatQrKey(x.id) === fq || flatQrKey(x.code) === fq);
    if (found) return found;
  }
  if (clean.length >= 24) {
    found = list.find((x) => normQrKey(x.id).startsWith(q) || normQrKey(x.code).startsWith(q));
    if (found) return found;
  }
  return null;
}

export function resolveDualDepotQrMatch(
  qrCode: string,
  stockByDepot: Partial<Record<DepotKey, QrStockItem[]>>,
  targetMode: DepotTargetMode = 'AUTO'
): DualDepotResolution {
  const configured = (['ELEKTRIK', 'MEKANIK'] as DepotKey[]).filter(
    (k) => Array.isArray(stockByDepot[k])
  );
  const order = detectPreferredDepotOrder(qrCode, targetMode, configured);
  const matches: DualDepotMatch[] = [];

  for (const depotKey of order) {
    const item = matchItemInDepotStock(stockByDepot[depotKey] || [], qrCode);
    if (item) matches.push({ depotKey, item });
  }

  if (matches.length === 1) {
    return {
      status: 'found',
      depotKey: matches[0].depotKey,
      item: matches[0].item,
      matches,
    };
  }
  if (matches.length > 1) {
    return {
      status: 'ambiguous',
      matches,
    };
  }
  return {
    status: 'not_found',
    matches: [],
  };
}
