import { getSeasonTransitionAlerts } from '../utils/seasonCalendar';
import { sendDiscordChunked } from '../utils/discordFormat';

const SENT_ALERTS_STORAGE_KEY = 'albagom_season_alerts_sent_v1';

function readSentAlertKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(SENT_ALERTS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return new Set(parsed.map(String));
  } catch {}
  return new Set();
}

function markAlertKeySent(alertKey: string): void {
  try {
    const sent = readSentAlertKeys();
    sent.add(alertKey);
    // 최근 120건만 유지하여 스토리지 비대화 방지
    const trimmed = Array.from(sent).slice(-120);
    localStorage.setItem(SENT_ALERTS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {}
}

/**
 * 로컬 봇이 실행 중이면 디스크(season_alerts_sent.json)에 alertKey 선점 요청
 * - 이미 봇이 보냈으면 false 반환 (중복 발송 원천 차단)
 * - 봇이 미실행(원격 접속 등)이면 true 반환하여 브라우저가 직접 발송
 */
async function claimAlertKeyOnBot(alertKey: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch('http://localhost:3001/api/season-alert-claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alertKey }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return true;
    const data = await res.json();
    return Boolean(data && data.claimed);
  } catch {
    return true;
  }
}

/**
 * 발주 패턴 변경 사전 예고 / 당일 전환 / 2028년 이후 공휴일 달력 만료 경고를
 * 중복 없이 디스코드로 자동 발송
 */
export async function checkAndNotifySeasonAlerts(webhookUrl: string | undefined): Promise<void> {
  const url = String(webhookUrl || '').trim();
  if (!url) return;

  const alerts = getSeasonTransitionAlerts();
  if (alerts.length === 0) return;

  const sent = readSentAlertKeys();
  for (const alert of alerts) {
    if (sent.has(alert.alertKey)) continue;
    const shouldSend = await claimAlertKeyOnBot(alert.alertKey);
    markAlertKeySent(alert.alertKey);
    if (shouldSend) {
      sendDiscordChunked(url, alert.message);
    }
  }
}
