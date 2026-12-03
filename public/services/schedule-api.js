export async function requestJson(path) {
  const response = await fetch(path, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000),
  });
  const data = await response.json();
  if (!response.ok && !(path === '/api/status' && data.status === 'waiting')) {
    throw new Error(`${path}: HTTP ${response.status}`);
  }
  return data;
}
