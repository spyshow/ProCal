'use client';

import { useEffect, useState } from 'react';
import type { EquipmentItem } from '@/lib/calculations/feeders';

/**
 * Shared equipment-catalog fetch with in-flight + 5-min TTL caching and
 * in-memory superset filtering when the full catalog (`""`) is cached.
 */
const inflight = new Map<string, Promise<EquipmentItem[]>>();
const cache = new Map<string, { data: EquipmentItem[]; at: number }>();
const TTL_MS = 300_000;

export function resetEquipmentCatalogCache(): void {
  inflight.clear();
  cache.clear();
}

function filterCatalogFromSuperset(items: EquipmentItem[], query: string): EquipmentItem[] {
  const params = new URLSearchParams(query);
  const category = params.get('category');
  const manufacturer = params.get('manufacturer');
  const minCurrent = params.get('minCurrent');
  const maxCurrent = params.get('maxCurrent');

  let result = items;
  if (category) {
    const categories = new Set(
      category
        .split(',')
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean)
    );
    if (categories.size > 0) {
      result = result.filter((e) => categories.has(e.category.toUpperCase()));
    }
  }
  if (manufacturer && manufacturer.toUpperCase() !== 'MIXED') {
    const mfg = manufacturer.toUpperCase();
    result = result.filter((e) => e.manufacturer.toUpperCase() === mfg);
  }
  if (minCurrent) {
    const min = parseFloat(minCurrent);
    if (Number.isFinite(min)) {
      result = result.filter((e) => e.ratedCurrent >= min);
    }
  }
  if (maxCurrent) {
    const max = parseFloat(maxCurrent);
    if (Number.isFinite(max)) {
      result = result.filter((e) => e.ratedCurrent <= max);
    }
  }
  return result;
}

export function fetchEquipmentCatalog(query: string): Promise<EquipmentItem[]> {
  if (typeof window === 'undefined') {
    return Promise.resolve([]);
  }
  const key = query || ''; // "/api/equipment?" → ""
  const now = Date.now();
  const fullCached = cache.get('');
  if (fullCached && now - fullCached.at < TTL_MS) {
    return Promise.resolve(key ? filterCatalogFromSuperset(fullCached.data, key) : fullCached.data);
  }

  let basePromise = inflight.get('');
  if (!basePromise) {
    basePromise = fetch('/api/equipment')
      .then((res) => (res.ok ? res.json() : []))
      .then((data: EquipmentItem[]) => {
        const list = Array.isArray(data) ? data : [];
        cache.set('', { data: list, at: Date.now() });
        return list;
      })
      .catch(() => [] as EquipmentItem[]);
    inflight.set('', basePromise);
    basePromise.finally(() => {
      if (inflight.get('') === basePromise) {
        inflight.delete('');
      }
    });
  }

  return key
    ? basePromise.then((items) => filterCatalogFromSuperset(items, key))
    : basePromise;
}

export function useEquipmentCatalog(query: string): { equipment: EquipmentItem[]; catalogLoaded: boolean } {
  const [equipment, setEquipment] = useState<EquipmentItem[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    fetchEquipmentCatalog(query).then((data) => {
      if (!cancelled) {
        setEquipment(data);
        setCatalogLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [query]);

  return { equipment, catalogLoaded };
}
