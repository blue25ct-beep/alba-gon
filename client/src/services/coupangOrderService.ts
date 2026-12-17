import { CoupangCandidate, CoupangCheckResponse } from '../types';

const BOT_BASE = 'http://localhost:3001';

export const coupangOrderService = {
  buildSearchUrl(productName: string): string {
    const cleaned = productName
      .replace(/^\[?\s*(CP|쿠팡)\s*\]\s*/i, '')
      .replace(/\[?\s*(CP|쿠팡)\s*\]/gi, '')
      .trim();
    return `https://www.coupang.com/np/search?q=${encodeURIComponent(cleaned)}`;
  },

  async checkAndCart(params: {
    barcode: string;
    productName: string;
    targetCost: number;
    orderQty: number;
    minOrderQty: number;
    savedCoupangUrl?: string;
    tolerancePct?: number;
  }): Promise<CoupangCheckResponse> {
    try {
      const ping = await fetch(`${BOT_BASE}/api/health`, { method: 'GET' });
      if (!ping.ok) {
        return {
          ok: false,
          status: 'BOT_OFFLINE',
          message: 'PC 자동발주 봇이 실행 중이 아닙니다. [필수]자동발주봇_실행기.bat을 먼저 켜주세요.',
          searchUrl: this.buildSearchUrl(params.productName),
        };
      }
    } catch {
      return {
        ok: false,
        status: 'BOT_OFFLINE',
        message: 'PC 자동발주 봇(localhost:3001)에 연결할 수 없습니다. 봇을 먼저 켜거나 쿠팡 링크를 직접 열어주세요.',
        searchUrl: this.buildSearchUrl(params.productName),
      };
    }

    const res = await fetch(`${BOT_BASE}/api/coupang/check-and-cart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...params,
        tolerancePct: params.tolerancePct ?? 0.03,
        autoAddIfWithinBudget: true,
      }),
    });

    const data = await res.json();
    return data as CoupangCheckResponse;
  },

  async approveAndCart(params: {
    barcode: string;
    productName: string;
    prevCost: number;
    newCost: number;
    updateCost: boolean;
    candidate: CoupangCandidate;
    packQty?: number;
  }): Promise<{ ok: boolean; status: string; message: string; cartUrl?: string; updatedCost?: number }> {
    const res = await fetch(`${BOT_BASE}/api/coupang/approve-cart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return res.json();
  },

  async openLoginWindow(): Promise<{ ok: boolean; message: string }> {
    try {
      const res = await fetch(`${BOT_BASE}/api/coupang/open-login`, { method: 'POST' });
      return res.json();
    } catch {
      return { ok: false, message: 'PC 자동발주 봇이 실행 중이 아닙니다.' };
    }
  },
};
