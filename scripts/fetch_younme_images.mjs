import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');
const outBase = path.join(repoRoot, 'backups', 'younme_images');
const chilledDir = path.join(outBase, 'chilled');
const ambientDir = path.join(outBase, 'ambient');
fs.mkdirSync(chilledDir, { recursive: true });
fs.mkdirSync(ambientDir, { recursive: true });

// 1. 저온 체크리스트 191종 바코드 목록 추출
const chilledTs = fs.readFileSync(path.join(repoRoot, 'client/src/components/ChilledChecklistPanel.tsx'), 'utf8');
const chilledBlock = chilledTs.slice(
  chilledTs.indexOf('DEFAULT_CHILLED_CHECKLIST_ENTRIES'),
  chilledTs.indexOf('export const DEFAULT_CHILLED_CHECKLIST_BARCODES')
);
const chilledBarcodes = new Set([...chilledBlock.matchAll(/\['([^']+)',/g)].map(m => m[1]));

// 2. 주류 체크리스트 112종 바코드 (이미 client/public/images/liquor/에 100% 확보됨)
const liquorTs = fs.readFileSync(path.join(repoRoot, 'client/src/components/LiquorChecklistPanel.tsx'), 'utf8');
const liquorBlock = liquorTs.slice(
  liquorTs.indexOf('DEFAULT_LIQUOR_CHECKLIST_ENTRIES'),
  liquorTs.indexOf('export const DEFAULT_LIQUOR_CHECKLIST_BARCODES')
);
const liquorBarcodes = new Set([...liquorBlock.matchAll(/\['([^']+)',/g)].map(m => m[1]));

// 3. seedProducts.json + bot/products_backup.json 통합 바코드 목록
const seed = JSON.parse(fs.readFileSync(path.join(repoRoot, 'client/src/data/seedProducts.json'), 'utf8'));
const prodMap = new Map();
for (const p of seed) {
  if (p.barcode) prodMap.set(String(p.barcode).trim(), p.name || '');
}
const botBackupPath = path.join(repoRoot, 'bot/products_backup.json');
if (fs.existsSync(botBackupPath)) {
  const botSeed = JSON.parse(fs.readFileSync(botBackupPath, 'utf8'));
  for (const p of botSeed) {
    const bc = String(p.barcode || '').trim();
    if (bc && !prodMap.has(bc)) prodMap.set(bc, p.name || '');
  }
}
for (const bc of chilledBarcodes) {
  if (!prodMap.has(bc)) prodMap.set(bc, bc);
}

// 주류 제외 (저온 191종 + 상온/기타 전체)
const tasks = [];
for (const [bc, name] of prodMap.entries()) {
  if (liquorBarcodes.has(bc)) continue;
  const isChilled = chilledBarcodes.has(bc);
  tasks.push({ bc, name, isChilled, targetDir: isChilled ? chilledDir : ambientDir });
}
// 저온 191종 먼저 다운로드
tasks.sort((a, b) => (a.isChilled === b.isChilled ? 0 : a.isChilled ? -1 : 1));

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

async function downloadUrl(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(7000) });
    if (!r.ok) return null;
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('image')) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 1500) return null;
    return buf;
  } catch {
    return null;
  }
}

async function fetchViaProductView(bc) {
  // siteid 없는 기본 상온/전체 경로를 우선 조회하고, 없으면 siteid=h(저온/일부)까지 폴백
  const viewUrls = [
    `http://www.younme24.com/product/product_view.asp?pcode=${encodeURIComponent(bc)}`,
    `http://www.younme24.com/product/product_view.asp?siteid=h&pcode=${encodeURIComponent(bc)}`,
  ];
  for (const viewUrl of viewUrls) {
    try {
      const r = await fetch(viewUrl, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) continue;
      const html = new TextDecoder('euc-kr').decode(await r.arrayBuffer());
      // 따옴표 안에 공백·한글이 포함된 파일명(예: m_8809009320636_01.7 검정.jpg)까지 정확히 추출
      const matches = [
        ...html.matchAll(/["'](https?:\/\/image\.cvslove\.com\/pds\/product\/[^"'<>]+\.(?:jpg|jpeg|png|gif|webp))["']/gi),
      ];
      if (matches.length === 0) continue;
      const seen = new Set();
      for (const m of matches) {
        const rawUrl = m[1];
        if (seen.has(rawUrl)) continue;
        seen.add(rawUrl);
        const candidates = [encodeURI(rawUrl), rawUrl];
        for (const u of candidates) {
          const buf = await downloadUrl(u);
          if (buf) return { buf, url: u };
        }
      }
    } catch {}
  }
  return null;
}

