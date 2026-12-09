export async function api<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch('./api/' + path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error('Inbox server unavailable.');
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request could not be completed.');
  return result as T;
}

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'The request could not be completed.';
