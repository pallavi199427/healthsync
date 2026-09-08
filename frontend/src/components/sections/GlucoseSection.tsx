import { Section } from '../shared/Section';
import { ChartContainer } from '../shared/ChartContainer';
import CGMChart from '../CGMChart';
import { useHealthMetrics } from '../../hooks/useHealthMetrics';
import type { GlucoseReading } from '../../types';
import './GlucoseSection.css';

interface GlucoseSectionProps {
  userId: string;
  selectedDate: string;
  targetThresholds?: {
    range_high?: number;
    range_low?: number;
    tir_target?: number;
    tbr_target?: number;
    cv_target?: number;
    hba1c_target?: number;
  };
}

/**
 * Glucose Monitoring section displaying CGM data.
 * Includes dynamic patient clinical thresholds.
 */
export function GlucoseSection({ userId, selectedDate, targetThresholds }: GlucoseSectionProps) {
  const glucose = useHealthMetrics<GlucoseReading>({
    userId,
    metricType: 'glucose',
    date: selectedDate,
  });

  return (
    <Section
      title="Glucose Monitoring"
      description="Continuous glucose monitoring (CGM) data"
      icon={
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      }
    >
      <ChartContainer
        title="Blood Glucose"
        subtitle="Continuous glucose readings (mg/dL)"
        isLoading={glucose.isLoading}
        error={glucose.error}
      >
        {glucose.data && glucose.data.length > 0 ? (
          <CGMChart
            readings={glucose.data}
            height={300}
            targetThresholds={targetThresholds}
          />
        ) : (
          <div className="glucose-empty">
            No glucose data available
          </div>
        )}
      </ChartContainer>
    </Section>
  );
}
