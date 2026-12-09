// Messages to the operator through a Telegram bot of their own. The bot token
// and the chat id belong to the private settings (.local/), never to the
// repository, and the bot only ever writes to that one chat.

export interface Messenger {
  /** Sends one message written in Telegram's HTML subset. */
  send(html: string): Promise<void>;
}

export class TelegramBot implements Messenger {
  private readonly token: string;
  private readonly chatId: string;
  private readonly base: string;

  constructor(token: string, chatId: string, base = 'https://api.telegram.org') {
    this.token = token;
    this.chatId = chatId;
    this.base = base;
  }

  async send(html: string): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(`${this.base}/bot${this.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: this.chatId, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true } }),
      });
      const reply = (await response.json().catch(() => ({}))) as { ok?: boolean; description?: string; parameters?: { retry_after?: number } };
      if (response.status === 429 && attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, (reply.parameters?.retry_after ?? 1) * 1000));
        continue;
      }
      // The request URL holds the token, so an error only carries the status and Telegram's description.
      if (!response.ok || !reply.ok) throw new Error(`Telegram sendMessage: ${response.status} ${reply.description ?? ''}`.trim());
      return;
    }
  }
}
