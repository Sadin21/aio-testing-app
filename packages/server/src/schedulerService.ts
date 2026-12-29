import crypto from 'node:crypto';

export interface SuiteSchedule {
  id: string;
  projectId: string;
  name: string;
  testCaseIds: string[];
  intervalMinutes: number;
  enabled: boolean;
  notifyWebhookUrl?: string;
  lastRunAt?: number | null;
  lastStatus?: 'passed' | 'failed' | 'stopped' | null;
  nextRunAt?: number | null;
  createdAt: number;
}

export async function sendScheduleNotification(
  webhookUrl: string | undefined,
  title: string,
  status: string,
  count: number
): Promise<void> {
  if (!webhookUrl || !/^https?:\/\//i.test(webhookUrl)) return;
  const text = `[AIO Testing] ${title} — Status: ${status.toUpperCase()} (${count} TC)`;
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Compatible with Slack, Discord, and Teams incoming webhooks
      body: JSON.stringify({ text, content: text })
    });
  } catch {
    // Non-fatal notification failure
  }
}

export function verifyWebhookSecret(provided?: string | null): boolean {
  const expected = process.env.CI_WEBHOOK_SECRET || '';
  if (!expected) return true; // Open on localhost if secret is not configured
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export class SuiteScheduler {
  private timer: NodeJS.Timeout | null = null;
  private isTicking = false;

  constructor(
    private readonly getSchedules: () => SuiteSchedule[],
    private readonly onTrigger: (schedule: SuiteSchedule) => Promise<void>,
    private readonly tickMs = 30_000
  ) {}

  public start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.tickMs);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async tick(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      const now = Date.now();
      const schedules = this.getSchedules();
      for (const s of schedules) {
        if (!s.enabled || s.intervalMinutes <= 0) continue;
        const dueAt = s.nextRunAt ?? (s.lastRunAt ? s.lastRunAt + s.intervalMinutes * 60_000 : now);
        if (now >= dueAt) {
          await this.onTrigger(s);
        }
      }
    } finally {
      this.isTicking = false;
    }
  }
}
