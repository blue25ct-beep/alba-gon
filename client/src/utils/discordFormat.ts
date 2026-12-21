import { cleanWorkerProductName } from './productNameFormat';

export function formatKstDateTime(date: Date = new Date()): string {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  const yyyy = kst.getUTCFullYear();
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const min = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

export function getKstDateKey(date: Date = new Date()): string {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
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
 * 디스코드 한글 검색 최적화용 상품명 띄어쓰기 정규화 (원본 DB·발주 데이터는 변경하지 않음)
 * 예: "남양)초코에몽190ml" -> "남양 초코에몽 190ml"
 */
export function formatSearchableProductName(rawName: string): string {
  let s = cleanWorkerProductName(rawName);
  if (!s) return '';

  s = s.replace(/[$*]/g, '');
  const parenTokens: string[] = [];
  s = s.replace(/\([^()]+\)/g, (m) => {
    const idx = parenTokens.length;
    parenTokens.push(m);
    return ` __P${idx}__ `;
  });
  s = s.replace(/[)\]]/g, ' ');
  s = s.replace(/__P(\d+)__/g, (_, i) => parenTokens[Number(i)]);

  s = s.replace(
    /([가-힣])(\d+(?:\.\d+)?(?:ml|mL|ML|g|G|kg|KG|L|l|개|입|구|EA|ea|팩|병|캔|컵|봉))/g,
    '$1 $2'
  );
  s = s.replace(SEARCH_SPLIT_REGEX, '$1 $2');

  return s.replace(/\s{2,}/g, ' ').trim();
}

export function splitDiscordMessage(text: string, maxLen = 1850): string[] {
  const str = String(text || '').trim();
  if (!str) return [];
  if (str.length <= maxLen) return [str];

  const lines = str.split('\n');
  const chunks: string[] = [];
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

let clientDiscordQueue: Promise<void> = Promise.resolve();

export function sendDiscordChunked(webhookUrl: string | undefined, message: string): void {
  const url = String(webhookUrl || '').trim();
  if (!url || !message) return;
  const chunks = splitDiscordMessage(message, 1850);
  if (chunks.length === 0) return;

  clientDiscordQueue = clientDiscordQueue.then(async () => {
    for (let i = 0; i < chunks.length; i++) {
      try {
        await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content: chunks[i] }),
        });
      } catch (err) {
        console.error('Discord webhook error', err);
      }
      if (i < chunks.length - 1) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  });
}

export function isCoupangProductName(name: string): boolean {
  const s = String(name || '').trim();
  return /^CP\]/i.test(s) || s.includes('쿠팡]');
}

export function buildCoupangNotice(
  items: Array<{
    productName: string;
    orderQty?: number;
    finalOrderQty?: number;
    stockCount?: number;
    currentStock?: number;
    target?: number;
    targetStock?: number;
  }>
): string {
  const cpItems = items.filter((it) => {
    const qty = Number(it.orderQty ?? it.finalOrderQty ?? 0);
    return qty > 0 && isCoupangProductName(it.productName);
  });
  if (cpItems.length === 0) return '';

  const lines = [
    `🛒 **[쿠팡 별도 주문 필요]** (${cpItems.length}종) — ${formatKstDateTime()}`,
    ...cpItems.map((it, idx) => {
      const qty = Number(it.orderQty ?? it.finalOrderQty ?? 0);
      const cur = it.stockCount ?? it.currentStock;
      const tgt = it.target ?? it.targetStock;
      const numPart =
        cur !== undefined && tgt !== undefined
          ? `(${cur}, ${tgt} : **${qty}**)`
          : `— **${qty}개**`;
      return `${idx + 1}. ${formatSearchableProductName(it.productName)} ${numPart}`;
    }),
  ];
  return lines.join('\n');
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const parts = dataUrl.split(',');
    if (parts.length < 2) return null;
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bstr = atob(parts[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
  } catch {
    return null;
  }
}

export async function sendDiscordWithImages(
  webhookUrl: string | undefined,
  message: string,
  imageDataUrls: string[],
  filePrefix = 'warehouse'
): Promise<boolean> {
  const url = String(webhookUrl || '').trim();
  if (!url) return false;
  if (!imageDataUrls || imageDataUrls.length === 0) {
    sendDiscordChunked(url, message);
    return true;
  }
  try {
    const form = new FormData();
    form.append('payload_json', JSON.stringify({ content: message.slice(0, 1950) }));
    imageDataUrls.slice(0, 10).forEach((dataUrl, idx) => {
      const blob = dataUrlToBlob(dataUrl);
      if (blob) {
        form.append(`files[${idx}]`, blob, `${filePrefix}_${idx + 1}.jpg`);
      }
    });
    const res = await fetch(url, { method: 'POST', body: form });
    return res.ok;
  } catch (err) {
    console.error('Discord multipart webhook error', err);
    return false;
  }
}
