export async function readApiResponse<T>(response: Response, featureName: string): Promise<T> {
  const body = await response.text();
  let payload: unknown;

  try {
    payload = body ? JSON.parse(body) : {};
  } catch {
    if (/^\s*</.test(body)) {
      throw new Error(
        `${featureName} received a web page instead of an API response. The app server must handle /api/* requests; this deployment is currently serving the static page for that route.`
      );
    }
    throw new Error(`${featureName} returned an unreadable response (${response.status}).`);
  }

  const data = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  if (!response.ok) {
    const message = typeof data.error === 'string' ? data.error : `${featureName} failed (${response.status}).`;
    if (message.startsWith('AI analysis failed:')) {
      if (response.status === 503 || /"code"\s*:\s*503\b|"status"\s*:\s*"UNAVAILABLE"/.test(message)) {
        throw new Error('The AI service is temporarily busy. Please try again in a moment.');
      }
      throw new Error(`${featureName} failed. Please try again.`);
    }
    throw new Error(message);
  }

  return payload as T;
}

export function formatReadableError(err: unknown, fallback = 'Something went wrong.'): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : fallback;
  if (!raw) return fallback;
  if (raw.startsWith('{') && raw.includes('"error"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (typeof parsed.error === 'string') {
        const cleanErr = parsed.error.replace(/^FirebaseError:\s*/i, '');
        if (parsed.path) {
          const shortPath = parsed.path.split('/').slice(-2).join('/');
          return `${cleanErr} (${parsed.operationType || 'save'} ${shortPath})`;
        }
        return cleanErr;
      }
    } catch {
      // Fall through to raw string
    }
  }
  return raw;
}
