/**
 * Shared HTTP JSON fetch helper with AbortController timeout and uniform error prefixes.
 */
export async function fetchJsonWithTimeout(opts: {
  url: string;
  fetchFn: typeof fetch;
  timeoutMs: number;
  errorPrefix: string;
  http402Hint: string;
}): Promise<unknown> {
  const { url, fetchFn, timeoutMs, errorPrefix, http402Hint } = opts;

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const timeoutErr = new Error(`Request timed out after ${timeoutMs}ms`);
      controller.abort(timeoutErr);
      reject(timeoutErr);
    }, timeoutMs);
    timer.unref?.();
  });

  let response: Response;
  try {
    response = await Promise.race([
      fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      }),
      timeoutPromise,
    ]);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`${errorPrefix} Failed to fetch Assay verdict from ${url}: ${detail}`);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }

  if (!response.ok) {
    if (response.status === 402) {
      throw new Error(
        `${errorPrefix} Assay endpoint ${url} returned HTTP 402 Payment Required; ${http402Hint}`,
      );
    }
    throw new Error(`${errorPrefix} Assay endpoint ${url} returned HTTP ${response.status}`);
  }

  try {
    return await response.json();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`${errorPrefix} Malformed JSON response from ${url}: ${detail}`);
  }
}
