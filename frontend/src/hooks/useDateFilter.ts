import { useState, useCallback } from 'react';
import { format, subDays } from 'date-fns';

export interface UseDateFilterResult {
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  setToday: () => void;
  setYesterday: () => void;
  goToPreviousDay: () => void;
  goToNextDay: () => void;
}

/**
 * Custom hook for managing date filter state across the dashboard.
 * All metric sections will use this hook to stay synchronized.
 *
 * @example
 * const { selectedDate, setSelectedDate, setToday } = useDateFilter();
 */
export function useDateFilter(initialDate?: string): UseDateFilterResult {
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    if (initialDate) return initialDate;
    return format(new Date(), 'yyyy-MM-dd');
  });

  const setToday = useCallback(() => {
    setSelectedDate(format(new Date(), 'yyyy-MM-dd'));
  }, []);

  const setYesterday = useCallback(() => {
    setSelectedDate(format(subDays(new Date(), 1), 'yyyy-MM-dd'));
  }, []);

  const goToPreviousDay = useCallback(() => {
    setSelectedDate((current) => {
      const currentDate = new Date(current);
      return format(subDays(currentDate, 1), 'yyyy-MM-dd');
    });
  }, []);

  const goToNextDay = useCallback(() => {
    setSelectedDate((current) => {
      const currentDate = new Date(current);
      const nextDate = new Date(currentDate);
      nextDate.setDate(currentDate.getDate() + 1);
      return format(nextDate, 'yyyy-MM-dd');
    });
  }, []);

  return {
    selectedDate,
    setSelectedDate,
    setToday,
    setYesterday,
    goToPreviousDay,
    goToNextDay,
  };
}
