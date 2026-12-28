import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type { TestStep } from '@aio-testing/shared';

export interface WSRecorderCallbacks {
  onDomEvent: (step: Omit<TestStep, 'testCaseId' | 'stepOrder'>) => void;
  onStatusChange?: (isRecording: boolean) => void;
  onClientCountChange?: (count: number) => void;
}

/**
 * Dedicated local WebSocket bridge (127.0.0.1:8765) for Chrome Extension (F-08).
 * Secured with origin checks and an optional pairing session token.
 */
export class ExtensionWSServer {
  private wss: WebSocketServer;
  private clients = new Set<WebSocket>();
  public readonly sessionToken: string;
  public isRecording = false;
  public sessionId: string | null = null;
  public readonly port: number;

  constructor(port: number, callbacks: WSRecorderCallbacks) {
    this.port = port;
    this.sessionToken = crypto.randomBytes(16).toString('hex');
    this.wss = new WebSocketServer({ host: '127.0.0.1', port });

    this.wss.on('connection', (socket, req) => {
      const origin = req.headers.origin || '';
      const allowed =
        !origin ||
        origin.startsWith('chrome-extension://') ||
        origin.startsWith('http://localhost') ||
        origin.startsWith('http://127.0.0.1');
      if (!allowed) {
        socket.close(1008, 'Origin rejected');
        return;
      }

      // Enforce pairing token when EXT_WS_REQUIRE_TOKEN=true (or whenever a token is supplied)
      const requireToken = process.env.EXT_WS_REQUIRE_TOKEN === 'true';
      const urlObj = new URL(req.url || '/', `http://127.0.0.1:${port}`);
      const token = urlObj.searchParams.get('token');
      if ((requireToken && !token) || (token !== null && token !== this.sessionToken)) {
        socket.close(1008, 'Invalid or missing session token');
        return;
      }

      this.clients.add(socket);
      callbacks.onClientCountChange?.(this.clients.size);

      socket.on('message', (raw) => {
        try {
          const msg = JSON.parse(String(raw)) as { type?: string; payload?: Record<string, unknown> };
          if (msg.type === 'PING') {
            socket.send(JSON.stringify({ type: 'PONG', ts: Date.now() }));
          } else if (msg.type === 'STATUS_QUERY') {
            socket.send(
              JSON.stringify({
                type: 'RECORDING_STATUS',
                isRecording: this.isRecording,
                sessionId: this.sessionId
              })
            );
          } else if (msg.type === 'STOP_RECORDING') {
            this.stopRecording();
            callbacks.onStatusChange?.(false);
          } else if (msg.type === 'DOM_EVENT' && msg.payload) {
            callbacks.onDomEvent({
              id: `ext_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: (msg.payload.type as TestStep['type']) || 'click',
              selector: typeof msg.payload.selector === 'string' ? msg.payload.selector : undefined,
              value: typeof msg.payload.value === 'string' ? msg.payload.value : undefined,
              url: typeof msg.payload.url === 'string' ? msg.payload.url : undefined,
              target: msg.payload.target as TestStep['target']
            });
          }
        } catch {
          // Ignore invalid JSON frames
        }
      });

      socket.on('close', () => {
        this.clients.delete(socket);
        callbacks.onClientCountChange?.(this.clients.size);
      });
    });

    this.wss.on('error', (err) => {
      console.warn(`[ExtensionWS] Port ${port} warning:`, err.message);
    });
  }

  public getClientCount(): number {
    return this.clients.size;
  }

  public startRecording(sessionId: string): void {
    this.isRecording = true;
    this.sessionId = sessionId;
    this.broadcast({
      channel: 'AIO_RECORDER_CONTROL',
      action: 'START_RECORDING',
      sessionId
    });
  }

  public stopRecording(): void {
    this.isRecording = false;
    this.sessionId = null;
    this.broadcast({
      channel: 'AIO_RECORDER_CONTROL',
      action: 'STOP_RECORDING'
    });
  }

  private broadcast(data: unknown): void {
    const str = JSON.stringify(data);
    for (const c of this.clients) {
      if (c.readyState === WebSocket.OPEN) {
        c.send(str);
      }
    }
  }
}
