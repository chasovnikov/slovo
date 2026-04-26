/**
 * WebSocket client — manages the single persistent connection to the server.
 * Reconnects automatically on disconnect. Handles ping/pong keepalive.
 * Step 3: skeleton with event emitter. Signal encryption wired in Step 5.
 */
import { getAccessToken, getRefreshToken, saveTokens, apiFetch } from './api';

const WS_URL = (process.env['EXPO_PUBLIC_API_URL'] ?? 'http://localhost:3000/api/v1')
  .replace(/^http/, 'ws');

type MessageHandler = (msg: Record<string, unknown>) => void;

class WsManager {
  private ws: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private handlers = new Set<MessageHandler>();
  private reconnectDelay = 1000;
  private connected = false;

  on(handler: MessageHandler) {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  async connect(): Promise<void> {
    if (this.ws?.readyState === WebSocket.OPEN) return;

    const token = await getAccessToken();
    if (!token) return;

    const url = `${WS_URL}/ws?token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.reconnectDelay = 1000;
      this.startPing();
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as Record<string, unknown>;
        for (const h of this.handlers) h(msg);
      } catch {}
    };

    ws.onclose = () => {
      this.connected = false;
      this.stopPing();
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  disconnect(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.stopPing();
    this.ws?.close();
    this.ws = null;
    this.connected = false;
  }

  send(msg: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  private startPing() {
    this.pingTimer = setInterval(() => {
      this.send({ type: 'ping' });
    }, 30_000);
  }

  private stopPing() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30_000);
      await this.connect();
    }, this.reconnectDelay);
  }
}

export const wsManager = new WsManager();
