import type { IncomingMessage, ServerResponse } from 'node:http';

export interface UnifiedRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, unknown>;
}

export interface UnifiedResponse extends ServerResponse {
  status?: (code: number) => UnifiedResponse;
  json?: (payload: unknown) => void;
}

const DEFAULT_MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB safe cap for Vercel & Express

export function sendJson(res: UnifiedResponse, statusCode: number, payload: unknown): void {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    const target = res.status(statusCode);
    if (typeof target.json === 'function') {
      target.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export function getQueryParam(req: UnifiedRequest, key: string): string {
  if (req.query && typeof req.query === 'object' && key in req.query) {
    const val = req.query[key];
    if (Array.isArray(val)) return typeof val[0] === 'string' ? val[0] : '';
    return typeof val === 'string' ? val : '';
  }
  const rawUrl = req.url || '';
  const qIndex = rawUrl.indexOf('?');
  if (qIndex === -1) return '';
  const params = new URLSearchParams(rawUrl.slice(qIndex + 1));
  return params.get(key) || '';
}

export async function readJsonBody<T = Record<string, unknown>>(
  req: UnifiedRequest,
  maxBytes = DEFAULT_MAX_BODY_BYTES
): Promise<T> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
        throw new HttpError(413, 'İstek boyutu izin verilen sınırı aşıyor.');
      }
      return (req.body.trim() ? JSON.parse(req.body) : {}) as T;
    }
    return req.body as T;
  }

  return new Promise<T>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        req.destroy();
        reject(new HttpError(413, 'İstek boyutu izin verilen sınırı aşıyor.'));
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) {
          resolve({} as T);
          return;
        }
        resolve(JSON.parse(raw) as T);
      } catch {
        reject(new HttpError(400, 'Geçersiz JSON istek gövdesi.'));
      }
    });

    req.on('error', (err) => {
      reject(new HttpError(400, err.message || 'İstek gövdesi okunamadı.'));
    });
  });
}

export function getBearerToken(req: UnifiedRequest): string | null {
  const raw = req.headers.authorization;
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export class HttpError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
  }
}

export function handleApiError(res: UnifiedResponse, err: unknown, fallbackMessage: string): void {
  if (err instanceof HttpError) {
    sendJson(res, err.statusCode, { error: err.message });
    return;
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  if (
    message.includes('TURSO_DATABASE_URL') ||
    message.includes('Turso veritabanı')
  ) {
    sendJson(res, 503, { error: message });
    return;
  }
  console.error('[API Error]', err);
  sendJson(res, 500, { error: message || fallbackMessage });
}
