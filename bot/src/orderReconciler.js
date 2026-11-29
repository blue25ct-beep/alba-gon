/**
 * 발주 완료 직후 자동발주 요청 리스트 vs 실제 도매 사이트(유앤미 상온·저온 / 생필체인 주류)
 * 장바구니·발주 내역을 교차 비교하여 누락 및 수량 불일치를 감지하고 디스코드 리포트를 생성합니다.
 */

function normalizeBarcode(bc) {
  return String(bc || '').replace(/[^0-9A-Za-z_]/g, '').trim();
}

/**
 * @param {Array<{barcode: string, productName?: string, expectedQty: number, unitLabel?: string, subDetail?: string}>} requestedItems
 * @param {Array<{barcode: string, name?: string, qty: number}>} actualSiteItems
 * @param {{ unitLabel?: string }} options
 */
function reconcileOrders(requestedItems = [], actualSiteItems = [], options = {}) {
  const defaultUnit = options.unitLabel || '개';

  // 실제 사이트 목록을 바코드별 수량 합산 맵으로 구성
  const actualMap = new Map();
  for (const act of actualSiteItems) {
    const bc = normalizeBarcode(act.barcode);
    if (!bc) continue;
    const prev = actualMap.get(bc);
    const qty = Number(act.qty) || 0;
    if (prev) {
      prev.qty += qty;
      if (!prev.name && act.name) prev.name = act.name;
    } else {
      actualMap.set(bc, {
        barcode: bc,
        name: act.name || '',
        qty,
      });
    }
  }

  // 요청 목록도 동일 바코드 중복 시 합산
  const reqMap = new Map();
  for (const req of requestedItems) {
    const bc = normalizeBarcode(req.barcode);
    if (!bc) continue;
    const expectedQty = Number(req.expectedQty) || 0;
    if (expectedQty <= 0) continue;
    const prev = reqMap.get(bc);
    if (prev) {
      prev.expectedQty += expectedQty;
    } else {
      reqMap.set(bc, {
        barcode: bc,
        productName: req.productName || bc,
        expectedQty,
        unitLabel: req.unitLabel || defaultUnit,
        subDetail: req.subDetail || '',
      });
    }
  }

  const matched = [];
  const missing = [];
  const qtyMismatch = [];

  for (const req of reqMap.values()) {
    const act = actualMap.get(req.barcode);
    if (!act || act.qty <= 0) {
      missing.push({
        barcode: req.barcode,
        productName: req.productName,
        expectedQty: req.expectedQty,
        actualQty: 0,
        unitLabel: req.unitLabel,
        subDetail: req.subDetail,
      });
    } else if (act.qty < req.expectedQty) {
      // 실제 사이트에 요청 수량보다 적게 들어간 경우 (부분 누락)
      qtyMismatch.push({
        barcode: req.barcode,
        productName: req.productName,
        expectedQty: req.expectedQty,
        actualQty: act.qty,
        unitLabel: req.unitLabel,
        subDetail: req.subDetail,
      });
    } else if (act.qty > req.expectedQty) {
      // 기존에 장바구니에 담겨 있던 수량과 합산되었거나 더 많이 담긴 경우 -> 참고용 불일치(과다)로 분류
      qtyMismatch.push({
        barcode: req.barcode,
        productName: req.productName,
        expectedQty: req.expectedQty,
        actualQty: act.qty,
        unitLabel: req.unitLabel,
        subDetail: req.subDetail,
        isExcess: true,
      });
    } else {
      matched.push({
        barcode: req.barcode,
        productName: req.productName,
        expectedQty: req.expectedQty,
        actualQty: act.qty,
        unitLabel: req.unitLabel,
      });
    }
  }

  return {
    requestedCount: reqMap.size,
    actualTotalOnSite: actualMap.size,
    matchedCount: matched.length,
    missingCount: missing.length,
    qtyMismatchCount: qtyMismatch.length,
    matched,
    missing,
    qtyMismatch,
    verifiedAt: new Date().toISOString(),
  };
}

