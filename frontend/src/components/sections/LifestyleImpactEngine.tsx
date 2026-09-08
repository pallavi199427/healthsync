import { useEffect, useState } from 'react';
import { fetchGlucoseMetrics, fetchStepsData, fetchSleepData } from '../../services/healthMetricsApi';
import './LifestyleImpactEngine.css';

interface LifestyleImpactEngineProps {
  userId: string;
  selectedDate: string;
}

interface ClinicalInsight {
  id: string;
  condition: string;
  observation: string;
  mechanism: string;
  recommendation: string;
  score: 'Excellent' | 'Good' | 'Fair' | 'Critical';
  icon: string;
}

export function LifestyleImpactEngine({ userId, selectedDate }: LifestyleImpactEngineProps) {
  const [loading, setLoading] = useState(true);
  const [insights, setInsights] = useState<ClinicalInsight[]>([]);

  useEffect(() => {
    async function loadCorrelations() {
      setLoading(true);
      try {
        const endDate = selectedDate;
        const startDate = new Date(new Date(selectedDate).getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        
        const [glucoseRes, stepsRes, sleepRes] = await Promise.all([
          fetchGlucoseMetrics({ userId, startDate, endDate }),
          fetchStepsData({ userId, startDate, endDate }),
          fetchSleepData({ userId, startDate, endDate })
        ]);

        const newInsights: ClinicalInsight[] = [];

        const hasSteps = stepsRes.readings && stepsRes.readings.length > 0;
        const hasSleep = sleepRes.readings && sleepRes.readings.length > 0;

        if (!hasSteps && !hasSleep) {
          newInsights.push({
            id: 'no-data',
            condition: 'Data Deficit / Awaiting Sync',
            observation: 'No significant wearable lifestyle data (sleep/activity) detected in the selected timeframe.',
            mechanism: 'System is currently unable to mathematically cross-reference glucose variability against behavioral domains.',
            recommendation: 'Advise patient to wear and synchronize their smartwatch/pedometer to unlock lifestyle decision support.',
            score: 'Fair',
            icon: '📡'
          });
          setInsights(newInsights);
          return;
        }

        if (hasSteps) {
          const stepDays = stepsRes.readings.reduce((acc, r) => {
            const d = r.timestamp.split('T')[0];
            acc[d] = (acc[d] || 0) + r.value;
            return acc;
          }, {} as Record<string, number>);

          let highStepTir = 0; let highStepCount = 0;
          let lowStepTir = 0; let lowStepCount = 0;

          const dailyTIR = glucoseRes.timeInRange.daily || [];
          dailyTIR.forEach((d: any) => {
            const steps = stepDays[d.date] || 0;
            if (steps > 8000) { highStepTir += d.tir; highStepCount++; } 
            else if (steps < 4000 && steps > 0) { lowStepTir += d.tir; lowStepCount++; }
          });

          if (highStepCount > 0 && lowStepCount > 0) {
            const avgHigh = Math.round(highStepTir / highStepCount);
            const avgLow = Math.round(lowStepTir / lowStepCount);
            
            if (avgHigh > avgLow) {
               newInsights.push({
                 id: 'act-1',
                 condition: 'High Activity Volume (>8k steps)',
                 observation: `Patient averaged a ${avgHigh}% TIR on active days (>8k) versus ${avgLow}% on sedentary days (<4k).`,
                 mechanism: 'Mechanically increases insulin-independent GLUT4 activity, significantly boosting glycemic control strictly via movement.',
                 recommendation: 'Maintain >8,000 steps daily to preserve metabolic flexibility.',
                 score: 'Excellent',
                 icon: '🚶‍♂️'
               });
            }
          }
        }

        if (hasSleep) {
          const sleepDays = sleepRes.readings.reduce((acc, r: any) => {
            const d = r.timestamp.split('T')[0];
            const start = new Date(r.timestamp).getTime();
            const end = r.end_timestamp ? new Date(r.end_timestamp).getTime() : start + (60 * 60 * 1000); // Assume 1 hr if no end
            const mins = (end - start) / (1000 * 60);
            acc[d] = (acc[d] || 0) + mins;
            return acc;
          }, {} as Record<string, number>);

          const sleepVals: number[] = Object.values(sleepDays) as number[];
          if (sleepVals.length > 0) {
            const avgSleepMinutes = sleepVals.reduce((a, b) => a + b, 0) / sleepVals.length;
            
            // Assuming the API returns minutes, >420 mins = 7 hours
            if (avgSleepMinutes > 420) {
              newInsights.push({
                id: 'sleep-1',
                condition: 'Consolidated Sleep Architecture',
                observation: `Patient consistently averaged ${Math.round(avgSleepMinutes/60)} hours of sleep.`,
                mechanism: 'Sufficient sleep architecture heavily blunts nocturnal counter-regulatory hormones (cortisol), stabilizing the fasting baseline.',
                recommendation: 'Continue stringent sleep hygiene routines.',
                score: 'Good',
                icon: '🌙'
              });
            } else if (avgSleepMinutes < 360) {
              // Less than 6 hours
              newInsights.push({
                id: 'sleep-2',
                condition: 'Sleep Deprivation / Fragmentation',
                observation: `Patient averaged only ${Math.round(avgSleepMinutes/60)} hours of sleep.`,
                mechanism: 'Sleep deficit hyperactivates the HPA-axis (cortisol surge), causing acute morning insulin resistance.',
                recommendation: 'Screen for sleep apnea and prioritize extending sleep duration past 7 hours.',
                score: 'Fair',
                icon: '⚠️'
              });
            }
          }
        }

        if (newInsights.length === 0) {
          newInsights.push({
            id: 'insufficient-variance',
            condition: 'Baseline Analysis',
            observation: 'Patient has partial lifestyle data, but no strong correlation with glucose variance was mathematically detected.',
            mechanism: 'Glycemic control is seemingly independent of step/sleep variations this month.',
            recommendation: 'Focus directly on nutritional interventions or pharmacologic titration.',
            score: 'Good',
            icon: '📊'
          });
        }

        setInsights(newInsights);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    loadCorrelations();
  }, [userId, selectedDate]);

  if (loading) {
    return (
      <div className="lie-container lie-loading">
        <div className="lie-spinner"></div>
        <span>Analyzing lifestyle correlations...</span>
      </div>
    );
  }

  return (
    <div className="lie-container">
      <div className="lie-header">
        <div className="lie-title-row">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--r365-brand)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
          </svg>
          <h3>Lifestyle Clinical Insights</h3>
        </div>
        <p>AI-discovered metabolic correlations translated to Clinical Decision Support (CDS) notes</p>
      </div>

      <div className="lie-grid">
        {insights.map(item => (
          <div key={item.id} className={`lie-clinical-card lie-score-${item.score.toLowerCase()}`}>
            <div className="lie-card-header">
              <span className="lie-icon-box">{item.icon}</span>
              <h4>{item.condition}</h4>
            </div>
            
            <div className="lie-body">
              <div className="lie-row">
                <span className="lie-label">Observation:</span>
                <p>{item.observation}</p>
              </div>
              <div className="lie-row">
                <span className="lie-label">Mechanism:</span>
                <p className="lie-mechanism-text">{item.mechanism}</p>
              </div>
            </div>

            <div className="lie-rx">
              <span className="lie-rx-badge">Rx / Plan</span>
              <p>{item.recommendation}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
