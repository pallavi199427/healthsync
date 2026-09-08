import './EndocrinologistCrux.css';
import type { AGPData } from '../../services/healthMetricsApi';

interface AGPPatternFinding {
  type: 'dawn' | 'nocturnal_hypo' | 'postprandial' | 'variability';
  severity: 'info' | 'warning' | 'alert';
  text: string;
  citation: string;
}

function analyzeAGPPatterns(agpData: AGPData): AGPPatternFinding[] {
  const findings: AGPPatternFinding[] = [];
  const { timePoints, percentiles } = agpData;
  if (!timePoints.length) return findings;

  const getIdx = (hour: number) => {
    const idx = timePoints.findIndex(t => t >= hour);
    return idx === -1 ? timePoints.length - 1 : idx;
  };

  // Dawn phenomenon: trough 2–4AM then rise by 6–9AM >30 mg/dL
  const troughIdxStart = getIdx(2);
  const troughIdxEnd = getIdx(4);
  const peakIdxStart = getIdx(6);
  const peakIdxEnd = getIdx(9);

  const overnightMedians = percentiles.median.slice(troughIdxStart, troughIdxEnd + 1);
  const morningMedians = percentiles.median.slice(peakIdxStart, peakIdxEnd + 1);

  if (overnightMedians.length && morningMedians.length) {
    const trough = Math.min(...overnightMedians);
    const morningPeak = Math.max(...morningMedians);
    const rise = morningPeak - trough;
    if (rise > 30) {
      findings.push({
        type: 'dawn',
        severity: rise > 50 ? 'alert' : 'warning',
        text: `Dawn phenomenon detected: fasting glucose rises ~${Math.round(rise)} mg/dL between 3AM–7AM, consistent with hepatic glucose output during cortisol surge (trough ${Math.round(trough)} → peak ${Math.round(morningPeak)} mg/dL).`,
        citation: 'Monnier L, et al. Diabetes Care. 2013;36(12):e196.'
      });
    }
  }

  // Nocturnal hypoglycemia: p25 <70 mg/dL between midnight and 6AM
  const noctIdxEnd = getIdx(6);
  const noctP25 = percentiles.p25.slice(0, noctIdxEnd + 1);
  const minNoctP25 = Math.min(...noctP25);
  if (minNoctP25 < 70) {
    const dipHourIdx = noctP25.indexOf(minNoctP25);
    const dipHour = timePoints[dipHourIdx];
    const fmt = (h: number) => h === 0 ? '12AM' : `${h < 12 ? h : h - 12}${h < 12 ? 'AM' : 'PM'}`;
    findings.push({
      type: 'nocturnal_hypo',
      severity: minNoctP25 < 54 ? 'alert' : 'warning',
      text: `Nocturnal hypoglycemia risk: 25th percentile dips to ${Math.round(minNoctP25)} mg/dL around ${fmt(dipHour)}. Nocturnal TBR >1% is clinically actionable and warrants basal review.`,
      citation: 'Battelino T, et al. Diabetes Care. 2019;42(8):1593–1603.'
    });
  }

  // Post-prandial spike windows
  const mealWindows = [
    { name: 'Breakfast (8–10AM)', start: 8, end: 10 },
    { name: 'Lunch (12–2PM)', start: 12, end: 14 },
    { name: 'Dinner (6–9PM)', start: 18, end: 21 },
  ];

  let worstMeal = { name: '', peak: 0, iqr: 0 };
  mealWindows.forEach(({ name, start, end }) => {
    const s = getIdx(start);
    const e = getIdx(end);
    const slice = percentiles.p75.slice(s, e + 1);
    const medSlice = percentiles.median.slice(s, e + 1);
    const p25Slice = percentiles.p25.slice(s, e + 1);
    if (!slice.length) return;
    const peakIdx = slice.indexOf(Math.max(...slice));
    const peak = medSlice[peakIdx] ?? 0;
    const iqr = (slice[peakIdx] ?? 0) - (p25Slice[peakIdx] ?? 0);
    if (peak > worstMeal.peak) worstMeal = { name, peak, iqr };
  });

  if (worstMeal.peak > 0) {
    const variabilityLabel = worstMeal.iqr > 60 ? 'high' : worstMeal.iqr > 35 ? 'moderate' : 'low';
    findings.push({
      type: 'postprandial',
      severity: worstMeal.peak > 200 ? 'warning' : 'info',
      text: `Largest post-prandial excursion: ${worstMeal.name} — median peaks at ${Math.round(worstMeal.peak)} mg/dL with ${variabilityLabel} IQR width (${Math.round(worstMeal.iqr)} mg/dL), indicating ${variabilityLabel} meal-time glycemic variability.`,
      citation: 'Danne T, et al. Diabetes Care. 2017;40(12):1631–1640.'
    });
  }

  // Overall IQR variability width
  const iqrWidths = percentiles.p75.map((p75, i) => p75 - percentiles.p25[i]);
  const meanIQR = iqrWidths.reduce((a, b) => a + b, 0) / iqrWidths.length;
  findings.push({
    type: 'variability',
    severity: meanIQR > 60 ? 'warning' : 'info',
    text: meanIQR > 60
      ? `Wide mean IQR (${Math.round(meanIQR)} mg/dL) across the 24-hour profile indicates unpredictable, volatile glucose behavior — a strong predictor of hypoglycemic risk.`
      : `Narrow mean IQR (${Math.round(meanIQR)} mg/dL) across the 24-hour profile indicates stable, predictable glucose patterns — consistent with well-controlled glycemia.`,
    citation: 'Battelino T, et al. Diabetes Care. 2019;42(8):1593–1603.'
  });

  return findings;
}

