/**
 * 생필체인(SPChain) 주류 상품 사진 & 카탈로그 자동 추출 스크립트
 * - 과거주문상품 / 전단상품(주류) / 소주류 / 맥주류 / 기타주류 순회
 * - 브라우저 Canvas로 220x220px JPEG(품질 0.82, 장당 ~10KB) 최적화 후
 *   client/public/images/liquor/{barcode}.jpg 에 영구 저장
 * - 실행: node bot/scripts/fetch_spchain_images.js [--all]
 *   (기본값: seedProducts.json 등록 주류 + 과거주문상품 위주 저장, --all 시 4개 탭 전체 저장)
 */

const fs = require('fs');
const path = require('path');
const puppeteer = require('../node_modules/puppeteer');

const SP_ID = process.env.SPCHAIN_ID || '047458';
const SP_PW = process.env.SPCHAIN_PW || '0474581227';

const ROOT_DIR = path.join(__dirname, '..', '..');
const SEED_PATH = path.join(ROOT_DIR, 'client', 'src', 'data', 'seedProducts.json');
const OUT_IMG_DIR = path.join(ROOT_DIR, 'client', 'public', 'images', 'liquor');
const OUT_CATALOG_PATH = path.join(ROOT_DIR, 'bot', 'spchain_catalog.json');

const SAVE_ALL = process.argv.includes('--all');

const TABS = [
  { key: 'PAST', label: '과거주문상품', url: 'https://etop.spchain.co.kr:446/order/OrderFavView.do?sort_price=up&board_id=1015' },
  { key: 'PROMO', label: '전단상품(주류)', url: 'https://etop.spchain.co.kr:446/order/OrderMainView.do?board_id=1013' },
  { key: 'SOJU', label: '소주류', url: 'https://etop.spchain.co.kr:446/order/OrderMainView.do?board_id=1001' },
  { key: 'BEER', label: '맥주류', url: 'https://etop.spchain.co.kr:446/order/OrderMainView.do?board_id=1002' },
  { key: 'ETC', label: '기타주류', url: 'https://etop.spchain.co.kr:446/order/OrderMainView.do?board_id=1004' },
];

async function extractPageCards(page, tabLabel) {
  // 이미지 로딩 완료 대기
  await page.evaluate(async () => {
    const imgs = Array.from(document.querySelectorAll('td.l_or_pnum img[src*="image_include.jsp"]'));
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise((resolve) => {
            if (img.complete) return resolve();
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
            setTimeout(resolve, 4000);
          })
      )
    );
  });

  return page.evaluate((catLabel) => {
    const cards = Array.from(document.querySelectorAll('td.l_or_pnum'));
    const results = [];
    for (const td of cards) {
      const codeInput = td.querySelector('input[name="item_code"]');
      const nameInput = td.querySelector('input[name="item_name"]');
      const boxInput = td.querySelector('input[name="qty_per_box_1"]');
      const barcode = (codeInput?.value || '').trim();
      const name = (nameInput?.value || '').trim();
      const qtyPerBox = parseInt(boxInput?.value || '1', 10) || 1;
      if (!barcode) continue;

      const img = td.querySelector('img[src*="image_include.jsp"]');
      let dataUrl = null;
      if (img && img.complete && img.naturalWidth > 20 && img.naturalHeight > 20) {
        try {
          const maxDim = 220;
          const ratio = Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight, 1);
          const w = Math.max(1, Math.round(img.naturalWidth * ratio));
          const h = Math.max(1, Math.round(img.naturalHeight * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = maxDim;
          canvas.height = maxDim;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, maxDim, maxDim);
          const dx = Math.round((maxDim - w) / 2);
          const dy = Math.round((maxDim - h) / 2);
          ctx.drawImage(img, dx, dy, w, h);
          dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        } catch {}
      }

      results.push({
        barcode,
        name,
        category: catLabel,
        qtyPerBox,
        hasImage: Boolean(dataUrl),
        dataUrl,
      });
    }
    return results;
  }, tabLabel);
}

