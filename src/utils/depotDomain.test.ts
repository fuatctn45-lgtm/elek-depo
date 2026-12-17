import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  detectPreferredDepotOrder,
  resolveDualDepotQrMatch,
  isIsgCabinetQrCode,
} from './dualDepotQr.ts';

const ROOT = process.cwd();

function readFile(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function extractTagContent(html: string, id: string): string {
  const re = new RegExp(`<script[^>]*id=["']${id}["'][^>]*>([\\s\\S]*?)<\\/script>`, 'i');
  const m = html.match(re);
  assert.ok(m && m[1], `Expected <script id="${id}"> block`);
  return m[1];
}

function extractMainScripts(html: string): string[] {
  const scripts: string[] = [];
  const re = /<script(?![^>]*\bsrc=)(?![^>]*type=["']text\/plain["'])[^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (m[1].trim()) scripts.push(m[1]);
  }
  return scripts;
}

test('Embedded Kod.gs parses cleanly, binds to Y-ELETRİK DEPO, and disables İSG Depo', () => {
  const html = readFile('index.html');
  const gasCode = extractTagContent(html, 'gasCode');

  const script = new vm.Script(
    gasCode + '\nglobalThis.__GAS_EXPORTS__ = { CFG, role_, normDepot_, canDepot_, isDepotApproverRole_, nextStockCode_, capabilities_ };',
    { filename: 'Kod.gs' }
  );
  const sandbox: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: () => null,
      }),
    },
    SpreadsheetApp: {},
    ContentService: {},
    Utilities: {},
    Session: {},
    LockService: {},
    MailApp: {},
    HtmlService: {},
  };
  vm.createContext(sandbox);
  script.runInContext(sandbox);

  const exp = sandbox.__GAS_EXPORTS__ as {
    CFG: { spreadsheetId: string; apiVersion: string; roles: string[] };
    role_: (v: string) => string;
    normDepot_: (d: string) => string;
    canDepot_: (u: { role: string }, depot: string) => boolean;
    isDepotApproverRole_: (role: string, depot: string) => boolean;
    nextStockCode_: (depot: string) => string;
    capabilities_: (u: { role: string }) => { isg: boolean; elektrik: boolean };
  };
  assert.equal(exp.CFG.spreadsheetId, '1nzuz3Ro8EFp_n-mYaLA0VJExwg_gTCmGU8kwxxjXBpU');
  assert.equal(exp.CFG.spreadsheetId.length, 44);
  assert.equal(exp.CFG.apiVersion, 'V8.9.10-ELEKTRIK-ONLY');
  assert.ok(!exp.CFG.roles.includes('ISG_ADMIN'));

  assert.equal(exp.role_('ELK_ADMIN'), 'ELK_ADMIN');
  assert.equal(exp.role_('Elektrik Depo'), 'ELK_ADMIN');
  assert.equal(exp.role_('Elektrik Depo Sorumlusu'), 'ELK_ADMIN');
  assert.equal(exp.role_('Ele Depo'), 'ELK_ADMIN');
  assert.equal(exp.role_('Elk Depo'), 'ELK_ADMIN');
  assert.equal(exp.role_('Depocu'), 'ELK_ADMIN');
  assert.equal(exp.role_('ELETRİK'), 'ELK_ADMIN');
  assert.equal(exp.role_('MEK_ADMIN'), 'ELK_ADMIN');
  assert.equal(exp.role_('MEKANIK'), 'ELK_ADMIN');
  assert.equal(exp.role_('ISG_ADMIN'), '');
  assert.equal(exp.role_('İSG Depo'), '');
  assert.equal(exp.role_('İSG Depocu'), '');
  assert.equal(exp.role_('İSG Depo Sorumlusu'), '');
  assert.equal(exp.role_('YONETICI'), 'YONETICI');
  assert.equal(exp.role_('OP'), 'OP');

  assert.equal(exp.normDepot_('ELEKTRIK'), 'ELEKTRIK');
  assert.equal(exp.normDepot_('MEKANIK'), 'ELEKTRIK');
  assert.equal(exp.normDepot_('ISG'), 'ISG');
  assert.equal(exp.normDepot_(''), 'ELEKTRIK');

  assert.equal(exp.canDepot_({ role: 'ELK_ADMIN' }, 'ELEKTRIK'), true);
  assert.equal(exp.canDepot_({ role: 'ELK_ADMIN' }, 'MEKANIK'), true);
  assert.equal(exp.canDepot_({ role: 'ELK_ADMIN' }, 'ISG'), false);
  assert.equal(exp.canDepot_({ role: 'YONETICI' }, 'ELEKTRIK'), true);
  assert.equal(exp.canDepot_({ role: 'YONETICI' }, 'ISG'), false);

  assert.equal(exp.isDepotApproverRole_('ELK_ADMIN', 'ELEKTRIK'), true);
  assert.equal(exp.isDepotApproverRole_('MEK_ADMIN', 'ELEKTRIK'), true);
  assert.equal(exp.isDepotApproverRole_('YONETICI', 'ELEKTRIK'), true);
  assert.equal(exp.isDepotApproverRole_('YONETICI', 'ISG'), false);
  assert.equal(exp.isDepotApproverRole_('ISG_ADMIN', 'ISG'), false);
  assert.equal(exp.isDepotApproverRole_('OP', 'ELEKTRIK'), false);

  assert.equal(exp.capabilities_({ role: 'YONETICI' }).isg, false);
  assert.equal(exp.capabilities_({ role: 'ELK_ADMIN' }).isg, false);

  sandbox.objects_ = () => [{ ID: 'ELK-000004' }, { ID: 'ISG-000012' }, { ID: 'MEK-000009' }];
  assert.equal(exp.nextStockCode_('ELEKTRIK'), 'ELK-000005');
  assert.equal(exp.nextStockCode_('ISG'), 'ELK-000005');
});

