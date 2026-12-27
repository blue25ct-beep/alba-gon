/**
 * 구글 Firebase Realtime Database (싱가포르 리전) 영구 클라우드 동기화 헬퍼
 * - 공용 MQTT 브로커(broker.emqx.io)의 용량 제한(4KB)·재시작 유실을 원천 해결
 * - 별도 SDK 없이 표준 fetch HTTPS REST API로 동작 (모바일 좀비 소켓/용량 탈락 없음)
 */

export const FIREBASE_DB_URL =
  'https://convi-30ed4-default-rtdb.asia-southeast1.firebasedatabase.app';

const DEFAULT_TIMEOUT_MS = 8000;

function buildStoreNodeUrl(storeId: string, node?: string): string {
  const safeStore = encodeURIComponent(String(storeId || '1060').trim());
  const base = `${FIREBASE_DB_URL}/stores/store_${safeStore}`;
  return node ? `${base}/${node}.json` : `${base}.json`;
}

export async function firebasePut<T>(
  storeId: string,
  node: string,
  data: T,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<boolean> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(buildStoreNodeUrl(storeId, node), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: controller?.signal,
    });
    return res.ok;
  } catch (err) {
    console.warn(`[FirebaseSync] PUT ${node} 실패:`, err);
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function firebaseGet<T>(
  storeId: string,
  node?: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<T | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(buildStoreNodeUrl(storeId, node), {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json === null || json === undefined ? null : (json as T);
  } catch (err) {
    console.warn(`[FirebaseSync] GET ${node || 'root'} 실패:`, err);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
