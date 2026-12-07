import { handleBootstrap } from '../../server/apiHandlers.js';

export default async function handler(request: Request): Promise<Response> {
  let body: unknown = undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    try {
      body = await request.json();
    } catch {
      body = undefined;
    }
  }

  let statusCode = 200;
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
  });
  let responseBody: string | null = null;

  const mockReq = {
    method: request.method,
    url: request.url,
    headers: Object.fromEntries(request.headers.entries()),
    body,
  };

  const mockRes = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    setHeader(name: string, value: string) {
      headers.set(name, value);
      return this;
    },
    json(data: unknown) {
      responseBody = JSON.stringify(data);
      return this;
    },
    send(data: unknown) {
      responseBody = typeof data === 'string' ? data : JSON.stringify(data);
      return this;
    },
    end(data?: string) {
      if (data !== undefined) responseBody = data;
      return this;
    },
  };

  await handleBootstrap(mockReq as never, mockRes as never);

  return new Response(responseBody ?? JSON.stringify({ ok: true }), {
    status: statusCode,
    headers,
  });
}
