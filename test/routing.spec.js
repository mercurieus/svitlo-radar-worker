import { SELF } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';

describe('homepage and API routing', () => {
  it('redirects the public homepage to Pages and preserves its query', async () => {
    for (const method of ['GET', 'HEAD']) {
      const response = await SELF.fetch('https://example.com/?debug=1', { method, redirect: 'manual' });
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe('https://svitlo-radar.pages.dev/?debug=1');
    }
  });

  it('keeps invalid and unknown API requests as JSON errors', async () => {
    for (const [path,status] of [['/api/schedule?group=13',400],['/api/missing',404]]) {
      const response=await SELF.fetch('https://example.com'+path);
      expect(response.status).toBe(status);
      expect(response.headers.get('content-type')).toContain('application/json');
      expect(await response.json()).toHaveProperty('error');
    }
  });
});