interface EndocrinologistCruxProps {
  metrics: any;
  isOnInsulin?: boolean;
  isOnMedication?: boolean;
  targetThresholds?: any;
  agpData?: AGPData;
}

export function EndocrinologistCrux({ metrics, isOnInsulin, isOnMedication, targetThresholds, agpData }: EndocrinologistCruxProps) {
  if (!metrics) return null;

  const tir = metrics.timeInRange?.overall?.tir;
  const cv = metrics.averageGlucose?.overall?.cv;
  const spikes = metrics.mealSpikes?.overall?.totalSpikes || 0;
  const dips = metrics.glucoseDips?.overall?.totalDips || 0;

  if (tir === undefined || cv === undefined) return null;

  const targetTir = targetThresholds?.tir_target ?? 70;
  const targetCv = targetThresholds?.cv_target ?? 36;
  
  const assessmentParts: string[] = [];

  // General assessment
  if (tir >= targetTir) {
    assessmentParts.push(`Patient is currently maintaining adequate glycemic control (TIR ${tir.toFixed(1)}%), satisfying their specific target of >${targetTir}%.`);
  } else {
    assessmentParts.push(`Glycemic control is suboptimal (TIR ${tir.toFixed(1)}%), falling below their target of >${targetTir}%.`);
  }

  if (cv > targetCv) {
    assessmentParts.push(`However, extreme glycemic variability (CV ${cv.toFixed(1)}%) strongly predicts future hypoglycemic events, exceeding the >${targetCv}% stability ceiling.`);
  } else {
    assessmentParts.push(`Glycemic variability remains stable (CV ${cv.toFixed(1)}%, below the ${targetCv}% threshold).`);
  }

  if (dips > 0) {
    if (isOnInsulin) {
      assessmentParts.push(`Presence of ${dips} hypoglycemic dips warrants immediate review of basal insulin dosing.`);
    } else if (isOnMedication) {
      assessmentParts.push(`Presence of ${dips} hypoglycemic dips warrants review of current oral hypoglycemic agents (e.g., sulfonylureas).`);
    } else {
      assessmentParts.push(`Presence of ${dips} hypoglycemic dips suggests reactive hypoglycemia or excessive fasting windows.`);
    }
  }

  // Generate plan
  let plan = "";
  if (dips > 0) {
    if (isOnInsulin) {
      plan = "Prioritize reducing basal insulin to eliminate hypoglycemic dips. Once stabilized, address any post-prandial excursions.";
    } else {
      plan = "Prioritize eliminating hypoglycemic dips. Adjust nutritional fasting windows, check for reactive hypoglycemia, or review oral medication dosing.";
    }
  } else if (cv > targetCv && spikes > 5) {
    if (isOnInsulin) {
      plan = "Aggressively target mealtime insulin-to-carb ratios or encourage post-prandial movement to flatten severe spikes driving the variability.";
    } else {
      plan = "Aggressively target dietary carbohydrate loads or prescribe post-prandial movement to flatten severe spikes driving glycemic variability.";
    }
  } else if (tir < targetTir) {
    if (isOnInsulin) {
      plan = "Systematic upward titration of both basal and bolus insulin required to hit target TIR. Review lifestyle (sleep/activity) adherence.";
    } else if (isOnMedication) {
      plan = "Current oral therapy is unfortunately insufficient to meet clinical targets. Consider stepping up pharmacotherapy (e.g., GLP-1/SGLT2).";
    } else {
      plan = "Lifestyle interventions alone are insufficient to meet target. Strongly consider initiation of primary pharmacotherapy (e.g., Metformin).";
    }
  } else {
    plan = "Current therapy is highly effective given their specific clinical phenotype. Maintain current protocol and continue monitoring for any long-term metabolic changes.";
  }

  const agpFindings = agpData ? analyzeAGPPatterns(agpData) : [];

  const severityIcon = (s: AGPPatternFinding['severity']) => {
    if (s === 'alert') return '🔴';
    if (s === 'warning') return '🟡';
    return '🔵';
  };

  return (
    <div className="crux-container">
      <div className="crux-header">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
          <polyline points="10 9 9 9 8 9"></polyline>
        </svg>
        <h3>AI Clinical Decision Support Engine</h3>
      </div>
      <div className="crux-body">
        <div className="crux-section">
          <h5>1. Assessment</h5>
          <p>{assessmentParts.join(' ')}</p>
        </div>
        <div className="crux-section">
          <h5>2. Proposed Plan</h5>
          <p className="crux-rx">{plan}</p>
        </div>
        {agpFindings.length > 0 && (
          <div className="crux-section">
            <h5>3. AGP Pattern Analysis</h5>
            <div className="crux-agp-findings">
              {agpFindings.map((finding, i) => (
                <div key={i} className={`crux-finding crux-finding-${finding.severity}`}>
                  <div className="crux-finding-text">
                    <span className="crux-finding-icon">{severityIcon(finding.severity)}</span>
                    {finding.text}
                  </div>
                  <div className="crux-finding-citation">Ref: {finding.citation}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
