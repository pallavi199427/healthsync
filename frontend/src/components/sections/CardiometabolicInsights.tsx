import { useState, useEffect } from 'react';
import type {
  HeartRateReading,
  HRVReading,
  SpO2Reading,
  BloodPressureReading,
} from '../../types/healthMetrics';
import './CardiometabolicInsights.css';

interface CardiometabolicInsightsProps {
  hrData: HeartRateReading[];
  hrvData: HRVReading[];
  spo2Data: SpO2Reading[];
  bpData: BloodPressureReading[];
  isLoading: boolean;
}

interface Insight {
  id: string;
  condition: string;
  impact: string;
  score: 'excellent' | 'good' | 'fair' | 'critical';
  icon: string;
}

export function CardiometabolicInsights({ hrData, hrvData, spo2Data, bpData, isLoading }: CardiometabolicInsightsProps) {
  const [insights, setInsights] = useState<Insight[]>([]);

  useEffect(() => {
    if (isLoading) return;

    const newInsights: Insight[] = [];

    // 1. SpO2 / Sleep Apnea check
    if (spo2Data && spo2Data.length > 0) {
      const hypoxicEvents = spo2Data.filter(d => d.value < 92);
      if (hypoxicEvents.length > 2) {
        newInsights.push({
          id: 'spo2-warn',
          condition: 'Nocturnal Hypoxia Detected',
          impact: `${hypoxicEvents.length} events <92% SpO₂. High risk for Obstructive Sleep Apnea (OSA) exacerbating insulin resistance.`,
          score: 'critical',
          icon: '🫁'
        });
      } else {
        const avgSpo2 = spo2Data.reduce((acc, obj) => acc + obj.value, 0) / spo2Data.length;
        if (avgSpo2 >= 95) {
          newInsights.push({
            id: 'spo2-good',
            condition: 'Optimal Saturation',
            impact: `Average SpO₂ ${Math.round(avgSpo2)}%. No hypoxic events detected.`,
            score: 'excellent',
            icon: '🫁'
          });
        }
      }
    }

    // 2. Cardiac Autonomic Neuropathy (CAN) check
    if (hrData.length > 0 && hrvData.length > 0) {
      const avgHr = hrData.reduce((acc, obj) => acc + obj.value, 0) / hrData.length;
      const lastHrv = hrvData[hrvData.length - 1]?.value || 0;

      if (avgHr > 85 && lastHrv < 30) {
        newInsights.push({
          id: 'can-warn',
          condition: 'Sympathetic Dominance',
          impact: `High resting HR (${Math.round(avgHr)}) & low HRV (${Math.round(lastHrv)}ms). Clinical marker for Cardiac Autonomic Neuropathy.`,
          score: 'critical',
          icon: '❤️'
        });
      } else if (lastHrv > 50) {
        newInsights.push({
          id: 'can-good',
          condition: 'Strong Vagal Tone',
          impact: `Healthy HRV (${Math.round(lastHrv)}ms) indicates good autonomic flexibility and recovery.`,
          score: 'good',
          icon: '❤️'
        });
      } else {
        newInsights.push({
          id: 'can-fair',
          condition: 'Diminished Autonomic Tone',
          impact: `HRV is borderline (${Math.round(lastHrv)}ms). Monitor for signs of systemic metabolic stress.`,
          score: 'fair',
          icon: '📉'
        });
      }
    }

    // 3. Hypertension Target Check
    if (bpData.length > 0) {
      const validBP = bpData.filter(d => d.systolic !== null && d.diastolic !== null);
      if (validBP.length > 0) {
        const avgSys = validBP.reduce((acc, obj) => acc + (obj.systolic as number), 0) / validBP.length;
        const avgDia = validBP.reduce((acc, obj) => acc + (obj.diastolic as number), 0) / validBP.length;

        if (avgSys > 130 || avgDia > 80) {
          newInsights.push({
            id: 'bp-warn',
            condition: 'Elevated Vascular Pressure',
            impact: `Avg ${Math.round(avgSys)}/${Math.round(avgDia)} mmHg. Above the ADA strict diabetic target of 130/80.`,
            score: 'fair',
            icon: '🩸'
          });
        } else {
          newInsights.push({
            id: 'bp-opt',
            condition: 'Normotensive Target Met',
            impact: `Avg ${Math.round(avgSys)}/${Math.round(avgDia)} mmHg. Well within cardioprotective thresholds.`,
            score: 'excellent',
            icon: '🩸'
          });
        }
      }
    }

    // Fallbacks if data is empty but not loading
    if (newInsights.length === 0) {
      newInsights.push({
        id: 'no-data',
        condition: 'Awaiting Vitals',
        impact: 'Insufficient wearable data to generate cardiometabolic insights today.',
        score: 'fair',
        icon: '⌚'
      });
    }

    // Sort: Critical -> Fair -> Good -> Excellent
    const PRIORITY = { 'critical': 0, 'fair': 1, 'good': 2, 'excellent': 3 };
    newInsights.sort((a, b) => PRIORITY[a.score] - PRIORITY[b.score]);

    setInsights(newInsights);
  }, [hrData, hrvData, spo2Data, bpData, isLoading]);

  if (isLoading) {
    return (
      <div className="cmi-container cmi-loading">
        <div className="cmi-spinner"></div>
        <span>Synthesizing vital arrays...</span>
      </div>
    );
  }

  return (
    <div className="cmi-container">
      <div className="cmi-header">
        <div className="cmi-title-row">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 12h-4l-3 9L9 3l-3 9H2"></path>
          </svg>
          <h3>Cardiometabolic Intelligence</h3>
        </div>
        <p>Real-time clinical synthesis of microvascular and autonomic tone from wearable arrays.</p>
      </div>

      <div className="cmi-scroll-track">
        {insights.map(item => (
          <div key={item.id} className={`cmi-card cmi-card--${item.score}`}>
            <div className="cmi-card-top">
              <span className="cmi-icon">{item.icon}</span>
              <span className="cmi-condition">{item.condition}</span>
            </div>
            <div className="cmi-card-impact">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="5" y1="12" x2="19" y2="12"></line>
                <polyline points="12 5 19 12 12 19"></polyline>
              </svg>
              <span>{item.impact}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