test('Main panel index.html and standalone QR index.html scripts have valid JS syntax and exclude İSG demo items/roles', () => {
  for (const rel of ['index.html', 'public/qr/index.html']) {
    const html = readFile(rel);
    const scripts = extractMainScripts(html);
    assert.ok(scripts.length >= 1, `Expected inline scripts in ${rel}`);
    scripts.forEach((src, i) => {
      assert.doesNotThrow(() => {
        new vm.Script(src, { filename: `${rel}#script-${i}` });
      }, `Syntax error in ${rel} script #${i}`);
    });
    assert.doesNotMatch(html, /Elektrik\s*[\+&]\s*İSG|Elektrik ve İSG/i, `${rel} should not mention Elektrik + İSG`);
    assert.doesNotMatch(html, /pin:\s*['"]3333['"]/, `${rel} should not contain ISG_ADMIN demo PIN 3333`);
    assert.doesNotMatch(html, /id:\s*['"]ISG-0001['"]/, `${rel} should not contain ISG demo stock`);
  }
});

test('Manifests, metadata.json, and README reflect Elektrik Depo only without İSG Depo', () => {
  const rootManifest = JSON.parse(readFile('manifest.json'));
  const pubManifest = JSON.parse(readFile('public/manifest.json'));
  assert.equal(rootManifest.name, 'Elektrik Depo');
  assert.equal(rootManifest.short_name, 'ElektrikDepo');
  assert.ok(rootManifest.short_name.length <= 12, 'short_name must be <= 12 chars for Android home screen');
  assert.equal(rootManifest.id, './?app=elektrik-depo');
  assert.equal(rootManifest.start_url, './?source=pwa-elektrik');
  assert.doesNotMatch(rootManifest.description, /İSG|ISG/i);
  assert.deepEqual(rootManifest, pubManifest);

  const qrManifest = JSON.parse(readFile('public/qr/manifest.json'));
  assert.equal(qrManifest.id, './index.html?app=elkdepo-qr');
  assert.equal(qrManifest.start_url, './index.html?source=pwa-qr');
  assert.ok(qrManifest.short_name.length <= 12);

  const meta = JSON.parse(readFile('metadata.json'));
  assert.equal(meta.name, 'Eletrik depo- 2027 · V8.7');
  assert.match(meta.description, /Elektrik deposu/);
  assert.doesNotMatch(meta.description, /İSG|ISG/i);

  const readme = readFile('README.md');
  assert.match(readme, /# Elektrik Depo 2027/);
  assert.match(readme, /ELK_ADMIN/);
  assert.doesNotMatch(readme, /ISG_ADMIN|ISG-DOLAP|3333|Mekanik|MEK_ADMIN|MEK-0001/);
});

test('Elektrik Depo isolates storage keys and Service Worker caches from Mekanik Depo on shared origin', () => {
  for (const rel of ['index.html', 'public/qr/index.html']) {
    const html = readFile(rel);
    assert.doesNotMatch(
      html,
      /['"`]depo(?:\.[a-zA-Z0-9._-]+|_win_touch)/,
      `${rel} must not use legacy Mekanik Depo storage keys (depo.*)`
    );
    assert.match(html, /['"`]elkdepo\.directUrl['"`]/, `${rel} must use isolated elkdepo.directUrl key`);
    assert.match(html, /['"`]elkdepo\.mode['"`]/, `${rel} must use isolated elkdepo.mode key`);
  }

  const viteCfg = readFile('vite.config.ts');
  assert.match(viteCfg, /cacheId:\s*['"]elektrik-depo-v1['"]/);
  assert.match(viteCfg, /cacheName:\s*['"]elkdepo-pages-v1['"]/);
  assert.doesNotMatch(viteCfg, /cacheName:\s*['"]app-pages-network-first['"]/);

  const qrSw = readFile('public/qr/sw.js');
  assert.match(qrSw, /CACHE_PREFIX\s*=\s*['"]elkdepo-qr-cache-['"]/);
  assert.doesNotMatch(qrSw, /operator-qr-cache-/);
});

test('Dual-depot QR router resolves Elektrik, Mekanik, ISG-DOLAP, forced mode, and code collisions', () => {
  const stockByDepot = {
    ELEKTRIK: [
      { id: 'ELK-0001', code: 'KON-25A', name: '25A Kontaktör', depot: 'ELEKTRIK' },
      { id: 'ELK-0099', code: 'ORTAK-10', name: 'Ortak Elektrik Parçası', depot: 'ELEKTRIK' },
    ],
    MEKANIK: [
      { id: 'MEK-0001', code: 'RUL-6205', name: '6205 2RS Rulman', depot: 'MEKANIK' },
      { id: 'MEK-0099', code: 'ORTAK-10', name: 'Ortak Mekanik Parçası', depot: 'MEKANIK' },
    ],
  };

  assert.deepEqual(
    detectPreferredDepotOrder('MEK-0001', 'AUTO', ['ELEKTRIK', 'MEKANIK']),
    ['MEKANIK', 'ELEKTRIK']
  );
  assert.deepEqual(
    detectPreferredDepotOrder('ELK-0001', 'AUTO', ['MEKANIK', 'ELEKTRIK']),
    ['ELEKTRIK', 'MEKANIK']
  );
  assert.equal(isIsgCabinetQrCode('ISG-DOLAP'), true);
  assert.deepEqual(
    detectPreferredDepotOrder('ISG-DOLAP', 'AUTO', ['ELEKTRIK', 'MEKANIK']),
    ['MEKANIK', 'ELEKTRIK']
  );

  const rElec = resolveDualDepotQrMatch('ELK-0001', stockByDepot, 'AUTO');
  assert.equal(rElec.status, 'found');
  assert.equal(rElec.depotKey, 'ELEKTRIK');
  assert.equal(rElec.item?.id, 'ELK-0001');

  const rMech = resolveDualDepotQrMatch('RUL-6205', stockByDepot, 'AUTO');
  assert.equal(rMech.status, 'found');
  assert.equal(rMech.depotKey, 'MEKANIK');
  assert.equal(rMech.item?.id, 'MEK-0001');

  const rAmbig = resolveDualDepotQrMatch('ORTAK-10', stockByDepot, 'AUTO');
  assert.equal(rAmbig.status, 'ambiguous');
  assert.equal(rAmbig.matches.length, 2);

  const rForced = resolveDualDepotQrMatch('ORTAK-10', stockByDepot, 'MEKANIK');
  assert.equal(rForced.status, 'found');
  assert.equal(rForced.depotKey, 'MEKANIK');
  assert.equal(rForced.item?.id, 'MEK-0099');

  const rMiss = resolveDualDepotQrMatch('YOK-9999', stockByDepot, 'AUTO');
  assert.equal(rMiss.status, 'not_found');
});

test('iOS QR scan helpers produce zoomed crops, stretch low-contrast frames, and deprioritize ultra-wide lens', async () => {
  const { computeScanPassRect, enhanceContrastRgba, listRearCameras } = await import('./qrScanEnhance.ts');

  // 1080p iPhone stream with 2x digital zoom should crop tightly around center and enable contrast on phase 1
  const p0 = computeScanPassRect(1920, 1080, 0, 2);
  const p1 = computeScanPassRect(1920, 1080, 1, 2);
  const p3Unzoomed = computeScanPassRect(1920, 1080, 3, 1);
  assert.ok(p0.sw < 500 && p0.sx > 700, '2x zoom pass should crop center of 1080p stream');
  assert.equal(p0.enhanceContrast, false);
  assert.equal(p1.enhanceContrast, true);
  assert.equal(p3Unzoomed.sx, 0);
  assert.equal(p3Unzoomed.sw, 1920);

  // Low-contrast dim shelf QR frame (luma 90..135) should stretch cleanly toward dark/bright extremes
  const buf = new Uint8ClampedArray(64 * 4);
  for (let i = 0; i < 64; i++) {
    const v = i < 32 ? 90 : 135;
    buf[i * 4] = v;
    buf[i * 4 + 1] = v;
    buf[i * 4 + 2] = v;
    buf[i * 4 + 3] = 255;
  }
  enhanceContrastRgba(buf);
  assert.ok(buf[0] <= 20, `Dark QR modules should stretch near black, got ${buf[0]}`);
  assert.ok(buf[63 * 4] >= 235, `Light QR background should stretch near white, got ${buf[63 * 4]}`);

  // iPhone Pro camera ranking should prefer Back Triple / Back Camera over Ultra Wide and filter out Front
  const ranked = listRearCameras([
    { deviceId: 'front-1', kind: 'videoinput', label: 'Front TrueDepth Camera' },
    { deviceId: 'uw-1', kind: 'videoinput', label: 'Back Ultra Wide Camera' },
    { deviceId: 'main-1', kind: 'videoinput', label: 'Back Camera' },
    { deviceId: 'triple-1', kind: 'videoinput', label: 'Back Triple Camera' },
  ]);
  assert.deepEqual(ranked.map(d => d.deviceId), ['triple-1', 'main-1', 'uw-1']);
});


