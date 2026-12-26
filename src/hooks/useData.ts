import { api } from '@/services/api';
import { useAsync } from './useAsync';

export const useManifest = () => useAsync(() => api.manifest(), []);

export const useStateData = (code?: string) =>
  useAsync(() => (code ? api.stateData(code) : Promise.resolve(undefined)), [code]);

export const useActivityManifest = () => useAsync(() => api.activityManifest(), []);

export const useActivityState = (code?: string) =>
  useAsync(() => (code ? api.activityState(code) : Promise.resolve(undefined)), [code]);
