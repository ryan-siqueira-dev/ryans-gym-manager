export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, method = 'GET', data?: unknown, signal?: AbortSignal, account?: string): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    signal,
    body: data === undefined ? undefined : JSON.stringify(data),
    cache: 'no-store',
    headers: { ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(account ? { 'X-Gym-Account': encodeURIComponent(account) } : {}) },
  });
  if (response.status === 204) return undefined as T;
  const result = await response.json();
  if (!response.ok) throw new ApiError(result.error || 'Não foi possível concluir a operação.', response.status);
  return result;
}
