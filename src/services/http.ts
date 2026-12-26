import axios from 'axios';

/**
 * One Axios client for every REST call.
 * VITE_API_URL empty: calls go to the same origin (Vite proxies /api to the assistant server).
 * VITE_API_URL=http://localhost:8000: calls go to the FastAPI backend (PostgreSQL, MongoDB, Redis).
 */
export const API_URL = ((import.meta.env.VITE_API_URL as string | undefined) || '').replace(/\/$/, '');
export const http = axios.create({ baseURL: API_URL, timeout: 120_000 });

/** Axios puts the server's JSON message in error.response.data.message. */
export function errorMessage(e: unknown, fallback: string): string {
  if (axios.isAxiosError(e)) {
    const m = (e.response?.data as { message?: string } | undefined)?.message;
    if (m) return m;
    return fallback; // no JSON message from our server: a proxy error or a server that is not running
  }
  return e instanceof Error ? e.message : fallback;
}
