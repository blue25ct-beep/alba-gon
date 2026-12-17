const test = require('node:test');
const assert = require('node:assert/strict');
const {
  cleanCoupangSearchQuery,
  calculateProductRelevance,
  parseShippingFee,
  parseUnitPriceHint,
  extractPackCountFromText,
  reconcileDetailPriceAndShipping,
  evaluateCandidate,
  rankAndDecideCandidates,
} = require('./coupangPriceParser');

test('cleanCoupangSearchQuery strips CP] and 쿠팡] prefixes and normalizes spelling', () => {
  assert.equal(
    cleanCoupangSearchQuery('CP] 커클랜드 시그니춰 전자렌지팝콘 93g 10개'),
    '커클랜드 시그니처 전자레인지팝콘 93g 10개'
  );
  assert.equal(
    cleanCoupangSearchQuery('[쿠팡] 까페리얼 수박에이드, 230ml, 20개'),
    '까페리얼 수박에이드 230ml 20개'
  );
});

test('calculateProductRelevance rejects different-brand items and accepts matching product', () => {
  const wrongBrand = calculateProductRelevance(
    'CP] 커클랜드 시그니춰 전자렌지팝콘 93g 10개',
    '주당부리 팝콘 과자 팝꽃 오리지날, 25g, 20개'
  );
  assert.equal(wrongBrand.matched, false);

  const rightBrand = calculateProductRelevance(
    'CP] 커클랜드 시그니춰 전자렌지팝콘 93g 10개',
    '커클랜드 시그니처 전자레인지 팝콘 93g, 10개'
  );
  assert.equal(rightBrand.matched, true);
});

test('extractPackCountFromText parses units without confusing weight/volume', () => {
  assert.equal(extractPackCountFromText('커클랜드 시그니춰 전자렌지팝콘 93g 10개'), 10);
  assert.equal(extractPackCountFromText('까페리얼 수박에이드, 230ml, 20개'), 20);
  assert.equal(extractPackCountFromText('오뚜기 진라면 120g 5개입, 4개'), 20);
  assert.equal(extractPackCountFromText('코카콜라 355ml 24캔'), 24);
  assert.equal(extractPackCountFromText('광동 헛개차 1.5L', 1), 1);
});

test('parseShippingFee handles rocket, free, and paid shipping', () => {
  assert.equal(parseShippingFee('배송비 3,000원', true), 0);
  assert.equal(parseShippingFee('무료배송', false), 0);
  assert.equal(parseShippingFee('배송비 3,000원', false), 3000);
});

test('parseUnitPriceHint reads per-piece badge and ignores per-100ml', () => {
  assert.equal(parseUnitPriceHint('(1개당 1,245원)'), 1245);
  assert.equal(parseUnitPriceHint('(100ml당 540원)'), null);
});

test('evaluateCandidate includes shipping fee into effectiveUnitCost', () => {
  // 10개입 12,000원 + 배송비 3,000원, 발주 수량 20개 -> 2팩(20개), 총 27,000원 -> 개당 1,350원
  const res = evaluateCandidate({
    title: '커클랜드 팝콘 93g, 10개',
    url: 'https://www.coupang.com/vp/products/1',
    price: 12000,
    shippingFee: 3000,
    isRocket: false,
    orderQty: 20,
    targetCost: 1400,
    tolerancePct: 0.03,
  });
  assert.equal(res.packSize, 10);
  assert.equal(res.packQty, 2);
  assert.equal(res.totalUnits, 20);
  assert.equal(res.totalOrderCost, 27000);
  assert.equal(res.productUnitPrice, 1200);
  assert.equal(res.shippingPerUnit, 150);
  assert.equal(res.effectiveUnitCost, 1350);
  assert.equal(res.withinBudget, true);
});

