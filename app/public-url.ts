declare global {
  interface ImportMeta {
    readonly env?: { readonly BASE_URL?: string };
  }
}

const BASE_URL = (typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.BASE_URL : undefined) ?? '/';

/** Resolves a public/ asset path against Vite's configured base URL (`/` or `/repo/`). */
export function publicUrl(path: string): string {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(path)) return path;
  const base = BASE_URL.endsWith('/') ? BASE_URL : `${BASE_URL}/`;
  return `${base}${path.replace(/^\/+/, '')}`;
}
