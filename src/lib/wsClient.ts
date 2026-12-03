import { Capacitor } from '@capacitor/core';

type MessageHandler = (msg: Record<string, unknown>) => void;

const DEFAULT_REMOTE_WS = 'wss://ais-pre-bxfrkmpcab7xfo5hpr5c2k-379890266438.asia-east1.run.app/ws';

function resolveWsUrl(): string {
  const overrideUrl = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_WS_SERVER_URL;
  if (overrideUrl) return overrideUrl;
  if (Capacitor.isNativePlatform()) {
    return DEFAULT_REMOTE_WS;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

class TacticalWsClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<MessageHandler>();
  private pendingAuth: Record<string, unknown> | null = null;
  private activeLobbyJoin: Record<string, unknown> | null = null;
  private outboundQueue: Record<string, unknown>[] = [];
  private reconnectTimer: number | null = null;

  public connect(authPayload?: Record<string, unknown>) {
    if (authPayload) {
      this.pendingAuth = { type: 'auth:hello', ...authPayload };
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      if (this.ws.readyState === WebSocket.OPEN && this.pendingAuth) {
        this.ws.send(JSON.stringify(this.pendingAuth));
      }
      return;
    }

    const socket = new WebSocket(resolveWsUrl());
    this.ws = socket;

    socket.onopen = () => {
      if (this.pendingAuth) {
        socket.send(JSON.stringify(this.pendingAuth));
      }
      if (this.activeLobbyJoin) {
        socket.send(JSON.stringify(this.activeLobbyJoin));
      }
      while (this.outboundQueue.length > 0 && socket.readyState === WebSocket.OPEN) {
        const next = this.outboundQueue.shift();
        if (next) {
          socket.send(JSON.stringify(next));
        }
      }
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(String(event.data)) as Record<string, unknown>;
        for (const listener of this.listeners) {
          listener(data);
        }
      } catch {
        // Ignore malformed message
      }
    };

    socket.onclose = () => {
      if (this.ws === socket) {
        this.ws = null;
        if (this.pendingAuth && this.reconnectTimer === null) {
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
          }, 1500);
        }
      }
    };
  }

  public send(payload: Record<string, unknown>) {
    if (payload.type === 'lobby:join') {
      this.activeLobbyJoin = payload;
    } else if (payload.type === 'lobby:leave' || payload.type === 'battle:leave') {
      this.activeLobbyJoin = null;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else {
      this.outboundQueue.push(payload);
      if (this.outboundQueue.length > 40) {
        this.outboundQueue.shift();
      }
      this.connect();
    }
  }

  public subscribe(handler: MessageHandler): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }
}

export const wsClient = new TacticalWsClient();