test('rankAndDecideCandidates approves within +3% tolerance and flags above +3%', () => {
  // targetCost = 1000 -> +3% 한도 = 1030원
  const within = rankAndDecideCandidates(
    [
      {
        title: '테스트 상품 10개',
        url: 'https://www.coupang.com/vp/products/10',
        price: 10300,
        shippingFee: 0,
        isRocket: true,
      },
    ],
    { orderQty: 10, targetCost: 1000, tolerancePct: 0.03 }
  );
  assert.equal(within.decision, 'AUTO_READY');
  assert.equal(within.best.effectiveUnitCost, 1030);

  // 배송비 3,000원이 붙어 개당 1,100원 -> +10% 초과 -> 결재 필요
  const exceeded = rankAndDecideCandidates(
    [
      {
        title: '테스트 상품 10개',
        url: 'https://www.coupang.com/vp/products/11',
        price: 8000,
        shippingFee: 3000,
        isRocket: false,
      },
    ],
    { orderQty: 10, targetCost: 1000, tolerancePct: 0.03 }
  );
  assert.equal(exceeded.decision, 'APPROVAL_REQUIRED');
  assert.equal(exceeded.reason, 'PRICE_EXCEEDED');
  assert.equal(exceeded.best.effectiveUnitCost, 1100);
  assert.equal(exceeded.best.diffAmount, 100);
  assert.equal(exceeded.best.diffPct, 10);
});

test('rankAndDecideCandidates flags cost <= 0 (unregistered / negative typo) for approval', () => {
  const neg = rankAndDecideCandidates(
    [
      {
        title: '꼬북칩 72g, 5개',
        url: 'https://www.coupang.com/vp/products/12',
        price: 6000,
        shippingFee: 0,
        isRocket: true,
      },
    ],
    { orderQty: 5, targetCost: -1173, tolerancePct: 0.03 }
  );
  assert.equal(neg.decision, 'APPROVAL_REQUIRED');
  assert.equal(neg.reason, 'UNREGISTERED_COST');
  assert.equal(neg.best.effectiveUnitCost, 1200);
});

test('reconcileDetailPriceAndShipping handles Coupang "배송비 포함됨" without double-counting or zeroing shipping', () => {
  // 스크린샷 실사례: 상단 8,940원 (배송비 포함됨) + 선택 옵션 5,440원 / 배송비 3,500원
  const r1 = reconcileDetailPriceAndShipping({
    headlinePrice: 8940,
    optionPrice: 5440,
    shippingFee: 3500,
    priceIncludesShipping: true,
    searchFallbackShippingFee: 3500,
  });
  assert.equal(r1.packPrice, 5440);
  assert.equal(r1.shippingFee, 3500);

  // 1세트(10개) -> (5440 + 3500) / 10 = 894원
  const ev1 = evaluateCandidate({
    title: '커클랜드 시그니춰 전자렌지팝콘 93g /안주 코스트코, 93.5g, 10개',
    url: 'https://www.coupang.com/vp/products/1',
    price: r1.packPrice,
    shippingFee: r1.shippingFee,
    isRocket: false,
    orderQty: 10,
    targetCost: 1400,
  });
  assert.equal(ev1.effectiveUnitCost, 894);

  // 2세트(20개) -> (5440*2 + 3500) / 20 = 719원 (배송비 1회만 합산)
  const ev2 = evaluateCandidate({
    title: '커클랜드 시그니춰 전자렌지팝콘 93g /안주 코스트코, 93.5g, 10개',
    url: 'https://www.coupang.com/vp/products/1',
    price: r1.packPrice,
    shippingFee: r1.shippingFee,
    isRocket: false,
    orderQty: 20,
    targetCost: 1400,
  });
  assert.equal(ev2.effectiveUnitCost, 719);
});

test('reconcileDetailPriceAndShipping handles reversed headline=5440 / opt=8940 symmetrically', () => {
  const r = reconcileDetailPriceAndShipping({
    headlinePrice: 5440,
    optionPrice: 8940,
    shippingFee: 3500,
    priceIncludesShipping: false,
  });
  assert.equal(r.packPrice, 5440);
  assert.equal(r.shippingFee, 3500);
});
