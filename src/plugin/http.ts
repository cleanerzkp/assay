const MAX_ASSAY_RESPONSE_BYTES = 256 * 1024;

async function readJsonCapped(response: Response, maxBytes: number): Promise<unknown> {
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new Error(`Response body exceeded ${maxBytes} bytes`);
    }
    return JSON.parse(text);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`Response body exceeded ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const text = Buffer.concat(chunks, totalBytes).toString('utf8');
  return JSON.parse(text);
}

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

  try {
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
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 402) {
        throw new Error(
          `${errorPrefix} Assay endpoint ${url} returned HTTP 402 Payment Required; ${http402Hint}`,
        );
      }
      throw new Error(`${errorPrefix} Assay endpoint ${url} returned HTTP ${response.status}`);
    }

    try {
      return await Promise.race([
        readJsonCapped(response, MAX_ASSAY_RESPONSE_BYTES),
        timeoutPromise,
      ]);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`${errorPrefix} Malformed JSON response from ${url}: ${detail}`);
    }
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
