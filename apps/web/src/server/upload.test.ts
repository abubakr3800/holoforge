import { expect, test } from 'vitest';
import { ApiClient, ApiError } from './api';

test('uploadText sends the raw file with the CSRF token and returns the answer as text', async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const fetcher = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response('0\nEOF\n', { status: 200 }); }) as unknown as typeof fetch;
  const file = new Blob(['AC1032']);
  const out = await new ApiClient('https://x.test/api/v1/', null, fetcher, 'csrf123').uploadText('/convert/dwg', file);
  expect(out).toBe('0\nEOF\n');
  expect(seen!.url).toBe('https://x.test/api/v1/convert/dwg');
  expect(seen!.init.body).toBe(file);
  expect((seen!.init.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf123');
  expect((seen!.init.headers as Record<string, string>)['Content-Type']).toBe('application/octet-stream');
});

test('uploadText turns an error answer into an ApiError with the server message', async () => {
  const fetcher = (async () => new Response(JSON.stringify({ code: 'conversion_failed', message: 'The converter could not read this DWG.' }), { status: 502 })) as unknown as typeof fetch;
  await expect(new ApiClient('https://x.test', null, fetcher).uploadText('/convert/dwg', new Blob(['x']))).rejects.toMatchObject({ status: 502, code: 'conversion_failed', message: 'The converter could not read this DWG.' });
  const down = (async () => { throw new TypeError('fail'); }) as unknown as typeof fetch;
  await expect(new ApiClient('https://x.test', null, down).uploadText('/convert/dwg', new Blob(['x']))).rejects.toBeInstanceOf(ApiError);
});
