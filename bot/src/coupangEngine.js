const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const {
  DEFAULT_TOLERANCE_PCT,
  cleanCoupangSearchQuery,
  parseKrwNumber,
  parseShippingFee,
  parseUnitPriceHint,
  reconcileDetailPriceAndShipping,
  rankAndDecideCandidates,
} = require('./coupangPriceParser');

const COUPANG_PROFILE_DIR = path.join(__dirname, '..', 'coupang_profile');
let sharedContext = null;

async function getCoupangContext() {
  if (sharedContext) {
    try {
      sharedContext.pages();
      return sharedContext;
    } catch {
      sharedContext = null;
    }
  }

  if (!fs.existsSync(COUPANG_PROFILE_DIR)) {
    fs.mkdirSync(COUPANG_PROFILE_DIR, { recursive: true });
  }

  const launchOpts = {
    headless: false,
    viewport: { width: 1280, height: 860 },
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    args: [
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check',
    ],
  };

  try {
    sharedContext = await chromium.launchPersistentContext(COUPANG_PROFILE_DIR, {
      ...launchOpts,
      channel: 'chrome',
    });
  } catch {
    sharedContext = await chromium.launchPersistentContext(COUPANG_PROFILE_DIR, launchOpts);
  }

  sharedContext.on('close', () => {
    sharedContext = null;
  });

  return sharedContext;
}

async function getWorkingPage(ctx) {
  const pages = ctx.pages();
  if (pages.length > 0) return pages[0];
  return ctx.newPage();
}

async function closeCoupangContext() {
  if (!sharedContext) return;
  const ctxToClose = sharedContext;
  sharedContext = null;
  try {
    await ctxToClose.close();
  } catch {
    // 이미 닫힌 경우 무시
  }
}

async function detectGateOrBlock(page) {
  const url = page.url();
  const title = await page.title().catch(() => '');
  const bodySnippet = await page
    .evaluate(() => (document.body ? document.body.innerText.slice(0, 1000) : ''))
    .catch(() => '');

  if (/login\.coupang\.com/i.test(url) || /^로그인/i.test(title.trim())) {
    return {
      blocked: true,
      status: 'LOGIN_REQUIRED',
      message: '쿠팡 로그인이 필요합니다. 열린 Chrome 창에서 직접 로그인한 뒤 다시 시도해 주세요.',
    };
  }

  if (
    /Access Denied/i.test(title) ||
    /Access Denied/i.test(bodySnippet) ||
    /자동화된\s*접근|비정상적인\s*접근|보안\s*문자|로봇이\s*아닙니다/i.test(bodySnippet)
  ) {
    return {
      blocked: true,
      status: 'BLOCKED',
      message:
        '쿠팡 보안 확인(접근 제한 또는 봇 체크)이 감지되었습니다. 열린 Chrome 창에서 직접 확인/로그인 후 다시 눌러주세요.',
    };
  }

  return { blocked: false };
}