async function main() {
  fs.mkdirSync(OUT_IMG_DIR, { recursive: true });
  const seedProducts = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
  const seedMap = new Map(seedProducts.map((p) => [String(p.barcode).trim(), p]));

  console.log(`[SPChain 이미지 수집] 시작 (모드: ${SAVE_ALL ? '전체 저장' : '취급/과거주문 위주 저장'})`);
  const browser = await puppeteer.launch({
    headless: 'new',
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    args: ['--no-sandbox'],
  });

  try {
    const page = await browser.newPage();
    page.on('dialog', async (d) => {
      try { await d.accept(); } catch {}
    });

    console.log('[SPChain] 로그인 중...');
    await page.goto('https://etop.spchain.co.kr:446/order/login.do', { waitUntil: 'networkidle2' });
    await page.evaluate((id, pw) => {
      const t = Array.from(document.querySelectorAll('input')).filter((i) => i.type === 'text');
      const p = Array.from(document.querySelectorAll('input')).filter((i) => i.type === 'password');
      if (t[0]) t[0].value = id;
      if (p[0]) p[0].value = pw;
      const btn = document.querySelector('button, input[type="submit"], input[type="button"], a[class*="login"], a[id*="login"]');
      if (btn) btn.click();
      else document.querySelector('form')?.submit();
    }, SP_ID, SP_PW);
    try { await page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 10000 }); } catch {}

    const catalogMap = new Map();
    const pastBarcodes = new Set();

    for (const tab of TABS) {
      console.log(`\n📂 [${tab.label}] 이동 중...`);
      await page.goto(tab.url, { waitUntil: 'networkidle2', timeout: 25000 });
      const cards = await extractPageCards(page, tab.label);
      const withImg = cards.filter((c) => c.hasImage).length;
      console.log(`   ➔ 수집 완료: 총 ${cards.length}종 (이미지 있음: ${withImg}종)`);

      for (const c of cards) {
        if (tab.key === 'PAST') pastBarcodes.add(c.barcode);
        const existing = catalogMap.get(c.barcode);
        if (!existing) {
          catalogMap.set(c.barcode, {
            barcode: c.barcode,
            spchainName: c.name,
            categories: [tab.label],
            primaryCategory: tab.key === 'PAST' ? '' : tab.label,
            qtyPerBox: c.qtyPerBox,
            dataUrl: c.dataUrl,
          });
        } else {
          if (!existing.categories.includes(tab.label)) existing.categories.push(tab.label);
          if (!existing.primaryCategory && tab.key !== 'PAST') existing.primaryCategory = tab.label;
          if (!existing.dataUrl && c.dataUrl) existing.dataUrl = c.dataUrl;
        }
      }
    }

    // 이미지 파일 저장
    let savedImages = 0;
    let totalBytes = 0;
    const cleanCatalog = [];

    for (const item of catalogMap.values()) {
      const seed = seedMap.get(item.barcode);
      const inSeedDb = Boolean(seed);
      const inPastOrders = pastBarcodes.has(item.barcode);
      const shouldSaveImg = SAVE_ALL || inSeedDb || inPastOrders;
      let imageFile = null;

      if (shouldSaveImg && item.dataUrl) {
        const base64 = item.dataUrl.replace(/^data:image\/\w+;base64,/, '');
        const buf = Buffer.from(base64, 'base64');
        if (buf.length > 500) {
          const outPath = path.join(OUT_IMG_DIR, `${item.barcode}.jpg`);
          fs.writeFileSync(outPath, buf);
          savedImages++;
          totalBytes += buf.length;
          imageFile = `/images/liquor/${item.barcode}.jpg`;
        }
      }

      cleanCatalog.push({
        barcode: item.barcode,
        spchainName: item.spchainName,
        seedName: seed?.name || null,
        primaryCategory: item.primaryCategory || '과거주문상품',
        categories: item.categories,
        qtyPerBox: item.qtyPerBox,
        inSeedDb,
        inPastOrders,
        hasImage: Boolean(imageFile),
        imageFile,
        targetStock: seed?.targetStock ?? null,
        minOrderQty: seed?.minOrderQty ?? item.qtyPerBox,
      });
    }

    fs.writeFileSync(OUT_CATALOG_PATH, JSON.stringify(cleanCatalog, null, 2) + '\n', 'utf8');

    const seedLiquor = seedProducts.filter((p) => p.vendor === 'spchain' || String(p.category || '').includes('주류'));
    const matchedSeedCount = seedLiquor.filter((p) => catalogMap.has(p.barcode)).length;

    console.log('\n========================================');
    console.log(`✅ 생필체인 전체 고유 상품: ${catalogMap.size}종`);
    console.log(`✅ 과거주문상품: ${pastBarcodes.size}종`);
    console.log(`✅ 우리 DB 주류(${seedLiquor.length}종) 중 매칭: ${matchedSeedCount}종`);
    console.log(`✅ PC 저장 이미지: ${savedImages}장 (총 ${(totalBytes / 1024 / 1024).toFixed(2)} MB)`);
    console.log(`📁 저장 위치: ${OUT_IMG_DIR}`);
    console.log(`📄 카탈로그 JSON: ${OUT_CATALOG_PATH}`);
    console.log('========================================');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('❌ 오류:', err);
  process.exit(1);
});
