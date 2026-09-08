import { useHealthMetrics } from '../../hooks/useHealthMetrics';
import { ClinicalChart } from '../shared/ClinicalChart';
import type { StepsReading } from '../../types/healthMetrics';

interface ActivitySectionProps {
  userId: string;
  selectedDate: string;
}

export function ActivitySection({ userId, selectedDate }: ActivitySectionProps) {
  const steps = useHealthMetrics<StepsReading>({ userId, metricType: 'steps', date: selectedDate });

  const totalSteps = steps.data.reduce((sum, d) => sum + (d.value || 0), 0);

  return (
    <div className="cs-section">
      <div className="cs-section-label">Activity</div>
      <ClinicalChart
        title="Step Count"
        unit="steps"
        data={steps.data.map(d => ({ timestamp: d.timestamp, value: d.value }))}
        series={[{ key: 'value', label: 'Steps', color: '#10B981', fill: true }]}
        height={160}
        latestValue={totalSteps > 0 ? totalSteps.toLocaleString() : undefined}
        latestLabel="total today"
        emptyText={steps.isLoading ? 'Loading…' : 'No activity data'}
      />
    </div>
  );
}