function formatKstDateTime(date = new Date()) {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const yyyy = kst.getUTCFullYear();
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const min = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

const SEARCH_SPLIT_KEYWORDS = [
  '바닐라라떼', '아메리카노', '삼각김밥', '카페라떼', '연유라떼', '디카페인',
  '롤케이크', '카스테라', '샌드위치', '스파게티', '스파클링', '요구르트',
  '크라비아', '닭가슴살', '포자만두', '고향만두', '얼음컵', '각얼음',
  '컵피자', '비빔밥', '볶음밥', '왕교자', '찐만두', '핫도그',
  '후랑크', '프랑크', '요거트', '드링킹', '프로틴', '시리얼',
  '장조림', '에이드', '치킨', '피자', '만두', '푸딩',
  '주스', '우유', '두유', '치즈', '쿠키', '케익', '참치', '면봉', '케찹', '음료',
];

const SEARCH_SPLIT_REGEX = new RegExp(`([가-힣])(${SEARCH_SPLIT_KEYWORDS.join('|')})`, 'g');

/**
 * 디스코드 한글 검색 최적화용 상품명 띄어쓰기 정규화 (원본 DB/발주 데이터는 변경하지 않음)
 * 예: "남양)초코에몽190ml" -> "남양 초코에몽 190ml"
 * 예: "삼립]시그니처카스테라125g(D+1)" -> "삼립 시그니처 카스테라 125g (D+1)"
 */
function formatSearchableProductName(rawName) {
  let s = String(rawName || '').trim();
  if (!s) return '';

  // 1) 앞에 붙는 특수 기호($, *) 제거 및 구분자 정리 (괄호 쌍 '(1+1)', '(D+1)', '(냉동)' 등은 유지)
  s = s.replace(/[$*]/g, '');
  // 정상 괄호 쌍 '(...)'을 임시 토큰으로 보호
  const parenTokens = [];
  s = s.replace(/\([^()]+\)/g, (m) => {
    const idx = parenTokens.length;
    parenTokens.push(m);
    return ` __P${idx}__ `;
  });
  // 남은 ']'와 제조사 구분용 단독 ')'만 공백으로 치환
  s = s.replace(/[)\]]/g, ' ');
  // 보호해둔 정상 괄호 쌍 복원
  s = s.replace(/__P(\d+)__/g, (_, i) => parenTokens[Number(i)]);

  // 2) 한글 뒤에 바로 붙은 숫자+단위(190ml, 125g, 1KG, 2구, 2입 등) 분리
  s = s.replace(/([가-힣])(\d+(?:\.\d+)?(?:ml|mL|ML|g|G|kg|KG|L|l|개|입|구|EA|ea|팩|병|캔|컵|봉))/g, '$1 $2');

  // 3) 한글 뒤에 붙은 대표 품목 키워드 경계 띄어쓰기 (1회 패스로 중복 분리 방지)
  s = s.replace(SEARCH_SPLIT_REGEX, '$1 $2');

  return s.replace(/\s{2,}/g, ' ').trim();
}

/**
 * 디스코드 2000자 제한 대응 — 줄 단위로 안전하게 분할
 */
function splitDiscordMessage(text, maxLen = 1850) {
  const str = String(text || '').trim();
  if (!str) return [];
  if (str.length <= maxLen) return [str];

  const lines = str.split('\n');
  const chunks = [];
  let current = '';

  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > maxLen) {
      if (current) chunks.push(current);
      if (line.length > maxLen) {
        for (let i = 0; i < line.length; i += maxLen) {
          chunks.push(line.slice(i, i + maxLen));
        }
        current = '';
      } else {
        current = line;
      }
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);

  if (chunks.length > 1) {
    return chunks.map((c, idx) => `${c}\n*(${idx + 1}/${chunks.length})*`);
  }
  return chunks;
}

/**
 * 디스코드 알바곤 봇 전송용 교차검증 리포트 포매팅 (전체 확정 품목 명세 포함, 분할은 sendDiscord가 전담)
 */
function formatReconcileDiscordReport(vendorLabel, result) {
  if (!result || result.requestedCount === 0) return '';

  const nowStr = formatKstDateTime();
  const hasIssues = result.missingCount > 0 || result.qtyMismatchCount > 0;
  const lines = [];

  if (!hasIssues) {
    lines.push(`✅ **[발주 완료 · 교차검증 100% 일치]** ${vendorLabel} — ${nowStr}`);
    lines.push(`• 요청 **${result.requestedCount}건** ➔ 실제 사이트 반영 **${result.matchedCount}건** 확인 완료 (누락 0건)`);
  } else {
    lines.push(`🚨 **[발주 완료 · 교차검증 누락/불일치]** ${vendorLabel} — ${nowStr}`);
    lines.push(
      `• 요청 **${result.requestedCount}건** 중 일치 **${result.matchedCount}건** / ❌ 누락 **${result.missingCount}건** / ⚠️ 수량불일치 **${result.qtyMismatchCount}건**`
    );
  }

  if (Array.isArray(result.matched) && result.matched.length > 0) {
    lines.push(`\n📦 **발주 확정 품목 (${result.matched.length}건)**`);
    result.matched.forEach((it, idx) => {
      const displayName = formatSearchableProductName(it.productName);
      lines.push(`${idx + 1}. ${displayName} — **${it.actualQty}${it.unitLabel}**`);
    });
  }

  if (result.missing.length > 0) {
    lines.push(`\n❌ **누락 품목 (${result.missing.length}건)** — 실제 사이트에서 확인되지 않음:`);
    result.missing.forEach((it, idx) => {
      const displayName = formatSearchableProductName(it.productName);
      const sub = it.subDetail ? ` (${it.subDetail})` : '';
      lines.push(`${idx + 1}. ${displayName} (\`${it.barcode}\`) — 요청 **${it.expectedQty}${it.unitLabel}**${sub}`);
    });
  }

  if (result.qtyMismatch.length > 0) {
    lines.push(`\n⚠️ **수량 불일치 (${result.qtyMismatch.length}건)**:`);
    result.qtyMismatch.forEach((it, idx) => {
      const displayName = formatSearchableProductName(it.productName);
      const sub = it.subDetail ? ` (${it.subDetail})` : '';
      const note = it.isExcess ? ' *(기존 장바구니 합산 가능)*' : '';
      lines.push(
        `${idx + 1}. ${displayName} (\`${it.barcode}\`) — 요청 **${it.expectedQty}${it.unitLabel}**${sub} ➔ 실제 **${it.actualQty}${it.unitLabel}**${note}`
      );
    });
  }

  return lines.join('\n');
}

module.exports = {
  reconcileOrders,
  formatReconcileDiscordReport,
  formatSearchableProductName,
  formatKstDateTime,
  splitDiscordMessage,
};
