export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return API_BASE ? `${API_BASE}${normalized}` : normalized;
}

export const CHECKLIST_PDF_HREF = API_BASE
  ? `${API_BASE}/api/checklist-pdf`
  : './assets/aistudio/SEO_Master_400_Point_Checklist_v1.0.0__3__a5727219.pdf';