async function extractDirectProductCandidate(page, productUrl, { fallbackShippingFee = 0 } = {}) {
  await page.goto(productUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
  await page.waitForTimeout(2000);

  const gate = await detectGateOrBlock(page);
  if (gate.blocked) return { gate };

  const raw = await page.evaluate(() => {
    // 상품 구매 영역(상단)에만 범위를 한정해 헤더/추천 영역 로켓 배지 오탐 방지
    const buyBox =
      document.querySelector('.prod-buy') ||
      document.querySelector('[class*="prod-atf"]') ||
      document.querySelector('main') ||
      document.body;

    const titleEl =
      buyBox.querySelector('h1.prod-buy-header__title') ||
      buyBox.querySelector('h2.prod-buy-header__title') ||
      buyBox.querySelector('[class*="product-title"]') ||
      buyBox.querySelector('[class*="ProductTitle"]') ||
      buyBox.querySelector('h1');

    const headlinePriceEl =
      buyBox.querySelector('.prod-sale-price .total-price strong') ||
      buyBox.querySelector('.total-price strong') ||
      buyBox.querySelector('.final-price-amount') ||
      buyBox.querySelector('[class*="final-price"]');

    const unitEl =
      buyBox.querySelector('.unit-price') ||
      buyBox.querySelector('[class*="unit-price"]') ||
      buyBox.querySelector('[class*="unitPrice"]');

    const shippingEl =
      buyBox.querySelector('.prod-shipping-fee-message') ||
      buyBox.querySelector('.prod-shipping-fee-markup') ||
      buyBox.querySelector('[class*="shipping-fee"]') ||
      buyBox.querySelector('[class*="delivery-fee"]');

    const buyBoxText = (buyBox.innerText || '').slice(0, 3000);

    // "배송비 포함됨" 표시 여부 (쿠팡 신형 상세페이지 상단)
    const priceIncludesShipping = /배송비\s*포함됨/.test(buyBoxText);

    // 배송비 금액 추출 (상품 구매 영역 및 선택된 옵션 영역 우선)
    let shippingText = shippingEl ? shippingEl.textContent.trim() : '';
    const paidShipMatch = buyBoxText.match(/배송비\s*([0-9,]+)\s*원/);
    if (paidShipMatch) {
      shippingText = paidShipMatch[0];
    } else if (!shippingText) {
      const freeMatch = buyBoxText.match(/무료\s*배송/);
      if (freeMatch) shippingText = freeMatch[0];
    }

    // 선택된 옵션(라디오 체크 또는 selected)에 표시된 순수 상품가 확인
    let optionPriceText = '';
    const checkedOption =
      buyBox.querySelector('input[type="radio"]:checked')?.closest('li, label, div') ||
      buyBox.querySelector('[aria-checked="true"], [class*="selected"][class*="option"]');
    if (checkedOption) {
      const optText = checkedOption.innerText || '';
      const optPriceMatch = optText.match(/([0-9]{1,3}(?:,[0-9]{3})+)\s*원/);
      if (optPriceMatch) optionPriceText = optPriceMatch[0];
      const optShipMatch = optText.match(/배송비\s*([0-9,]+)\s*원/);
      if (optShipMatch) shippingText = optShipMatch[0];
    }

    // 로켓배송은 유료 배송비 문구 및 "배송비 포함됨"이 없을 때만 배송 배지 영역에서 판정
    const hasPaidShipping = /배송비\s*[0-9,]+\s*원/.test(shippingText) || priceIncludesShipping;
    const deliveryBadgeArea =
      buyBox.querySelector('.prod-delivery-badge') ||
      buyBox.querySelector('.prod-shipping-fee-message') ||
      buyBox.querySelector('[class*="delivery-badge"]');
    const isRocket =
      !hasPaidShipping &&
      Boolean(
        (deliveryBadgeArea &&
          (deliveryBadgeArea.querySelector('img[alt*="로켓"], img[src*="rocket"]') ||
            /로켓배송|로켓와우|로켓프레시/.test(deliveryBadgeArea.textContent || '')))
      );

    const isExplicitFreeShipping =
      isRocket || (!hasPaidShipping && /무료\s*배송/.test(shippingText));

    const imgEl =
      buyBox.querySelector('.prod-image__detail') ||
      buyBox.querySelector('.prod-image img') ||
      buyBox.querySelector('img[src*="coupangcdn"]');

    const outOfStock = Boolean(
      buyBox.querySelector('.oos-label') ||
        /일시품절|품절되었습니다/.test(
          (buyBox.querySelector('.prod-buy-btn') || buyBox).textContent || ''
        )
    );

    let headlinePriceText = headlinePriceEl ? headlinePriceEl.textContent.trim() : '';
    if (!headlinePriceText) {
      const m = buyBoxText.match(/([0-9]{1,3}(?:,[0-9]{3})+)\s*원/);
      if (m) headlinePriceText = m[0];
    }

    return {
      title: titleEl ? titleEl.textContent.trim() : '',
      headlinePriceText,
      optionPriceText,
      unitText: unitEl ? unitEl.textContent.trim() : '',
      shippingText,
      priceIncludesShipping,
      isRocket,
      isExplicitFreeShipping,
      imageUrl: imgEl ? imgEl.src || '' : '',
      outOfStock,
    };
  });

  if (raw.outOfStock || !raw.title) return { candidate: null };
  const parsedShipping = parseShippingFee(raw.shippingText, raw.isRocket);
  const reconciled = reconcileDetailPriceAndShipping({
    headlinePrice: parseKrwNumber(raw.headlinePriceText),
    optionPrice: parseKrwNumber(raw.optionPriceText),
    shippingFee: parsedShipping,
    priceIncludesShipping: raw.priceIncludesShipping,
    searchFallbackShippingFee: fallbackShippingFee,
    isExplicitFreeShipping: raw.isExplicitFreeShipping,
  });

  if (reconciled.packPrice <= 0) return { candidate: null };

  console.log(
    `[쿠팡 상세검증] "${raw.title}" | headline="${raw.headlinePriceText}" opt="${raw.optionPriceText}" ship="${raw.shippingText}" incl=${raw.priceIncludesShipping} rocket=${raw.isRocket} -> packPrice=${reconciled.packPrice}, shippingFee=${reconciled.shippingFee}`
  );

  return {
    candidate: {
      title: raw.title,
      url: page.url(),
      price: reconciled.packPrice,
      shippingFee: reconciled.shippingFee,
      isRocket: raw.isRocket && reconciled.shippingFee === 0,
      unitPriceHint: parseUnitPriceHint(raw.unitText),
      imageUrl: raw.imageUrl,
      isSavedLink: true,
    },
  };
}

/**
 * 클래스명 변경에 영향받지 않는 링크(/vp/products/) 기반 쿠팡 검색 결과 파서
 */
async function scrapeSearchCandidates(page, searchUrl) {
  await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
  // 클라이언트 렌더링 상품 카드가 뜰 때까지 최대 8초 대기
  await page
    .waitForSelector('a[href*="/vp/products/"]', { timeout: 8000 })
    .catch(() => {});
  await page.waitForTimeout(1200);

  const gate = await detectGateOrBlock(page);
  if (gate.blocked) return { gate };

  const debugPayload = await page.evaluate(() => {
    // 메인 검색 결과 영역 우선 탐색 (최근 본 상품 / 사이드바 추천 위젯 배제)
    const mainList =
      document.querySelector('#product-list') ||
      document.querySelector('#productList') ||
      document.querySelector('ul[class*="ProductList"]') ||
      document.querySelector('main') ||
      document.body;

    const anchors = Array.from(mainList.querySelectorAll('a[href*="/vp/products/"]'));
    const seenHref = new Set();
    const results = [];

    for (const a of anchors) {
      if (results.length >= 25) break;
      const rawHref = a.getAttribute('href') || '';
      if (!rawHref.includes('/vp/products/')) continue;
      // 최근 본 상품 위젯·연관추천 위젯 제외
      if (/recently_viewed|reco_widget|carousel/i.test(rawHref)) continue;
      if (a.closest('[class*="recently"], [class*="Recently"], [class*="carousel"], [class*="Recommend"]')) {
        continue;
      }

      const fullUrl = rawHref.startsWith('http')
        ? rawHref
        : `https://www.coupang.com${rawHref}`;
      const cleanUrl = fullUrl.split('&sourceType=')[0].split('&rank=')[0];
      const baseKey = cleanUrl.split('?')[0] + (cleanUrl.match(/itemId=\d+/)?.[0] || '');
      if (seenHref.has(baseKey)) continue;

      // 상품 카드 루트 컨테이너 탐색
      const card =
        a.closest('li') ||
        a.closest('[class*="ProductUnit"]') ||
        a.closest('[class*="product-item"]') ||
        a.closest('article') ||
        a;

      const textAll = (card.innerText || '').trim();
      if (!textAll || textAll.length < 6) continue;
      if (/일시품절|품절/.test(textAll)) continue;
      // 광고 상품 카드 제외
      if (card.querySelector('[class*="ad-badge"], [class*="AdMark"]') || /^광고\b/m.test(textAll)) {
        continue;
      }

      // 취소선(원래 정가) 텍스트 수집해서 할인가와 구분
      const delTexts = new Set(
        Array.from(card.querySelectorAll('del, s, [class*="base-price"], [class*="originalPrice"]'))
          .map((el) => (el.textContent || '').trim())
          .filter(Boolean)
      );

      // 1) 상품명 추출
      const titleEl =
        card.querySelector('.name') ||
        card.querySelector('[class*="productName"]') ||
        card.querySelector('[class*="ProductName"]') ||
        card.querySelector('[class*="title"]');
      const imgEl = card.querySelector('img');
      let title = titleEl ? titleEl.textContent.trim() : '';
      if (!title && imgEl && imgEl.getAttribute('alt')) {
        const alt = imgEl.getAttribute('alt').trim();
        if (alt.length >= 4 && !/로켓|광고|배지/.test(alt)) title = alt;
      }
      if (!title) {
        // 카드 텍스트 줄 중 가격/배송/평점 줄이 아닌 가장 긴 줄을 제목으로 채택
        const lines = textAll
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(
            (l) =>
              l.length >= 4 &&
              !/^[0-9,]+원$/.test(l) &&
              !/^\d+%$/.test(l) &&
              !/^(광고|무료배송|내일|모레|도착|로켓|최대|적립|\([0-9]+\))/.test(l)
          );
        title = lines[0] || '';
      }
      if (!title) continue;

      // 2) 판매가 추출 (단위가격 1개당/100g당, 배송비, 적립금, 취소선 정가 제외)
      const priceEl =
        card.querySelector('strong.price-value') ||
        card.querySelector('[class*="priceValue"]') ||
        card.querySelector('[class*="PriceValue"]') ||
        card.querySelector('[class*="sale-price"] strong') ||
        card.querySelector('.price strong');

      let priceText = priceEl ? priceEl.textContent.trim() : '';
      if (!priceText || delTexts.has(priceText)) {
        const lines = textAll.split(/\r?\n/).map((l) => l.trim());
        for (const line of lines) {
          if (delTexts.has(line)) continue;
          if (/당\s*[0-9,]+원|배송비|적립|할인|캐시/.test(line)) continue;
          const m = line.match(/^([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{3,})\s*원$/);
          if (m) {
            priceText = m[1];
            break;
          }
        }
      }
      if (!priceText) {
        const cleanedForPrice = textAll
          .replace(/\([^)]*당\s*[0-9,]+원[^)]*\)/g, ' ')
          .replace(/배송비\s*[0-9,]+\s*원/g, ' ')
          .replace(/최대\s*[0-9,]+\s*원\s*적립/g, ' ');
        const matches = [...cleanedForPrice.matchAll(/([0-9]{1,3}(?:,[0-9]{3})+)\s*원/g)];
        for (const m of matches) {
          if (!delTexts.has(m[0]) && !delTexts.has(m[1])) {
            priceText = m[1];
            break;
          }
        }
      }
      if (!priceText) continue;

      // 3) 단위 가격 배지 (1개당 X원)
      const unitEl =
        card.querySelector('.unit-price') || card.querySelector('[class*="unitPrice"]');
      let unitText = unitEl ? unitEl.textContent.trim() : '';
      if (!unitText) {
        const um = textAll.match(/\(?1\s*(?:개|입|봉|팩|캔|병|포|ea)\s*당\s*[0-9,]+\s*원\)?/i);
        if (um) unitText = um[0];
      }

      // 4) 로켓배송 / 배송비 추출
      const isRocket = Boolean(
        card.querySelector('img[alt*="로켓"], img[src*="rocket"], .badge.rocket') ||
          /로켓배송|로켓와우|로켓프레시/.test(textAll)
      );
      let shippingText = '';
      const shipMatch = textAll.match(/(?:무료\s*배송|배송비\s*[0-9,]+\s*원)/);
      if (shipMatch) shippingText = shipMatch[0];

      seenHref.add(baseKey);
      results.push({
        title,
        url: cleanUrl,
        priceText,
        unitText,
        shippingText,
        isRocket,
        imageUrl: imgEl ? imgEl.src || imgEl.getAttribute('data-img-src') || '' : '',
      });
    }

    return {
      pageTitle: document.title,
      pageUrl: location.href,
      anchorCount: anchors.length,
      results,
    };
  });

  console.log(
    `[쿠팡 파서] title="${debugPayload.pageTitle}", anchors=${debugPayload.anchorCount}, parsed=${debugPayload.results.length}`
  );

  const candidates = debugPayload.results
    .map((item) => ({
      title: item.title,
      url: item.url,
      price: parseKrwNumber(item.priceText),
      shippingFee: parseShippingFee(item.shippingText, item.isRocket),
      isRocket: item.isRocket,
      unitPriceHint: parseUnitPriceHint(item.unitText),
      imageUrl: item.imageUrl,
    }))
    .filter((c) => c.price > 0);

  return { candidates, debug: { anchorCount: debugPayload.anchorCount, pageTitle: debugPayload.pageTitle } };
}

