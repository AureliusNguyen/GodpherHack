export function normalizeBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Expected an absolute HTTP(S) base URL");
  }
  if (!["http:", "https:"].includes(url.protocol) ||
      url.username || url.password || url.search || url.hash) {
    throw new Error("Expected an HTTP(S) base URL without credentials, query, or fragment");
  }
  return url.toString().replace(/\/+$/, "");
}

export function configuredHubUrl(value?: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const configured = value ?? (env.HUB_BASE_URL || env.HUB_URL);
  return configured ? normalizeBaseUrl(configured) : undefined;
}
