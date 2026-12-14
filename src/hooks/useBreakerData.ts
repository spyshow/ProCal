'use client';

import { useEffect, useState, useCallback } from 'react';
import type { BreakerSettingItem } from '@/lib/reports/aggregates';

export interface BreakerFamilyItem {
  id: string;
  manufacturer: string;
  category: string;
  name: string;
  [key: string]: unknown;
}

const SETTINGS_TTL_MS = 60_000;
const FAMILIES_TTL_MS = 300_000;

let settingsCache: { data: BreakerSettingItem[]; at: number } | null = null;
let settingsInflight: Promise<BreakerSettingItem[]> | null = null;

const familiesCache = new Map<string, { data: BreakerFamilyItem[]; at: number }>();
const familiesInflight = new Map<string, Promise<BreakerFamilyItem[]>>();

export function invalidateBreakerSettingsCache(): void {
  settingsCache = null;
  settingsInflight = null;
}

export function resetBreakerDataCaches(): void {
  settingsCache = null;
  settingsInflight = null;
  familiesCache.clear();
  familiesInflight.clear();
}

export function fetchBreakerSettings(force = false): Promise<BreakerSettingItem[]> {
  if (typeof window === 'undefined') {
    return Promise.resolve([]);
  }
  const now = Date.now();
  if (!force && settingsCache && now - settingsCache.at < SETTINGS_TTL_MS) {
    return Promise.resolve(settingsCache.data);
  }
  if (!force && settingsInflight) {
    return settingsInflight;
  }

  const promise = fetch('/api/breaker-settings')
    .then((res) => (res.ok ? res.json() : []))
    .then((data: BreakerSettingItem[]) => {
      const list = Array.isArray(data) ? data : [];
      settingsCache = { data: list, at: Date.now() };
      return list;
    })
    .catch(() => [] as BreakerSettingItem[]);

  settingsInflight = promise;
  promise.finally(() => {
    if (settingsInflight === promise) {
      settingsInflight = null;
    }
  });
  return promise;
}

export function useBreakerSettings(): {
  breakerSettings: BreakerSettingItem[];
  settingsLoaded: boolean;
  reloadBreakerSettings: () => Promise<BreakerSettingItem[]>;
} {
  const [breakerSettings, setBreakerSettings] = useState<BreakerSettingItem[]>(
    () => (settingsCache && Date.now() - settingsCache.at < SETTINGS_TTL_MS ? settingsCache.data : [])
  );
  const [settingsLoaded, setSettingsLoaded] = useState(
    () => Boolean(settingsCache && Date.now() - settingsCache.at < SETTINGS_TTL_MS)
  );

  useEffect(() => {
    let cancelled = false;
    fetchBreakerSettings().then((data) => {
      if (!cancelled) {
        setBreakerSettings(data);
        setSettingsLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const reloadBreakerSettings = useCallback(async () => {
    const data = await fetchBreakerSettings(true);
    setBreakerSettings(data);
    setSettingsLoaded(true);
    return data;
  }, []);

  return { breakerSettings, settingsLoaded, reloadBreakerSettings };
}

export function fetchBreakerFamilies(query = ''): Promise<BreakerFamilyItem[]> {
  if (typeof window === 'undefined') {
    return Promise.resolve([]);
  }
  const key = query || '';
  const now = Date.now();
  const cached = familiesCache.get(key);
  if (cached && now - cached.at < FAMILIES_TTL_MS) {
    return Promise.resolve(cached.data);
  }
  const existing = familiesInflight.get(key);
  if (existing) return existing;

  const url = `/api/breaker-families${key ? `?${key}` : ''}`;
  const promise = fetch(url)
    .then((res) => (res.ok ? res.json() : []))
    .then((data: BreakerFamilyItem[]) => {
      const list = Array.isArray(data) ? data : [];
      familiesCache.set(key, { data: list, at: Date.now() });
      return list;
    })
    .catch(() => [] as BreakerFamilyItem[]);

  familiesInflight.set(key, promise);
  promise.finally(() => familiesInflight.delete(key));
  return promise;
}

export function useBreakerFamilies(query = ''): {
  families: BreakerFamilyItem[];
  familiesLoaded: boolean;
} {
  const [families, setFamilies] = useState<BreakerFamilyItem[]>(() => {
    const cached = familiesCache.get(query || '');
    return cached && Date.now() - cached.at < FAMILIES_TTL_MS ? cached.data : [];
  });
  const [familiesLoaded, setFamiliesLoaded] = useState(() => {
    const cached = familiesCache.get(query || '');
    return Boolean(cached && Date.now() - cached.at < FAMILIES_TTL_MS);
  });

  useEffect(() => {
    let cancelled = false;
    fetchBreakerFamilies(query).then((data) => {
      if (!cancelled) {
        setFamilies(data);
        setFamiliesLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [query]);

  return { families, familiesLoaded };
}
