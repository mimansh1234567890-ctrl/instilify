const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';

class AdminAPIError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function fetchWithAuth(endpoint: string, options: RequestInit = {}) {
  // Use localStorage in browser; Next.js server components won't have access to window,
  // but this dashboard will be largely client-side rendered for simplicity.
  const token = typeof window !== 'undefined' ? localStorage.getItem('admin_token') : null;
  
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  headers.set('Content-Type', 'application/json');

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('admin_token');
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = '/admin/login';
      }
    }
    const errorData = await response.json().catch(() => ({}));
    throw new AdminAPIError(errorData.message || 'API request failed', response.status);
  }

  // Handle empty responses
  const text = await response.text();
  return text ? JSON.parse(text) : {};
}

export const adminApi = {
  login: async (email: string, password: string = 'password123') => {
    // Rely on the standard auth endpoint, then we will verify role later or rely on 403s
    const data = await fetchWithAuth('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (data.accessToken) {
      localStorage.setItem('admin_token', data.accessToken);
    }
    return data;
  },

  logout: () => {
    localStorage.removeItem('admin_token');
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = '/admin/login';
  },

  getOverview: () => fetchWithAuth('/ops/overview'),
  getRevenue: () => fetchWithAuth('/ops/revenue'),
  getIntegrity: () => fetchWithAuth('/ops/integrity'),
  getLedger: () => fetchWithAuth('/ops/ledger'),
};
