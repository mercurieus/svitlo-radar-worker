import { SELF, env } from 'cloudflare:test';
import { describe, it, expect } from 'vitest';

describe('dashboard and API routing', () => {
  it('redirects the public homepage to Pages and preserves its query', async () => {
    for (const method of ['GET', 'HEAD']) {
      const response = await SELF.fetch('https://example.com/?debug=1', { method, redirect: 'manual' });
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe('https://svitlo-radar.pages.dev/?debug=1');
    }
  });

  it('keeps the dashboard available through the asset binding', async () => {
    const response=await env.ASSETS.fetch('https://example.com/');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    const html=await response.text();
    expect(html).toContain('SvitloRadar');
    expect(html).toContain('<a class="brand" href="/">');
    expect(html).toContain('src="/app.js"');
    expect(html).toContain('href="/styles/dashboard.css"');
    expect(html).toContain('rel="icon" href="/favicon.svg"');
    expect(html).toContain('src="/vendor/choices-11.2.4/choices.min.js"');
    expect(html).toContain('src="/vendor/astronomy-engine-2.1.19/astronomy.min.js"');
  });
  it('serves the dashboard stylesheet, skyline, and favicon', async () => {
    const assets = [
      ['/styles/dashboard.css', 'text/css'],
      ['/assets/images/skyline.webp', 'image/webp'],
      ['/assets/images/skyline-outage.webp', 'image/webp'],
      ['/favicon.svg', 'image/svg+xml'],
      ['/vendor/choices-11.2.4/choices.min.css', 'text/css'],
    ];
    for (const [path, type] of assets) {
      const response = await env.ASSETS.fetch('https://example.com' + path);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain(type);
    }
  });
  it('serves the frontend modules', async () => {
    const modules = [
      '/app.js', '/services/schedule-api.js', '/shared/dom.js',
      '/features/groups/group-picker.js', '/features/schedule/dial-hand.js', '/features/schedule/schedule.js',
      '/features/schedule/schedule-view.js', '/features/sky/sky-view.js', '/features/sky/lunar.js',
      '/vendor/choices-11.2.4/choices.min.js', '/vendor/astronomy-engine-2.1.19/astronomy.min.js',
    ];
    for (const path of modules) {
      const response=await env.ASSETS.fetch('https://example.com'+path);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('javascript');
    }
  });
  it('redirects previously published asset URLs to their new locations', async () => {
    const aliases = [
      ['/dashboard.css', '/styles/dashboard.css'],
      ['/group-picker.js', '/features/groups/group-picker.js'],
      ['/schedule.js', '/features/schedule/schedule.js'],
      ['/schedule-view.js', '/features/schedule/schedule-view.js'],
      ['/lunar.js', '/features/sky/lunar.js'],
      ['/sky-view.js', '/features/sky/sky-view.js'],
      ['/skyline.webp', '/assets/images/skyline.webp'],
      ['/skyline-outage.webp', '/assets/images/skyline-outage.webp'],
    ];
    for (const [oldPath, newPath] of aliases) {
      const response = await env.ASSETS.fetch('https://example.com' + oldPath, { redirect: 'manual' });
      expect(response.status).toBe(302);
      expect(new URL(response.headers.get('location'), 'https://example.com').pathname).toBe(newPath);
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
