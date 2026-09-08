import { useState, useEffect, useCallback } from 'react';
import { fetchHealthMetric } from '../services/healthMetricsApi';
import type { MetricType, UseHealthMetricsResult, SleepSummary } from '../types/healthMetrics';

interface UseHealthMetricsOptions {
  userId: string;
  metricType: MetricType;
  date?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
  timezone?: string; // IANA timezone (e.g., "Asia/Kolkata") - auto-detected if not provided
  enabled?: boolean;
}

// Simple in-memory cache with TTL
interface CacheEntry<T> {
  data: T[];
  summary?: SleepSummary;
  timestamp: number;
}

const cache = new Map<string, CacheEntry<any>>();
const CACHE_TTL = 60000; // 1 minute cache TTL

// Generate cache key from parameters
function getCacheKey(
  userId: string,
  metricType: MetricType,
  date?: string,
  startDate?: string,
  endDate?: string,
  limit?: number
): string {
  return `${userId}:${metricType}:${date || ''}:${startDate || ''}:${endDate || ''}:${limit || ''}`;
}

// Get cached data if valid
function getCachedData<T>(cacheKey: string): { data: T[]; summary?: SleepSummary } | null {
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return { data: cached.data, summary: cached.summary };
  }
  // Remove stale cache entry
  if (cached) {
    cache.delete(cacheKey);
  }
  return null;
}

// Store data in cache
function setCachedData<T>(cacheKey: string, data: T[], summary?: SleepSummary): void {
  cache.set(cacheKey, {
    data,
    summary,
    timestamp: Date.now(),
  });
}

/**
 * Generic React hook for fetching health metrics data.
 * Manages loading state, error handling, and automatic refetching on parameter changes.
 *
 * @example
 * const { data, isLoading, error, refetch } = useHealthMetrics({
 *   userId: '22',
 *   metricType: 'heart-rate',
 *   date: '2025-10-23',
 * });
 */
export function useHealthMetrics<T = any>({
  userId,
  metricType,
  date,
  startDate,
  endDate,
  limit,
  timezone,
  enabled = true,
}: UseHealthMetricsOptions): UseHealthMetricsResult<T> {
  const [data, setData] = useState<T[]>([]);
  const [summary, setSummary] = useState<SleepSummary | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!enabled) return;

    // Generate cache key
    const cacheKey = getCacheKey(userId, metricType, date, startDate, endDate, limit);

    // Check cache first
    const cached = getCachedData<T>(cacheKey);
    if (cached !== null) {
      setData(cached.data);
      setSummary(cached.summary);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const result = await fetchHealthMetric<T>({
        userId,
        metricType,
        date,
        startDate,
        endDate,
        limit,
        timezone,
      });

      const readings = result.readings || [];
      const summaryData = result.summary;

      setData(readings);
      setSummary(summaryData);

      // Cache the result
      setCachedData<T>(cacheKey, readings, summaryData);
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : `Failed to fetch ${metricType} data`;
      setError(errorMessage);
      setData([]);
      setSummary(undefined);
    } finally {
      setIsLoading(false);
    }
  }, [userId, metricType, date, startDate, endDate, limit, timezone, enabled]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return {
    data,
    summary,
    isLoading,
    error,
    refetch: fetchData,
  };
}
