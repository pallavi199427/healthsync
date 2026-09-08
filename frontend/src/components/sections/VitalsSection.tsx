import { useHealthMetrics } from '../../hooks/useHealthMetrics';
import { ClinicalChart } from '../shared/ClinicalChart';
import { CardiometabolicInsights } from './CardiometabolicInsights';
import type {
  HeartRateReading,
  HRVReading,
  SpO2Reading,
  BloodPressureReading,
  TemperatureReading,
} from '../../types/healthMetrics';

interface VitalsSectionProps {
  userId: string;
  selectedDate: string;
}

function lastVal(data: any[], key = 'value'): string {
  const d = data[data.length - 1];
  return d ? Number(d[key]).toFixed(1) : '—';
}

export function VitalsSection({ userId, selectedDate }: VitalsSectionProps) {
  const heartRate   = useHealthMetrics<HeartRateReading>({ userId, metricType: 'heart-rate', date: selectedDate });
  const hrv         = useHealthMetrics<HRVReading>({ userId, metricType: 'hrv', date: selectedDate });
  const spo2        = useHealthMetrics<SpO2Reading>({ userId, metricType: 'spo2', date: selectedDate });
  const bloodPressure = useHealthMetrics<BloodPressureReading>({ userId, metricType: 'blood-pressure', date: selectedDate });
  const temperature = useHealthMetrics<TemperatureReading>({ userId, metricType: 'temperature', date: selectedDate });

  const lastBP = bloodPressure.data[bloodPressure.data.length - 1];

  return (
    <div className="cs-section">
      <CardiometabolicInsights 
        hrData={heartRate.data} 
        hrvData={hrv.data} 
        spo2Data={spo2.data} 
        bpData={bloodPressure.data} 
        isLoading={heartRate.isLoading || hrv.isLoading || spo2.isLoading || bloodPressure.isLoading}
      />
      <div className="cs-section-label">Vital Signs</div>
      <div className="cs-grid">

        {/* Heart Rate */}
        <ClinicalChart
          title="Heart Rate"
          unit="BPM"
          data={heartRate.data.map(d => ({ timestamp: d.timestamp, value: d.value }))}
          series={[{ key: 'value', label: 'HR', color: '#EF4444', fill: true }]}
          height={160}
          latestValue={heartRate.data.length ? `${lastVal(heartRate.data)} BPM` : undefined}
          emptyText={heartRate.isLoading ? 'Loading…' : 'No heart rate data'}
        />

        {/* SpO2 */}
        <ClinicalChart
          title="SpO₂"
          unit="%"
          data={spo2.data.map(d => ({ timestamp: d.timestamp, value: d.value }))}
          series={[{ key: 'value', label: 'SpO₂', color: '#3B82F6', fill: true }]}
          height={160}
          yMin={88}
          yMax={102}
          refLines={[{ value: 95, color: '#F59E0B', label: '95%' }]}
          latestValue={spo2.data.length ? `${lastVal(spo2.data)}%` : undefined}
          emptyText={spo2.isLoading ? 'Loading…' : 'No SpO₂ data'}
        />

        {/* Blood Pressure */}
        <ClinicalChart
          title="Blood Pressure"
          unit="mmHg"
          data={bloodPressure.data.map(d => ({
            timestamp: d.timestamp,
            sys: d.systolic ?? 0,
            dia: d.diastolic ?? 0,
          }))}
          series={[
            { key: 'sys', label: 'Sys', color: '#EF4444' },
            { key: 'dia', label: 'Dia', color: '#3B82F6' },
          ]}
          height={160}
          refLines={[
            { value: 120, color: '#EF4444', label: '120' },
            { value: 80, color: '#3B82F6', label: '80' },
          ]}
          latestValue={lastBP ? `${lastBP.systolic}/${lastBP.diastolic}` : undefined}
          latestLabel="mmHg"
          emptyText={bloodPressure.isLoading ? 'Loading…' : 'No BP data'}
        />

        {/* HRV */}
        <ClinicalChart
          title="HRV"
          unit="ms"
          data={hrv.data.map(d => ({ timestamp: d.timestamp, value: d.value }))}
          series={[{ key: 'value', label: 'HRV', color: '#8B5CF6', fill: true }]}
          height={160}
          latestValue={hrv.data.length ? `${lastVal(hrv.data)} ms` : undefined}
          emptyText={hrv.isLoading ? 'Loading…' : 'No HRV data'}
        />

        {/* Temperature */}
        <ClinicalChart
          title="Body Temperature"
          unit="°C"
          data={temperature.data.map(d => ({ timestamp: d.timestamp, value: d.value }))}
          series={[{ key: 'value', label: 'Temp', color: '#F59E0B', fill: true }]}
          height={160}
          yMin={35.5}
          yMax={38.5}
          refLines={[{ value: 37.0, color: '#10B981', label: '37.0°C' }]}
          latestValue={temperature.data.length ? `${lastVal(temperature.data)}°C` : undefined}
          emptyText={temperature.isLoading ? 'Loading…' : 'No temperature data'}
        />

      </div>

      <style>{`
        .cs-section {
          margin-bottom: 16px;
        }
        .cs-section-label {
          font-size: 11px;
          font-weight: 700;
          color: #94A3B8;
          text-transform: uppercase;
          letter-spacing: 0.6px;
          margin-bottom: 8px;
          padding-left: 2px;
        }
        .cs-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 10px;
        }
        @media (max-width: 1100px) {
          .cs-grid { grid-template-columns: repeat(2, 1fr); }
        }
        @media (max-width: 700px) {
          .cs-grid { grid-template-columns: 1fr; }
        }
      `}</style>
    </div>
  );
}
