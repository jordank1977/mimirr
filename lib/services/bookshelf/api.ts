import { BookshelfConfig } from '@/types/bookshelf.types';
import { logger } from '@/lib/utils/logger';

const DEFAULT_TIMEOUT = 60000;

/**
 * Universal fetch wrapper for Bookshelf (Readarr) API calls.
 * Includes automatic timeout via AbortController and X-Api-Key injection.
 */
export async function fetchWithTimeout<T>(
  config: BookshelfConfig,
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT);

  const url = `${config.url.replace(/\/$/, '')}${endpoint}`;

  try {
    logger.trace('Outgoing Bookshelf API Request', { url, method: options.method || 'GET' });
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': config.apiKey,
        ...options.headers,
      },
    });

    logger.trace('Bookshelf API Response', { url, status: response.status });

    const text = await response.text();

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error('Authentication failed: Invalid API key');
      }

      let detail = '';
      if (text && text.trim() !== '') {
        try {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed) && parsed[0]?.errorMessage) {
            detail = `: ${parsed.map((e: any) => e.errorMessage || e.message).filter(Boolean).join(', ')}`;
          } else if (parsed.message) {
            detail = `: ${parsed.message}`;
          } else if (parsed.error) {
            detail = `: ${parsed.error}`;
          } else {
            detail = `: ${text.slice(0, 200).replace(/\s+/g, ' ').trim()}`;
          }
        } catch {
          detail = `: ${text.slice(0, 200).replace(/\s+/g, ' ').trim()}`;
        }
      }

      throw new Error(`Bookshelf API error: ${response.status} ${response.statusText}${detail}`);
    }

    if (!text || text.trim() === '') {
      return {} as T;
    }

    try {
      return JSON.parse(text) as T;
    } catch {
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/html') || text.trim().startsWith('<')) {
        throw new Error('Bookshelf returned an HTML page instead of JSON. Check that your Bookshelf URL is the base server address.');
      }
      return text as unknown as T;
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      logger.error('Bookshelf API Request Timed Out', { url, timeout: DEFAULT_TIMEOUT });
    } else {
      logger.error('Bookshelf API Request Failed', { url, error: error instanceof Error ? error.message : error });
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * GET request helper
 */
export async function apiGet<T>(
  config: BookshelfConfig,
  endpoint: string
): Promise<T> {
  return fetchWithTimeout<T>(config, endpoint, { method: 'GET' });
}

/**
 * POST request helper
 */
export async function apiPost<T>(
  config: BookshelfConfig,
  endpoint: string,
  body: unknown
): Promise<T> {
  return fetchWithTimeout<T>(config, endpoint, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/**
 * PUT request helper
 */
export async function apiPut<T>(
  config: BookshelfConfig,
  endpoint: string,
  body: unknown
): Promise<T> {
  return fetchWithTimeout<T>(config, endpoint, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

/**
 * DELETE request helper
 */
export async function apiDelete<T>(
  config: BookshelfConfig,
  endpoint: string
): Promise<T> {
  return fetchWithTimeout<T>(config, endpoint, { method: 'DELETE' });
}
