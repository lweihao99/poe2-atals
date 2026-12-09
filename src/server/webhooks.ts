import { ALLOWED_WEBHOOK_HOSTS } from '../shared/types.ts';
import type { PriceAlert } from '../shared/types.ts';

export function validateWebhookUrl(rawUrl: string): { valid: boolean; reason?: string; parsed?: URL } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Webhook 地址不能为空' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Webhook URL 格式无效' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: '出于安全要求，Webhook 仅支持 HTTPS 协议' };
  }

  const host = parsed.hostname.toLowerCase();
  const allowed = ALLOWED_WEBHOOK_HOSTS.some((h) => host === h || host.endsWith('.' + h));
  if (!allowed) {
    return {
      valid: false,
      reason: `仅允许推送至受信任的通知平台 (${ALLOWED_WEBHOOK_HOSTS.join(', ')})`,
    };
  }

  return { valid: true, parsed };
}

export async function dispatchWebhookNotification(
  webhookUrl: string,
  title: string,
  lines: string[]
): Promise<{ ok: boolean; error?: string }> {
  const check = validateWebhookUrl(webhookUrl);
  if (!check.valid || !check.parsed) {
    return { ok: false, error: check.reason ?? 'Webhook 地址不合法' };
  }

  const host = check.parsed.hostname.toLowerCase();
  const bodyText = `${title}\n${lines.join('\n')}`;

  // Format payload according to target webhook provider
  let payload: Record<string, unknown>;
  if (host.includes('discord')) {
    payload = { content: `**${title}**\n${lines.join('\n')}` };
  } else if (host.includes('feishu.cn')) {
    payload = { msg_type: 'text', content: { text: bodyText } };
  } else if (host.includes('dingtalk.com') || host.includes('weixin.qq.com')) {
    payload = { msgtype: 'text', text: { content: bodyText } };
  } else if (host.includes('ftqq.com')) {
    payload = { title, desp: lines.join('\n\n') };
  } else {
    // Slack / generic JSON
    payload = { text: bodyText };
  }

  try {
    const res = await fetch(check.parsed.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { ok: false, error: `目标平台返回 HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Webhook 网络请求失败',
    };
  }
}

export async function notifyTriggeredAlerts(
  webhookUrl: string,
  league: string,
  alerts: PriceAlert[]
): Promise<{ ok: boolean; error?: string }> {
  if (alerts.length === 0) return { ok: true };
  const lines = alerts.map((a) => {
    const dir = a.condition === 'below' ? '低于 ≤' : '高于 ≥';
    const cur = a.current_price !== null ? `${a.current_price} ${a.current_unit ?? a.unit}` : '未知';
    return `- [${a.item_name}] ${dir} ${a.target_price} ${a.unit} (当前: ${cur})${a.notes ? ` · ${a.notes}` : ''}`;
  });
  return dispatchWebhookNotification(
    webhookUrl,
    `PoE2 Market Atlas 预警触发 (${league} · ${alerts.length} 条)`,
    lines
  );
}
