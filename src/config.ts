const STORAGE_KEY = 'spymaster_api_base';

export function readStoredApiBase(): string {
  try {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const paramApi = params.get('api');
      if (paramApi && /^https?:\/\//i.test(paramApi.trim())) {
        return paramApi.trim().replace(/\/+$/, '');
      }
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved && /^https?:\/\//i.test(saved.trim())) {
        return saved.trim().replace(/\/+$/, '');
      }
    }
  } catch {
    // Ignore storage access restrictions
  }
  return (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
}

export function saveStoredApiBase(url: string): string {
  const cleaned = url.trim().replace(/\/+$/, '');
  try {
    if (typeof window !== 'undefined') {
      if (cleaned) {
        window.localStorage.setItem(STORAGE_KEY, cleaned);
      } else {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage errors
  }
  return cleaned || (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');
}

export const API_BASE = readStoredApiBase();

export function apiUrl(path: string, baseOverride?: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const base = (baseOverride ?? readStoredApiBase()).replace(/\/+$/, '');
  return base ? `${base}${normalized}` : normalized;
}

export function getChecklistPdfHref(baseOverride?: string): string {
  const base = (baseOverride ?? readStoredApiBase()).replace(/\/+$/, '');
  return base
    ? `${base}/api/checklist-pdf`
    : './assets/aistudio/SEO_Master_400_Point_Checklist_v1.0.0__3__a5727219.pdf';
}

export const CHECKLIST_PDF_HREF = getChecklistPdfHref();