let cursor = 0;
let chilledOk = 0, chilledMiss = 0, ambientOk = 0, ambientMiss = 0, totalBytes = 0;
const missedChilled = [];
const missedAmbient = [];
const CONCURRENCY = 16;

async function worker() {
  while (true) {
    const idx = cursor++;
    if (idx >= tasks.length) break;
    const t = tasks[idx];
    const outFile = path.join(t.targetDir, `${t.bc}.jpg`);

    // 이미 저장된 경우 스킵
    if (fs.existsSync(outFile) && fs.statSync(outFile).size > 1500) {
      totalBytes += fs.statSync(outFile).size;
      if (t.isChilled) chilledOk++; else ambientOk++;
      continue;
    }

    let buf = null;
    if (/^\d{7,14}$/.test(t.bc)) {
      const directCandidates = [
        `http://image.cvslove.com/pds/product/m_${t.bc}_01.jpg`,
        `http://image.cvslove.com/pds/product/m_${t.bc}.jpg`,
        `http://image.cvslove.com/pds/product/${t.bc}_01.jpg`,
        `http://image.cvslove.com/pds/product/${t.bc}.jpg`,
      ];
      for (const directUrl of directCandidates) {
        buf = await downloadUrl(directUrl);
        if (buf) break;
      }
      if (!buf) {
        const via = await fetchViaProductView(t.bc);
        if (via) buf = via.buf;
      }
    }

    if (buf) {
      fs.writeFileSync(outFile, buf);
      totalBytes += buf.length;
      if (t.isChilled) chilledOk++; else ambientOk++;
    } else {
      if (t.isChilled) {
        chilledMiss++;
        missedChilled.push({ bc: t.bc, name: t.name });
      } else {
        ambientMiss++;
        missedAmbient.push({ bc: t.bc, name: t.name });
      }
    }

    if ((idx + 1) % 250 === 0) {
      console.log(`Progress ${idx + 1}/${tasks.length} | chilled=${chilledOk}/${chilledOk + chilledMiss} | ambient=${ambientOk}/${ambientOk + ambientMiss}`);
    }
  }
}

console.log(`Starting Younme24 image download for ${tasks.length} products (chilled=${chilledBarcodes.size}, ambient=${tasks.length - chilledBarcodes.size})...`);
await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

const summary = {
  fetchedAt: new Date().toISOString(),
  totalTargets: tasks.length,
  chilled: { ok: chilledOk, miss: chilledMiss, total: chilledOk + chilledMiss },
  ambient: { ok: ambientOk, miss: ambientMiss, total: ambientOk + ambientMiss },
  totalSizeMB: Number((totalBytes / 1024 / 1024).toFixed(2)),
  missedChilled,
  missedAmbient,
  missedAmbientCount: missedAmbient.length,
};
fs.writeFileSync(path.join(outBase, 'download_report.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log('=== DONE ===');
console.log(`Chilled: ${chilledOk}/${chilledOk + chilledMiss} OK (missed: ${chilledMiss})`);
console.log(`Ambient: ${ambientOk}/${ambientOk + ambientMiss} OK (missed: ${ambientMiss})`);
console.log(`Total size: ${summary.totalSizeMB} MB`);
if (missedChilled.length > 0) {
  console.log('Missed chilled items:');
  missedChilled.forEach(x => console.log(`  - ${x.bc} | ${x.name}`));
}
