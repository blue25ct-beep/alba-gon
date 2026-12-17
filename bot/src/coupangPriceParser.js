/**
 * 쿠팡 상품 단가(배송비 포함 실입고가) 파싱 및 입고가 비교 판정 유틸
 */

const DEFAULT_TOLERANCE_PCT = 0.03; // +3% 이내 자동 담기 허용

function normalizeKoreanVariants(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/시그니춰/g, '시그니처')
    .replace(/전자렌지/g, '전자레인지')
    .replace(/까페/g, '카페')
    .replace(/쵸코|초코/g, '초코')
    .replace(/오리지날/g, '오리지널')
    .replace(/[\[\]().,/\\\-_+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanCoupangSearchQuery(productName) {
  if (!productName) return '';
  return String(productName)
    .replace(/^\[?\s*(CP|쿠팡)\s*\]\s*/i, '')
    .replace(/\[?\s*(CP|쿠팡)\s*\]/gi, '')
    .replace(/시그니춰/g, '시그니처')
    .replace(/전자렌지/g, '전자레인지')
    .replace(/,\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 검색 대상 상품과 쿠팡 후보 상품이 실제로 같은 브랜드/상품인지 유사도 판별
 * - 브랜드/핵심 단어(첫 1~2개 의미 토큰) 불일치 시 다른 브랜드 상품(오매칭) 배제
 */
function calculateProductRelevance(queryProductName, candidateTitle) {
  const qNorm = normalizeKoreanVariants(cleanCoupangSearchQuery(queryProductName));
  const cNorm = normalizeKoreanVariants(candidateTitle);
  if (!qNorm || !cNorm) return { matched: false, score: 0, matchedTokens: [], totalTokens: 0 };

  // 수량/용량/단위 토큰을 제외한 핵심 이름 토큰 추출
  const rawTokens = qNorm
    .split(' ')
    .filter((t) => t.length >= 2)
    .filter((t) => !/^\d+(?:g|kg|mg|ml|l|개|입|개입|팩|봉|캔|병|포|세트|박스|ea)$/.test(t))
    .filter((t) => !/^(무료배송|로켓배송|기획|세트|증정|신상)$/.test(t));

  // 공백 없는 합성어(예: "전자레인지팝콘")도 부분 매칭되도록 2글자 이상 서브토큰 확인
  const tokens = Array.from(new Set(rawTokens));
  if (tokens.length === 0) return { matched: true, score: 1, matchedTokens: [], totalTokens: 0 };

  const cCompact = cNorm.replace(/\s+/g, '');
  const matchedTokens = tokens.filter((tok) => {
    if (cNorm.includes(tok) || cCompact.includes(tok)) return true;
    // 긴 합성어(4글자 이상)는 앞뒤 2글자 이상 조각이 모두 포함되면 매칭 인정 (예: "전자레인지팝콘" -> "전자레인지" + "팝콘")
    if (tok.length >= 4) {
      for (let split = 2; split <= tok.length - 2; split++) {
        const left = tok.slice(0, split);
        const right = tok.slice(split);
        if (left.length >= 2 && right.length >= 2 && cCompact.includes(left) && cCompact.includes(right)) {
          return true;
        }
      }
    }
    return false;
  });

  // 첫 번째 핵심 토큰(보통 브랜드명: 커클랜드, 까페리얼, 농심, 동원 등) 일치 여부
  const primaryToken = tokens[0];
  const primaryMatched = matchedTokens.includes(primaryToken);
  const score = matchedTokens.length / tokens.length;

  // 브랜드(첫 토큰)가 일치하고 전체 핵심어 50% 이상 일치하거나, 핵심어가 1개뿐이면 일치 시 통과
  const matched =
    (primaryMatched && score >= 0.5) ||
    (tokens.length >= 3 && score >= 0.75);

  return {
    matched,
    primaryMatched,
    score: Number(score.toFixed(2)),
    matchedTokens,
    totalTokens: tokens.length,
  };
}

function parseKrwNumber(text) {
  if (typeof text === 'number' && Number.isFinite(text)) return Math.round(text);
  if (!text) return 0;
  const cleaned = String(text).replace(/[^\d]/g, '');
  if (!cleaned) return 0;
  const num = parseInt(cleaned, 10);
  return Number.isFinite(num) ? num : 0;
}

/**
 * 쿠팡 배송비 텍스트에서 배송비(원) 추출
 * - 로켓배송 / 무료배송 -> 0원
 * - "배송비 3,000원" / "3,000원" -> 3000원
 */
function parseShippingFee(text, isRocket = false) {
  if (isRocket) return 0;
  if (!text) return 0;
  const s = String(text);
  if (/무료\s*배송|로켓배송|로켓와우|로켓프레시/i.test(s)) return 0;
  const m = s.match(/배송비?\s*([0-9,]+)\s*원/);
  if (m) return parseKrwNumber(m[1]);
  const m2 = s.match(/([0-9,]+)\s*원/);
  if (m2) return parseKrwNumber(m2[1]);
  return 0;
}

/**
 * 쿠팡 단위가격 배지에서 "1개당 X원" 등 낱개 기준 단가만 추출
 * (100g당, 100ml당 등 무게/부피 단가는 제외)
 */
function parseUnitPriceHint(text) {
  if (!text) return null;
  const s = String(text);
  const m = s.match(/1\s*(?:개|입|봉|팩|캔|병|포|갑|롤|줄|매|ea)\s*당\s*([0-9,]+)\s*원/i);
  if (!m) return null;
  const val = parseKrwNumber(m[1]);
  return val > 0 ? val : null;
}

/**
 * 상품명/옵션 텍스트에서 총 낱개 구성 수량 추출
 * 예:
 *  - "커클랜드 시그니춰 전자렌지팝콘 93g 10개" -> 10
 *  - "까페리얼 수박에이드, 230ml, 20개" -> 20
 *  - "코카콜라 355ml 24캔" -> 24
 *  - "오뚜기 진라면 5개입, 4개" -> 20 (5 * 4)
 *  - "포카칩 66g 12봉 x 2" -> 24
 */
function extractPackCountFromText(text, fallbackPackSize = 1) {
  const safeFallback = Math.max(1, Math.round(Number(fallbackPackSize) || 1));
  if (!text) return safeFallback;

  // 용량/무게 토큰(93g, 230ml, 1.5L, 500mg 등)을 먼저 제거해 숫자 오인 방지
  const sanitized = String(text)
    .replace(/\d+(?:\.\d+)?\s*(?:kg|g|mg|ml|mL|L|l|oz|cm|mm|m)\b/gi, ' ')
    .replace(/\s+/g, ' ');

  // 패턴 1: 복합 곱셈형 (예: "10개입 x 2", "5개입, 4개", "6입 2팩")
  const compoundMatch = sanitized.match(
    /(\d+)\s*(?:개입|입|봉|팩|캔|병|포|개|ea)\s*(?:[x×*]\s*|,\s*|\s+)(\d+)\s*(?:개|팩|박스|box|세트|set|묶음|번들)?(?![\d])/i
  );
  if (compoundMatch) {
    const a = parseInt(compoundMatch[1], 10);
    const b = parseInt(compoundMatch[2], 10);
    if (a >= 1 && b >= 1 && a * b <= 500) {
      return a * b;
    }
  }

  // 패턴 2: 명시적 낱개 단위 (예: "20개입", "20개", "24캔", "12병", "10봉", "30포")
  const unitMatches = [
    ...sanitized.matchAll(/(\d+)\s*(개입|개|입|봉지|봉|팩|캔|병|포|갑|롤|줄|ea)(?!\s*당)/gi),
  ];
  if (unitMatches.length > 0) {
    // 보통 쿠팡 상품명 마지막에 총 수량(", 20개")이 붙으므로 마지막 유효값 우선
    // 단, "1세트" 같은 표현과 구분됨
    for (let i = unitMatches.length - 1; i >= 0; i--) {
      const n = parseInt(unitMatches[i][1], 10);
      if (n >= 1 && n <= 500) return n;
    }
  }

  // 패턴 3: "x 12" / "×20" 형태
  const multMatch = sanitized.match(/[x×*]\s*(\d+)/i);
  if (multMatch) {
    const n = parseInt(multMatch[1], 10);
    if (n >= 1 && n <= 500) return n;
  }

  return safeFallback;
}

/**
 * 개별 쿠팡 후보 상품의 배송비 포함 실입고가(개당 단가) 계산 및 예산 판정
 */
function evaluateCandidate({
  title = '',
  url = '',
  price = 0,
  shippingFee = 0,
  isRocket = false,
  unitPriceHint = null,
  packCountHint = null,
  imageUrl = '',
  orderQty = 1,
  targetCost = 0,
  tolerancePct = DEFAULT_TOLERANCE_PCT,
  fallbackPackSize = 1,
}) {
  const safePrice = parseKrwNumber(price);
  const safeShipping = isRocket ? 0 : parseKrwNumber(shippingFee);
  const safeOrderQty = Math.max(1, Math.round(Number(orderQty) || 1));
  const safeTargetCost = Number.isFinite(Number(targetCost)) ? Math.round(Number(targetCost)) : 0;

  let packSize = Number(packCountHint);
  if (!Number.isFinite(packSize) || packSize < 1) {
    const parsedFromTitle = extractPackCountFromText(title, 0);
    if (parsedFromTitle > 0) {
      packSize = parsedFromTitle;
    } else if (unitPriceHint && unitPriceHint > 0 && safePrice >= unitPriceHint) {
      packSize = Math.max(1, Math.round(safePrice / unitPriceHint));
    } else {
      packSize = Math.max(1, Math.round(Number(fallbackPackSize) || 1));
    }
  } else {
    packSize = Math.round(packSize);
  }

  // 만약 제목에 팩 수가 모호한데 쿠팡의 "1개당 X원" 배지가 있으면 교차 보정
  if (unitPriceHint && unitPriceHint > 0 && safePrice > 0) {
    const inferredCount = Math.round(safePrice / unitPriceHint);
    if (inferredCount >= 1 && inferredCount <= 500) {
      const approxFromPack = safePrice / packSize;
      const errPack = Math.abs(approxFromPack - unitPriceHint) / unitPriceHint;
      const errInferred = Math.abs(safePrice / inferredCount - unitPriceHint) / unitPriceHint;
      if (errPack > 0.15 && errInferred <= 0.05) {
        packSize = inferredCount;
      }
    }
  }

  // 발주 수량을 충족하는 최소 쿠팡 구매 수량(팩)
  const packQty = Math.max(1, Math.ceil(safeOrderQty / packSize));
  const totalUnits = packSize * packQty;
  const productSubtotal = safePrice * packQty;
  // 배송비는 주문 총액에 합산 후 총 낱개 수량으로 분담
  const totalOrderCost = productSubtotal + safeShipping;
  const productUnitPrice = totalUnits > 0 ? Math.round(productSubtotal / totalUnits) : safePrice;
  const shippingPerUnit = totalUnits > 0 ? Math.round(safeShipping / totalUnits) : 0;
  const effectiveUnitCost = totalUnits > 0 ? Math.round(totalOrderCost / totalUnits) : safePrice;

  const hasValidTargetCost = safeTargetCost > 0;
  const maxAllowedCost = hasValidTargetCost
    ? Math.floor(safeTargetCost * (1 + tolerancePct))
    : 0;
  const diffAmount = hasValidTargetCost ? effectiveUnitCost - safeTargetCost : 0;
  const diffPct = hasValidTargetCost
    ? Number((((effectiveUnitCost - safeTargetCost) / safeTargetCost) * 100).toFixed(1))
    : null;
  const withinBudget = hasValidTargetCost && safePrice > 0 && effectiveUnitCost <= maxAllowedCost;

  return {
    title: String(title).trim(),
    url: String(url).trim(),
    imageUrl: String(imageUrl || '').trim(),
    isRocket: Boolean(isRocket),
    packPrice: safePrice,
    shippingFee: safeShipping,
    packSize,
    packQty,
    totalUnits,
    productSubtotal,
    totalOrderCost,
    productUnitPrice,
    shippingPerUnit,
    effectiveUnitCost, // 배송비 포함 최종 실입고가 (개당)
    targetCost: safeTargetCost,
    maxAllowedCost,
    diffAmount,
    diffPct,
    withinBudget,
  };
}

/**
 * 후보 목록을 실입고가(배송비 포함 개당 단가) 오름차순으로 정렬하고
 * 자동 담기(AUTO_READY) vs 사장님 결재 필요(APPROVAL_REQUIRED) 판정
 */
function rankAndDecideCandidates(rawCandidates, options = {}) {
  const {
    productName = '',
    orderQty = 1,
    targetCost = 0,
    tolerancePct = DEFAULT_TOLERANCE_PCT,
    fallbackPackSize = 1,
    maxTop = 5,
  } = options;

  let filteredRaw = (rawCandidates || []).filter((c) => c && parseKrwNumber(c.price) > 0 && c.url);

  // 상품명이 주어지면 다른 브랜드/무관한 상품 오매칭 필터링 (저장된 즐겨찾기 링크는 항상 통과)
  if (productName) {
    const withRel = filteredRaw.map((c) => ({
      ...c,
      _rel: c.isSavedLink
        ? { matched: true, primaryMatched: true, score: 1 }
        : calculateProductRelevance(productName, c.title),
    }));
    const strictMatched = withRel.filter((c) => c._rel.matched);
    if (strictMatched.length > 0) {
      filteredRaw = strictMatched;
    } else {
      // 엄격 매칭이 0건이면 아예 다른 상품 자동 담기 방지를 위해 primaryMatched만 남기거나 빈 배열 반환
      filteredRaw = withRel.filter((c) => c._rel.primaryMatched);
    }
  }

  const evaluated = filteredRaw.map((c) =>
      evaluateCandidate({
        ...c,
        orderQty,
        targetCost,
        tolerancePct,
        fallbackPackSize,
      })
    );

  // 실입고가 최저 순 -> 동가면 로켓배송 우선 -> 배송비 적은 순
  evaluated.sort((a, b) => {
    if (a.effectiveUnitCost !== b.effectiveUnitCost) {
      return a.effectiveUnitCost - b.effectiveUnitCost;
    }
    if (a.isRocket !== b.isRocket) {
      return a.isRocket ? -1 : 1;
    }
    return a.shippingFee - b.shippingFee;
  });

  const topCandidates = evaluated.slice(0, maxTop);
  const best = topCandidates[0] || null;
  const safeTargetCost = Number.isFinite(Number(targetCost)) ? Math.round(Number(targetCost)) : 0;
  const maxAllowedCost =
    safeTargetCost > 0 ? Math.floor(safeTargetCost * (1 + tolerancePct)) : 0;

  if (!best) {
    return {
      decision: 'NOT_FOUND',
      reason: 'NO_CANDIDATES',
      targetCost: safeTargetCost,
      tolerancePct,
      maxAllowedCost,
      best: null,
      candidates: [],
    };
  }

  if (safeTargetCost <= 0) {
    return {
      decision: 'APPROVAL_REQUIRED',
      reason: 'UNREGISTERED_COST',
      targetCost: safeTargetCost,
      tolerancePct,
      maxAllowedCost: 0,
      best,
      candidates: topCandidates,
    };
  }

  if (best.withinBudget) {
    return {
      decision: 'AUTO_READY',
      reason: 'WITHIN_BUDGET',
      targetCost: safeTargetCost,
      tolerancePct,
      maxAllowedCost,
      best,
      candidates: topCandidates,
    };
  }

  return {
    decision: 'APPROVAL_REQUIRED',
    reason: 'PRICE_EXCEEDED',
    targetCost: safeTargetCost,
    tolerancePct,
    maxAllowedCost,
    best,
    candidates: topCandidates,
  };
}

/**
 * 상세페이지의 "배송비 포함됨" 표시 가격과 "배송비 N,NNN원"을 정합성 있게 분리
 * 예: 상단 8,940원 (배송비 포함됨) + 배송비 3,500원 -> { packPrice: 5440, shippingFee: 3500 }
 * 예: 옵션가 5,440원 + 배송비 3,500원 (배송비 별도) -> { packPrice: 5440, shippingFee: 3500 }
 */
function reconcileDetailPriceAndShipping({
  headlinePrice = 0,
  optionPrice = 0,
  shippingFee = 0,
  priceIncludesShipping = false,
  searchFallbackShippingFee = 0,
  isExplicitFreeShipping = false,
}) {
  const safeHeadline = parseKrwNumber(headlinePrice);
  const safeOption = parseKrwNumber(optionPrice);
  let safeShipping = parseKrwNumber(shippingFee);

  // 상세페이지에서 배송비를 못 잡았고 명시적 무료배송도 아니면 검색 카드에서 본 배송비 유지
  if (safeShipping === 0 && !isExplicitFreeShipping && searchFallbackShippingFee > 0) {
    safeShipping = parseKrwNumber(searchFallbackShippingFee);
  }

  // Case 1 (양방향): 두 가격(상단가·옵션가) 중 작은 값 + 배송비 === 큰 값 (예: 5,440 + 3,500 === 8,940)
  if (safeOption > 0 && safeShipping > 0 && safeHeadline > 0) {
    const smaller = Math.min(safeOption, safeHeadline);
    const larger = Math.max(safeOption, safeHeadline);
    if (smaller + safeShipping === larger) {
      return { packPrice: smaller, shippingFee: safeShipping };
    }
  }

  // Case 2: 상단 가격이 "배송비 포함됨"이고 배송비가 별도 파악됨 -> 순수 팩 가격 = 상단가 - 배송비
  if (priceIncludesShipping && safeHeadline > safeShipping && safeShipping > 0) {
    return { packPrice: safeHeadline - safeShipping, shippingFee: safeShipping };
  }

  // Case 3: 상단 가격만 "배송비 포함됨"이고 배송비 금액을 못 읽은 경우 -> 상단가 그대로, 배송비 0 (이중 합산 방지)
  if (priceIncludesShipping && safeHeadline > 0 && safeShipping === 0) {
    return { packPrice: safeHeadline, shippingFee: 0 };
  }

  // Case 4: 일반(배송비 별도)
  const chosenPackPrice = safeOption > 0 ? safeOption : safeHeadline;
  return { packPrice: chosenPackPrice, shippingFee: safeShipping };
}

module.exports = {
  DEFAULT_TOLERANCE_PCT,
  normalizeKoreanVariants,
  cleanCoupangSearchQuery,
  calculateProductRelevance,
  parseKrwNumber,
  parseShippingFee,
  parseUnitPriceHint,
  extractPackCountFromText,
  reconcileDetailPriceAndShipping,
  evaluateCandidate,
  rankAndDecideCandidates,
};