/**
 * 쿠팡 장바구니 담기 (결제/바로구매 버튼은 절대 클릭하지 않음)
 */
async function addCoupangToCart({ productUrl, packQty = 1, closeAfter = true }) {
  const safeQty = Math.max(1, Math.round(Number(packQty) || 1));
  const ctx = await getCoupangContext();
  const page = await getWorkingPage(ctx);
  await page.bringToFront().catch(() => {});

  let keepOpen = false;
  try {
    // 이미 해당 상품 페이지가 열려 있으면 불필요한 재이동 생략
    const currentClean = page.url().split('&sourceType=')[0];
    const targetClean = String(productUrl || '').split('&sourceType=')[0];
    if (!currentClean || currentClean !== targetClean) {
      await page.goto(productUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
    }
    await page
      .waitForSelector('button:has-text("장바구니"), .prod-cart-btn, [class*="cart"]', {
        timeout: 8000,
      })
      .catch(() => {});
    await page.waitForTimeout(1000);

    const gate = await detectGateOrBlock(page);
    if (gate.blocked) {
      keepOpen = true;
      return { ok: false, status: gate.status, message: gate.message, productUrl };
    }

    const detailShippingText = await page
      .evaluate(() => {
        const el =
          document.querySelector('.prod-shipping-fee-message') ||
          document.querySelector('.prod-shipping-fee-markup') ||
          document.querySelector('[class*="shipping-fee"]');
        return el ? el.textContent.trim() : '';
      })
      .catch(() => '');

    // 수량 입력 (1개 초과일 때)
    if (safeQty > 1) {
      const qtyInput = page
        .locator('input.prod-quantity__input, input[title*="수량"], input[aria-label*="수량"]')
        .first();
      if ((await qtyInput.count()) > 0) {
        await qtyInput.click();
        await qtyInput.fill(String(safeQty));
        await qtyInput.press('Enter').catch(() => {});
        await page.waitForTimeout(400);
      } else {
        const plusBtn = page
          .locator('button.prod-quantity__plus, button[aria-label*="수량 증가"], button[aria-label*="더하기"]')
          .first();
        if ((await plusBtn.count()) > 0) {
          for (let i = 1; i < safeQty; i++) {
            await plusBtn.click();
            await page.waitForTimeout(200);
          }
        }
      }
    }

    // 장바구니 담기 버튼 클릭 (바로구매 버튼 절대 클릭 금지)
    const cartBtn = page
      .locator(
        'button.prod-cart-btn, button:has-text("장바구니 담기"), a:has-text("장바구니 담기"), [class*="prod-cart"] button'
      )
      .first();

    if ((await cartBtn.count()) === 0) {
      return {
        ok: false,
        status: 'CART_BUTTON_NOT_FOUND',
        message: '쿠팡 상품 페이지에서 "장바구니 담기" 버튼을 찾지 못했습니다. (품절 또는 옵션 선택 필요)',
        productUrl,
      };
    }

    await cartBtn.scrollIntoViewIfNeeded().catch(() => {});
    await cartBtn.click();
    await page.waitForTimeout(1800);

    const postGate = await detectGateOrBlock(page);
    if (postGate.blocked) {
      keepOpen = true;
      return { ok: false, status: postGate.status, message: postGate.message, productUrl };
    }

    // 장바구니 담기 성공 안내(토스트/레이어) 감지 확인
    const confirmInfo = await page
      .evaluate(() => {
        const text = document.body ? document.body.innerText : '';
        const confirmed = /장바구니에\s*상품이\s*담겼습니다|장바구니\s*바로가기|장바구니에\s*담았습니다/.test(
          text
        );
        return { confirmed };
      })
      .catch(() => ({ confirmed: false }));

    const finalUrl = page.url();
    return {
      ok: true,
      status: 'ADDED_TO_CART',
      confirmedPopup: confirmInfo.confirmed,
      productUrl: finalUrl,
      packQty: safeQty,
      cartUrl: 'https://cart.coupang.com/cartView.pang',
      detailShippingText,
      message: confirmInfo.confirmed
        ? `쿠팡 장바구니에 ${safeQty}세트 담기 확인 완료! (최종 결제는 쿠팡 장바구니에서 직접 진행해 주세요)`
        : `쿠팡 장바구니 담기 버튼을 클릭했습니다(${safeQty}세트). 쿠팡 장바구니에서 수량을 확인해 주세요.`,
    };
  } finally {
    if (closeAfter && !keepOpen) {
      await closeCoupangContext();
    }
  }
}

/**
 * 쿠팡 가격 조회 -> 입고가 +3% 이내면 자동 장바구니 담기, 초과/미등록 시 결재 후보 반환
 */
async function checkAndCartCoupang({
  barcode,
  productName,
  targetCost = 0,
  orderQty = 1,
  minOrderQty = 1,
  savedCoupangUrl = '',
  tolerancePct = DEFAULT_TOLERANCE_PCT,
  autoAddIfWithinBudget = true,
}) {
  const query = cleanCoupangSearchQuery(productName);
  const searchUrl = `https://www.coupang.com/np/search?q=${encodeURIComponent(query)}`;

  const ctx = await getCoupangContext();
  const page = await getWorkingPage(ctx);
  await page.bringToFront().catch(() => {});

  let keepOpen = false;
  try {
    const collected = [];

    if (savedCoupangUrl && /coupang\.com\/vp\/products\//i.test(savedCoupangUrl)) {
      try {
        const direct = await extractDirectProductCandidate(page, savedCoupangUrl);
        if (direct.gate?.blocked) {
          keepOpen = true;
          return {
            ok: false,
            status: direct.gate.status,
            message: direct.gate.message,
            searchUrl,
            barcode,
            productName,
          };
        }
        if (direct.candidate) collected.push(direct.candidate);
      } catch (e) {
        console.warn('[쿠팡 봇] 저장 링크 조회 스킵:', e.message);
      }
    }

    const searchRes = await scrapeSearchCandidates(page, searchUrl);
    if (searchRes.gate?.blocked) {
      keepOpen = true;
      return {
        ok: false,
        status: searchRes.gate.status,
        message: searchRes.gate.message,
        searchUrl,
        barcode,
        productName,
      };
    }

    const seenUrls = new Set(collected.map((c) => c.url.split('?')[0]));
    for (const c of searchRes.candidates || []) {
      const base = c.url.split('?')[0];
      if (!seenUrls.has(base)) {
        seenUrls.add(base);
        collected.push(c);
      }
    }

    const ranked = rankAndDecideCandidates(collected, {
      productName,
      orderQty,
      targetCost,
      tolerancePct,
      fallbackPackSize: minOrderQty || 1,
      maxTop: 5,
    });

    if (ranked.decision === 'NOT_FOUND') {
      return {
        ok: false,
        status: 'NOT_FOUND',
        message: `"${query}"와 일치하는 쿠팡 상품을 찾지 못했습니다. (감지된 링크: ${
          searchRes.debug?.anchorCount ?? 0
        }개) 직접 링크에서 확인해 주세요.`,
        searchUrl,
        barcode,
        productName,
        targetCost: ranked.targetCost,
        maxAllowedCost: ranked.maxAllowedCost,
        candidates: [],
        debug: searchRes.debug,
      };
    }

    if (ranked.decision === 'AUTO_READY' && autoAddIfWithinBudget) {
      let best = ranked.best;

      // 상세페이지에서 실제 가격·배송비를 최종 검증 (검색 카드에 배송비가 생략된 일반 판매자 대응)
      try {
        const verified = await extractDirectProductCandidate(page, best.url, {
          fallbackShippingFee: best.shippingFee || 0,
        });
        if (verified.gate?.blocked) {
          keepOpen = true;
          return {
            ok: false,
            status: verified.gate.status,
            message: verified.gate.message,
            searchUrl,
            barcode,
            productName,
          };
        }
        if (verified.candidate) {
          const rechecked = rankAndDecideCandidates([verified.candidate], {
            productName,
            orderQty,
            targetCost,
            tolerancePct,
            fallbackPackSize: best.packSize || minOrderQty || 1,
            maxTop: 1,
          });
          if (rechecked.best) {
            best = rechecked.best;
            ranked.candidates[0] = best;
            if (!best.withinBudget) {
              return {
                ok: true,
                status: 'APPROVAL_REQUIRED',
                reason: 'PRICE_EXCEEDED',
                message: `상세페이지 배송비(${best.shippingFee.toLocaleString()}원)를 반영한 실입고가(${best.effectiveUnitCost.toLocaleString()}원/개)가 우리 입고가(${ranked.targetCost.toLocaleString()}원, +3% 한도 ${ranked.maxAllowedCost.toLocaleString()}원)를 초과합니다. 결재 후 입고가를 수정할까요?`,
                searchUrl,
                barcode,
                productName,
                targetCost: ranked.targetCost,
                tolerancePct: ranked.tolerancePct,
                maxAllowedCost: ranked.maxAllowedCost,
                best,
                candidates: ranked.candidates,
              };
            }
          }
        }
      } catch (e) {
        console.warn('[쿠팡 봇] 상세페이지 가격 재검증 스킵:', e.message);
      }

      const cartRes = await addCoupangToCart({
        productUrl: best.url,
        packQty: best.packQty,
        closeAfter: true,
      });

      if (!cartRes.ok) {
        if (cartRes.status === 'LOGIN_REQUIRED' || cartRes.status === 'BLOCKED') {
          keepOpen = true;
        }
        return {
          ok: false,
          status: cartRes.status,
          message: cartRes.message,
          searchUrl,
          barcode,
          productName,
          best,
          candidates: ranked.candidates,
          targetCost: ranked.targetCost,
          maxAllowedCost: ranked.maxAllowedCost,
        };
      }

      return {
        ok: true,
        status: 'AUTO_ADDED',
        reason: ranked.reason,
        message: `우리 입고가(${ranked.targetCost.toLocaleString()}원) 기준 통과! 실입고가 ${best.effectiveUnitCost.toLocaleString()}원/개(배송비 ${best.shippingFee.toLocaleString()}원 포함)로 ${best.packQty}세트 장바구니에 담았습니다.`,
        searchUrl,
        cartUrl: cartRes.cartUrl,
        barcode,
        productName,
        targetCost: ranked.targetCost,
        tolerancePct: ranked.tolerancePct,
        maxAllowedCost: ranked.maxAllowedCost,
        best,
        candidates: ranked.candidates,
      };
    }

    const best = ranked.best;
    const reasonMsg =
      ranked.reason === 'UNREGISTERED_COST'
        ? `현재 입고가가 미등록/오류(${ranked.targetCost}원) 상태입니다. 쿠팡 최저 실입고가(${best.effectiveUnitCost.toLocaleString()}원/개)로 입고가를 등록하고 담으시겠습니까?`
        : `쿠팡 최저 실입고가(${best.effectiveUnitCost.toLocaleString()}원/개, 배송비 포함)가 우리 입고가(${ranked.targetCost.toLocaleString()}원, +3% 한도 ${ranked.maxAllowedCost.toLocaleString()}원)보다 올랐습니다. 결재 후 입고가를 수정할까요?`;

    return {
      ok: true,
      status: 'APPROVAL_REQUIRED',
      reason: ranked.reason,
      message: reasonMsg,
      searchUrl,
      barcode,
      productName,
      targetCost: ranked.targetCost,
      tolerancePct: ranked.tolerancePct,
      maxAllowedCost: ranked.maxAllowedCost,
      best,
      candidates: ranked.candidates,
    };
  } finally {
    if (!keepOpen) {
      await closeCoupangContext();
    }
  }
}

async function openCoupangLoginSession() {
  const ctx = await getCoupangContext();
  const page = await getWorkingPage(ctx);
  await page.bringToFront().catch(() => {});
  await page.goto('https://www.coupang.com', { waitUntil: 'domcontentloaded', timeout: 25000 });
  return {
    ok: true,
    message: '쿠팡 전용 Chrome 창을 열었습니다. 로그인해 두시면 자동 장바구니 세션이 유지됩니다.',
  };
}

module.exports = {
  checkAndCartCoupang,
  addCoupangToCart,
  openCoupangLoginSession,
  COUPANG_PROFILE_DIR,
};
