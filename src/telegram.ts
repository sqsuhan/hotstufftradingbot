/**
 * Minimal Telegram notifier via Bot API.
 * Disabled when TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is missing.
 */
const TELEGRAM_TIMEOUT_MS = 8_000;

export class TelegramNotifier {
  private token: string | undefined;
  private chatId: string | undefined;
  private enabled: boolean;

  constructor(token?: string, chatId?: string) {
    this.token = token?.trim() || undefined;
    this.chatId = chatId?.trim() || undefined;
    this.enabled = Boolean(this.token && this.chatId);

    if (!this.enabled) {
      console.log('Telegram notifications disabled (set TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID to enable).');
    } else {
      console.log('Telegram notifications enabled.');
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public async send(message: string): Promise<void> {
    if (!this.enabled || !this.token || !this.chatId) return;

    const url = `https://api.telegram.org/bot${this.token}/sendMessage`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: this.chatId,
          text: message,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
      });

      if (!res.ok) {
        const body = await res.text();
        console.error('Telegram send failed:', res.status, body);
      }
    } catch (err) {
      console.error('Telegram send error:', err);
    }
  }
}
