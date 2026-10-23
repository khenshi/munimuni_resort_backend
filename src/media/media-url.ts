export function isSupportedMediaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' ||
      (url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
        !url.username &&
        !url.password)
    );
  } catch {
    return false;
  }
}

export function redactPrivateMediaUrl(
  url: string | undefined,
): string | undefined {
  if (!url || !/(?:^|\/)media\/local\/private(?:\/|\?)/i.test(url)) return url;
  return `${url.split('?')[0]}?[Redacted]`;
}

export function serializeMediaRequest(
  req: Record<string, unknown>,
): Record<string, unknown> {
  const originalUrl = typeof req.url === 'string' ? req.url : undefined;
  const url = redactPrivateMediaUrl(originalUrl);
  const serialized: Record<string, unknown> = {
    ...req,
    url,
    ...(url !== originalUrl ? { query: '[Redacted]' } : {}),
  };
  delete serialized.raw;
  if (typeof req.headers === 'object' && req.headers !== null) {
    const headers = { ...req.headers } as Record<string, unknown>;
    for (const key of ['referer', 'referrer']) {
      if (typeof headers[key] === 'string')
        headers[key] = redactPrivateMediaUrl(headers[key]);
    }
    serialized.headers = headers;
  }
  return serialized;
}
