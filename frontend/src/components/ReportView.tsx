import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Droplets } from 'lucide-react';
import { API_CONFIG, apiUrl } from '../config/apiConfig';
import { ApiCallError, apiFetch, getApiAuthToken } from '../services/apiClient';
import ClinicalLabWorkbench from './ClinicalLabWorkbench';
import './ReportView.css';

interface ReportViewProps {
  userId: string | number;
}

// ── Types ──────────────────────────────────────────────────────────────
interface EligibilityData {
  can_proceed: boolean;
  patient_name: string;
  age_sex: string;
  exclusion_reasons: string[];
  picked_up_findings: string[];
}

interface ProcessedData {
  patient: { name: string; meta: string; reportDate: string };
  risk: { score: number; level: string; bucket: string; percentage: number; trend: string };
  rawData: Record<string, { value: number; unit?: string; indicator?: string }>;
  criticalMarkers: Array<{ name: string; fullName: string; value: number; unit: string; status: string; priority: number }>;
  priorityConditions: Array<{ name: string; description: string; priority: string; score: number; recommendations: string[]; markers: string[] }>;
  biomarkerCategories: Array<{ name: string; priority: string; statusText: string; score: number; markers: Array<{ marker: string; value: number; unit: string; indicator: string; normal_range?: string }>; summary: string; icons: Record<string, string> }>;
  pathways: Array<{ name: string; description: string; impact: string; percentage: number; markers: string[] }>;
  complications: Array<{ name: string; percentage: number; markers: string[] }>;
  insights: Array<{ title: string; content: string; type: string }>;
  overallStatus: { text: string; class: string };
  analyticDrivers: Record<string, { markers: Array<{ marker: string; value: number; unit: string; indicator: string }> }>;
}

// ── Constants ──────────────────────────────────────────────────────────
const MEDICAL_INSIGHTS = {
  CRITICAL_THRESHOLDS: {
    'HbA1c': { critical: 10, warning: 8, unit: '%', name: 'HbA1c' },
    'FASTING BLOOD SUGAR(GLUCOSE)': { critical: 200, warning: 140, unit: 'mg/dL', name: 'Glucose' },
    'AVERAGE BLOOD GLUCOSE (ABG)': { critical: 200, warning: 140, unit: 'mg/dL', name: 'Avg Glucose' },
    'HIGH SENSITIVITY C-REACTIVE PROTEIN (HS-CRP)': { critical: 10, warning: 3, unit: 'mg/L', name: 'CRP' },
    'HOMOCYSTEINE': { critical: 20, warning: 15, unit: 'μmol/L', name: 'Homocysteine' },
    'TSH - ULTRASENSITIVE': { critical: 5, warning: 3.5, unit: 'μIU/mL', name: 'TSH' },
  },
  CONDITIONS: {
    'Malabsorption Syndrome': { description: 'Poor absorption of nutrients indicating potential digestive system dysfunction.', priority: 'warning', recommendations: ['Consider digestive enzyme supplementation', 'Increase nutrient-dense foods', 'Monitor B12, D3, and mineral levels'] },
    'Protein-Energy Malnutrition': { description: 'Insufficient protein and caloric intake affecting metabolic health markers.', priority: 'warning', recommendations: ['Increase high-quality protein intake', 'Add healthy caloric sources', 'Consider nutritional counseling'] },
    'insulin_resistant': { description: 'Cellular resistance to insulin signaling affecting glucose metabolism.', priority: 'critical', recommendations: ['Implement low-glycemic diet', 'Increase physical activity', 'Consider insulin sensitizing medications'] },
  } as Record<string, { description: string; priority: string; recommendations: string[] }>,
  PATHWAYS: {
    'Polyol_pathway': { name: 'Polyol Pathway', description: 'Alternative glucose metabolism pathway activated during hyperglycemia', impact: 'Can lead to cellular osmotic damage and diabetic complications' },
    'AGE_pathway': { name: 'Advanced Glycation End Products', description: 'Protein glycation causing cellular and vascular damage', impact: 'Accelerates aging processes and increases complication risk' },
    'PKC_pathway': { name: 'Protein Kinase C Pathway', description: 'Cellular signaling disruption from metabolic dysfunction', impact: 'Contributes to vascular and neurological complications' },
    'Oxidative_stress_and_inflammation_Pathway': { name: 'Oxidative Stress & Inflammation', description: 'Increased reactive oxygen species and inflammatory mediators', impact: 'Systemic inflammation affecting cardiovascular and metabolic health' },
  } as Record<string, { name: string; description: string; impact: string }>,
};

const CATEGORY_ICONS: Record<string, string> = {
  'Blood Sugar Markers': '🩸',
  'Liver Markers': '🧪',
  'Kidney Markers': '🧫',
  'Cardiac Markers': '❤️',
  'Inflammatory Markers': '🔥',
  'Hematological Markers': '🧬',
  'Protein and Other Markers': '🥛',
  'Nutritional and Endocrine Markers': '⚖️',
  'Other': '📦',
};

// ── Data processing ────────────────────────────────────────────────────
function getRiskLevel(score: number) {
  if (score >= 7) return 'High Risk';
  if (score >= 4) return 'Moderate Risk';
  return 'Low Risk';
}
function getRiskBucket(score: number) {
  if (score >= 7) return 'high';
  if (score >= 4) return 'mod';
  return 'low';
}

function identifyCriticalMarkers(rawData: ProcessedData['rawData']) {
  const critical: ProcessedData['criticalMarkers'] = [];
  Object.entries(MEDICAL_INSIGHTS.CRITICAL_THRESHOLDS).forEach(([marker, thresholds]) => {
    const data = rawData[marker];
    if (data && typeof data.value === 'number') {
      let status = 'normal';
      if (data.value >= thresholds.critical) status = 'critical';
      else if (data.value >= thresholds.warning) status = 'warning';
      if (status !== 'normal') {
        critical.push({ name: thresholds.name, fullName: marker, value: data.value, unit: thresholds.unit, status, priority: status === 'critical' ? 1 : 2 });
      }
    }
  });
  return critical.sort((a, b) => a.priority - b.priority);
}

function processPriorityConditions(conditions: Record<string, { is_detected?: boolean; match_percentage?: number; matched_indicators?: string[]; description?: string; suggestion?: string }>, analysisResults: Record<string, unknown>) {
  const priority: ProcessedData['priorityConditions'] = [];
  Object.entries(conditions).forEach(([name, condition]) => {
    if (condition.is_detected) {
      const insights = MEDICAL_INSIGHTS.CONDITIONS[name] || { description: condition.description || 'Condition detected', priority: 'info', recommendations: [condition.suggestion || 'Consult provider'] };
      priority.push({ name, description: insights.description, priority: insights.priority, score: Math.round(condition.match_percentage || 0), recommendations: insights.recommendations, markers: condition.matched_indicators || [] });
    }
  });
  const phenotypes = (analysisResults?.phenotypes as Record<string, { match_percentage: number; matched_markers: string[] }>) || {};
  Object.entries(phenotypes).forEach(([name, data]) => {
    if (data.match_percentage >= 80 && name in MEDICAL_INSIGHTS.CONDITIONS) {
      const insights = MEDICAL_INSIGHTS.CONDITIONS[name];
      priority.push({ name: name.replace(/_/g, ' '), description: insights.description, priority: insights.priority, score: Math.round(data.match_percentage), recommendations: insights.recommendations, markers: data.matched_markers || [] });
    }
  });
  return priority.sort((a, b) => {
    const order: Record<string, number> = { critical: 1, warning: 2, info: 3 };
    return (order[a.priority] || 3) - (order[b.priority] || 3);
  }).slice(0, 5);
}

function processBiomarkerCategories(analyticDrivers: ProcessedData['analyticDrivers']): ProcessedData['biomarkerCategories'] {
  const categories: ProcessedData['biomarkerCategories'] = [];
  Object.entries(analyticDrivers).forEach(([catName, category]) => {
    if (!category.markers || !Array.isArray(category.markers)) return;
    let criticalCount = 0, warningCount = 0;
    category.markers.forEach(m => { if (m.indicator === 'RED') criticalCount++; else if (m.indicator === 'BLUE') warningCount++; });
    const totalMarkers = category.markers.length;
    let priority = 'normal', statusText = 'Normal Range';
    if (criticalCount > 0) { priority = 'critical'; statusText = `${criticalCount} Critical`; }
    else if (warningCount > 0) { priority = 'warning'; statusText = `${warningCount} Abnormal`; }
    const summary = criticalCount > 0 ? `${criticalCount} of ${totalMarkers} markers require immediate attention.` : warningCount > 0 ? `${warningCount} of ${totalMarkers} markers are outside normal range.` : `All ${totalMarkers} markers are within acceptable clinical ranges.`;
    categories.push({ name: catName, priority, statusText, score: Math.round(((criticalCount * 100) + (warningCount * 50)) / Math.max(totalMarkers, 1)), markers: category.markers, summary, icons: CATEGORY_ICONS });
  });
  return categories.sort((a, b) => {
    const order: Record<string, number> = { critical: 1, warning: 2, normal: 3 };
    return (order[a.priority] || 3) - (order[b.priority] || 3);
  });
}

function processPathways(pathways: Record<string, { match_percentage: number; matched_markers: string[] }>): ProcessedData['pathways'] {
  return Object.entries(pathways).map(([name, data]) => {
    const insights = MEDICAL_INSIGHTS.PATHWAYS[name] || { name: name.replace(/_/g, ' '), description: 'Analysis', impact: 'Monitor' };
    return { ...insights, percentage: Math.round(data.match_percentage || 0), markers: data.matched_markers || [] };
  }).sort((a, b) => b.percentage - a.percentage);
}

function processComplications(complications: Record<string, { match_percentage?: number; matched_markers?: string[] }>): ProcessedData['complications'] {
  return Object.entries(complications).map(([name, data]) => ({
    name: name.replace(/[/_]/g, ' '),
    percentage: Math.round(data.match_percentage || 0),
    markers: data.matched_markers || [],
  })).sort((a, b) => b.percentage - a.percentage);
}

function generateHealthInsights(analysis: Record<string, unknown>): ProcessedData['insights'] {
  const insights: ProcessedData['insights'] = [];
  const results = analysis.analysisResults as Record<string, unknown> || {};
  const riskScore = Number(results.overallRiskScore ?? 0);
  if (riskScore >= 7) insights.push({ title: 'High Risk Health Status', content: 'Multiple biomarkers indicate elevated health risks. Immediate medical consultation is strongly recommended.', type: 'critical' });
  else if (riskScore >= 4) insights.push({ title: 'Moderate Risk Detected', content: 'Several health markers warrant attention. Consider lifestyle modifications and regular monitoring.', type: 'warning' });
  const rawData = analysis.rawData as ProcessedData['rawData'] || {};
  const hba1c = rawData['HbA1c'];
  if (hba1c && hba1c.value > 7) insights.push({ title: 'Glucose Control Optimization', content: `HbA1c at ${hba1c.value}% indicates suboptimal glucose control. Review management strategy.`, type: 'warning' });
  const crp = rawData['HIGH SENSITIVITY C-REACTIVE PROTEIN (HS-CRP)'];
  if (crp && crp.value > 3) insights.push({ title: 'Inflammatory Response', content: `Elevated C-reactive protein (${crp.value} mg/L) suggests systemic inflammation.`, type: 'info' });
  return insights;
}

function processHealthData(analysis: Record<string, unknown>): ProcessedData {
  const patient = (analysis.patientInfo as Record<string, string>) || {};
  const rawData = (analysis.rawData as ProcessedData['rawData']) || {};
  const analysisResults = (analysis.analysisResults as Record<string, unknown>) || {};
  const conditions = (analysis.conditionsSummary as Record<string, { is_detected?: boolean; match_percentage?: number; matched_indicators?: string[] }>) || {};
  const analyticDrivers = (analysis.analyticDrivers as ProcessedData['analyticDrivers']) || {};
  const riskScore = Number((analysisResults.overallRiskScore as number) ?? 0);

  return {
    patient: { name: patient.name || 'Patient', meta: patient.age_sex || 'Unknown', reportDate: (analysis.reportDate as string) || patient.report_date || '' },
    risk: { score: riskScore, level: getRiskLevel(riskScore), bucket: getRiskBucket(riskScore), percentage: Math.min(100, (riskScore / 10) * 100), trend: 'stable' },
    rawData,
    criticalMarkers: identifyCriticalMarkers(rawData),
    priorityConditions: processPriorityConditions(conditions, analysisResults),
    biomarkerCategories: processBiomarkerCategories(analyticDrivers),
    pathways: processPathways((analysisResults.pathways as Record<string, { match_percentage: number; matched_markers: string[] }>) || {}),
    complications: processComplications((analysisResults.complications as Record<string, { match_percentage?: number; matched_markers?: string[] }>) || {}),
    insights: generateHealthInsights(analysis),
    overallStatus: (() => {
      const criticalMarkers = identifyCriticalMarkers(rawData);
      const hasCritical = criticalMarkers.some(m => m.status === 'critical');
      const detectedConditions = Object.values(conditions).filter(c => c.is_detected);
      const hasCriticalConditions = detectedConditions.some(c => (c.match_percentage || 0) >= 80);
      if (hasCritical || hasCriticalConditions || riskScore >= 7) return { text: 'Requires Immediate Attention', class: 'critical' };
      if (criticalMarkers.length > 0 || detectedConditions.length > 0 || riskScore >= 4) return { text: 'Monitoring Recommended', class: 'warning' };
      return { text: 'Generally Stable', class: 'stable' };
    })(),
    analyticDrivers,
  };
}

// ── Modal type ─────────────────────────────────────────────────────────
interface ModalState {
  title: string;
  icon: string;
  content: React.ReactNode;
}

// ── Sub-components ─────────────────────────────────────────────────────

function Metric({ rawData, markerKey, unit, isSecondary = false, label = '' }: {
  rawData: ProcessedData['rawData'];
  markerKey: string;
  unit: string;
  isSecondary?: boolean;
  label?: string;
}) {
  const marker = rawData[markerKey];
  if (marker && typeof marker.value === 'number') {
    const value = marker.unit === '%' ? marker.value.toFixed(1) : Math.round(marker.value);
    const displayUnit = marker.unit || unit || '';
    const status = marker.indicator === 'RED' ? 'critical' : marker.indicator === 'BLUE' ? 'warning' : '';
    return (
      <div className={`${isSecondary ? 'metric-secondary' : 'metric-primary'} ${status}`}>
        <span className="metric-label-inline">{label}</span>
        <span className="rpt-metric-val">{value} {displayUnit}</span>
      </div>
    );
  }
  return <div className={isSecondary ? 'metric-secondary' : 'metric-primary'}>N/A</div>;
}

function ReportHeader({ data, onAddReport }: { data: ProcessedData; onAddReport: () => void }) {
  const gaugeRef = useRef<SVGCircleElement>(null);

  let criticalCount = 0, warningCount = 0, normalCount = 0;
  Object.values(data.analyticDrivers).forEach(category => {
    (category.markers || []).forEach(marker => {
      const ind = (marker.indicator || '').toUpperCase();
      if (ind === 'RED') criticalCount++;
      else if (ind === 'BLUE') warningCount++;
      else if (ind === 'WHITE') normalCount++;
    });
  });

  const reportDate = data.patient.reportDate
    ? new Date(data.patient.reportDate).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
    : 'Unknown Date';

  useEffect(() => {
    const gauge = gaugeRef.current;
    if (!gauge) return;
    const circumference = 2 * Math.PI * 15.915;
    gauge.style.strokeDasharray = `${circumference} ${circumference}`;
    gauge.style.strokeDashoffset = String(circumference - (data.risk.percentage / 100) * circumference);
    gauge.classList.remove('moderate', 'high');
    if (data.risk.bucket === 'mod') gauge.classList.add('moderate');
    if (data.risk.bucket === 'high') gauge.classList.add('high');
  }, [data.risk]);

  const hba1cIndicator = data.rawData['HbA1c']?.indicator;
  const crpIndicator = data.rawData['HIGH SENSITIVITY C-REACTIVE PROTEIN (HS-CRP)']?.indicator;
  const hdlIndicator = data.rawData['HDL CHOLESTEROL - DIRECT']?.indicator;

  return (
    <header className="medical-header">
      {criticalCount > 0 && (
        <div className="emergency-alert-bar">
          <div className="emergency-content">
            <span className="emergency-icon">⚠️</span>
            <span>{criticalCount} critical {criticalCount === 1 ? 'value' : 'values'} detected</span>
            <span className="emergency-action">Consult physician immediately</span>
          </div>
        </div>
      )}
      <div className="primary-header">
        <div className="patient-identity">
          <div className="patient-primary">
            <div className="patient-name">{data.patient.name}</div>
            <div className="patient-details">{data.patient.meta}</div>
          </div>
          <div className="report-info">
            <div className="report-date">{reportDate}</div>
            <div className={`overall-assessment ${data.overallStatus.class}`}>{data.overallStatus.text}</div>
            <button className="add-report-btn-inline" onClick={onAddReport}>
              <span className="btn-icon">🧪</span> Add Lab Data
            </button>
          </div>
        </div>
        <div className="risk-hub">
          <div className="risk-visual">
            <svg className="risk-gauge" viewBox="0 0 42 42">
              <circle className="gauge-bg" cx="21" cy="21" r="15.915" />
              <circle ref={gaugeRef} className="gauge-progress" cx="21" cy="21" r="15.915" strokeDasharray="0 100" />
            </svg>
            <div className="risk-center">
              <div className="risk-value">{data.risk.score.toFixed(1)}</div>
              <div className="risk-label">Risk</div>
            </div>
          </div>
          <div className="risk-context">
            <div className="risk-level">{data.risk.level}</div>
            <div className="trend-indicator">Trend: {data.risk.trend}</div>
          </div>
        </div>
      </div>
      <div className="metrics-bar">
        <div className="metrics-grid">
          <div className={`metric-group glucose-group ${hba1cIndicator === 'RED' ? 'critical' : hba1cIndicator === 'BLUE' ? 'warning' : ''}`}>
            <div className="metric-label">Glucose Control</div>
            <div className="metric-values">
              <Metric rawData={data.rawData} markerKey="HbA1c" unit="%" label="HbA1c" />
              <Metric rawData={data.rawData} markerKey="FASTING BLOOD SUGAR(GLUCOSE)" unit="mg/dL" isSecondary label="Fasting Glucose" />
            </div>
          </div>
          <div className={`metric-group inflammation-group ${crpIndicator === 'RED' ? 'critical' : ''}`}>
            <div className="metric-label">Inflammation</div>
            <div className="metric-values">
              <Metric rawData={data.rawData} markerKey="HIGH SENSITIVITY C-REACTIVE PROTEIN (HS-CRP)" unit="mg/L" label="CRP" />
              <Metric rawData={data.rawData} markerKey="ERYTHROCYTE SEDIMENTATION RATE (ESR)" unit="mm/hr" isSecondary label="ESR" />
            </div>
          </div>
          <div className={`metric-group cardiovascular-group ${hdlIndicator === 'RED' ? 'critical' : ''}`}>
            <div className="metric-label">Heart Health</div>
            <div className="metric-values">
              <Metric rawData={data.rawData} markerKey="HDL CHOLESTEROL - DIRECT" unit="mg/dL" label="HDL" />
              <Metric rawData={data.rawData} markerKey="HOMOCYSTEINE" unit="μmol/L" isSecondary label="Homocysteine" />
            </div>
          </div>
          <div className="metric-group alerts-group">
            <div className="metric-label">Status</div>
            <div className="status-indicators">
              <div className="status-critical">{criticalCount}</div>
              <div className="status-warning">{warningCount}</div>
              <div className="status-normal">{normalCount}</div>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}

function EligibilityCard({ elig }: { elig: EligibilityData }) {
  const statusClass = elig.can_proceed ? 'eligible' : 'not-eligible';
  const statusIcon  = elig.can_proceed ? '✅' : '🚫';
  const statusText  = elig.can_proceed ? 'Eligible for Program' : 'Not Currently Eligible';

  const normal  = elig.picked_up_findings.filter(f => f.startsWith('✅'));
  const flagged = elig.picked_up_findings.filter(f => f.startsWith('🔴'));
  const missing = elig.picked_up_findings.filter(f => f.startsWith('⚪'));

  return (
    <div className={`elig-card ${statusClass}`}>
      <div className="elig-card-top">
        <div className={`elig-status-pill ${statusClass}`}>
          <span className="elig-status-icon">{statusIcon}</span>
          <span className="elig-status-text">{statusText}</span>
        </div>
        {elig.exclusion_reasons.length > 0 && (
          <div className="elig-excl-row">
            {elig.exclusion_reasons.map((r, i) => (
              <span key={i} className="elig-excl-tag">{r}</span>
            ))}
          </div>
        )}
      </div>
      <details className="elig-details">
        <summary className="elig-summary">🔬 View screening findings ({elig.picked_up_findings.length})</summary>
        <div className="elig-findings-wrap">
          <div className="elig-findings-grid">
            {flagged.map((f, i) => <div key={i} className="elig-finding flagged">{f}</div>)}
            {normal.map((f, i)  => <div key={i} className="elig-finding normal">{f}</div>)}
            {missing.map((f, i) => <div key={i} className="elig-finding missing">{f}</div>)}
          </div>
          <div className="elig-legend">
            <span className="elig-legend-item"><span className="elig-dot flagged" />Exclusion flag</span>
            <span className="elig-legend-item"><span className="elig-dot normal" />Within range</span>
            <span className="elig-legend-item"><span className="elig-dot missing" />Data missing</span>
          </div>
        </div>
      </details>
    </div>
  );
}

function PriorityConditions({ data, onConditionClick }: {
  data: ProcessedData;
  onConditionClick: (c: ProcessedData['priorityConditions'][0]) => void;
}) {
  return (
    <section className="styled-section">
      <div className="section-title"><span className="title-icon">⚡</span>Priority Health Conditions</div>
      <div className="priority-grid">
        {data.priorityConditions.length === 0 ? (
          <div className="no-conditions">
            <div className="no-conditions-inner">
              <div className="no-conditions-check">✓</div>
              <div className="no-conditions-title">No Priority Conditions Detected</div>
              <div className="no-conditions-sub">All analyzed conditions are within acceptable ranges</div>
            </div>
          </div>
        ) : (
          data.priorityConditions.slice(0, 3).map((c, i) => (
            <div key={i} className={`priority-condition ${c.priority}`} onClick={() => onConditionClick(c)}>
              <div className="condition-header">
                <div className="condition-name">{c.name}</div>
                <div className={`condition-score ${c.priority}`}>{c.score}%</div>
              </div>
              <div className="condition-description">{c.description}</div>
              <div className="condition-markers">
                {c.markers.slice(0, 3).map((m, j) => <span key={j} className="condition-marker">{m}</span>)}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function BiomarkerAnalysis({ data, onCategoryClick }: {
  data: ProcessedData;
  onCategoryClick: (cat: ProcessedData['biomarkerCategories'][0]) => void;
}) {
  const critical = data.biomarkerCategories.filter(c => c.priority === 'critical').length;
  const warning  = data.biomarkerCategories.filter(c => c.priority === 'warning').length;
  const summaryText = critical > 0 ? `${critical} categories need attention` : warning > 0 ? `${warning} categories to monitor` : 'All categories normal';

  return (
    <section className="styled-section">
      <div className="section-title">
        <span className="title-icon">🧬</span>Biomarker Analysis
        <div className="section-summary">{summaryText}</div>
      </div>
      <div className="biomarker-grid">
        {data.biomarkerCategories.map((cat, i) => (
          <div key={i} className={`biomarker-card ${cat.priority}`} onClick={() => onCategoryClick(cat)}>
            <div className="card-icon">{cat.icons[cat.name] || '📊'}</div>
            <div className="card-name">{cat.name}</div>
            <div className="card-status">
              <span className={`dot ${cat.priority === 'critical' ? 'high' : cat.priority === 'warning' ? 'mod' : 'ok'}`} />
              {cat.statusText}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function MetabolicPathways({ data, onPathwayClick }: {
  data: ProcessedData;
  onPathwayClick: (p: ProcessedData['pathways'][0]) => void;
}) {
  return (
    <section className="styled-section">
      <div className="section-title"><span className="title-icon">🔥</span>Metabolic Pathways</div>
      <div className="pathways-enhanced">
        {data.pathways.slice(0, 4).map((p, i) => (
          <div key={i} className="pathway-item" onClick={() => onPathwayClick(p)}>
            <div className="pathway-header">
              <div className="pathway-name">{p.name}</div>
              <div className="pathway-percentage">{p.percentage}%</div>
            </div>
            <div className="pathway-progress">
              <div className="pathway-progress-bar" style={{ width: `${p.percentage}%` }} />
            </div>
            <div className="pathway-description">{p.description}</div>
            <div className="pathway-markers">
              {p.markers.slice(0, 3).map((m, j) => <span key={j} className="pathway-marker">{m}</span>)}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ComplicationRisk({ data, onComplicationClick }: {
  data: ProcessedData;
  onComplicationClick: (c: ProcessedData['complications'][0]) => void;
}) {
  return (
    <section className="styled-section">
      <div className="section-title"><span className="title-icon">🎯</span>Complication Risk Assessment</div>
      <div className="complications-matrix">
        {data.complications.slice(0, 4).map((c, i) => {
          const riskClass = c.percentage >= 70 ? 'high-risk' : c.percentage >= 40 ? 'moderate-risk' : 'low-risk';
          return (
            <div key={i} className={`complication-card ${riskClass}`} onClick={() => onComplicationClick(c)}>
              <div className="complication-name">{c.name}</div>
              <div className={`complication-percentage ${riskClass}`}>{c.percentage}%</div>
              <div className="complication-risk-label">{riskClass.replace('-', ' ')}</div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function HealthInsights({ data }: { data: ProcessedData }) {
  return (
    <section className="styled-section">
      <div className="section-title"><span className="title-icon">💡</span>Key Insights & Recommendations</div>
      <div className="insights-grid">
        {!data.insights || data.insights.length === 0 ? (
          <div className="no-insights">
            <div className="no-insights-inner">
              <div className="no-insights-check">✓</div>
              <div className="no-insights-title">No Additional Insights</div>
            </div>
          </div>
        ) : (
          data.insights.map((ins, i) => (
            <div key={i} className={`insight-card ${ins.type}`}>
              <div className="insight-title">{ins.title}</div>
              <div className="insight-content">{ins.content}</div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

// ── Modal content builders (return JSX) ───────────────────────────────
function ConditionModalContent({ condition }: { condition: ProcessedData['priorityConditions'][0] }) {
  return (
    <>
      <div className="modal-section">
        <div className={`modal-score-badge ${condition.priority}`}>{condition.score}% Match</div>
        <div className="modal-description">{condition.description}</div>
      </div>
      {condition.markers.length > 0 && (
        <div className="modal-section">
          <div className="modal-section-title">🔬 Matched Markers</div>
          <div className="modal-tags">
            {condition.markers.map((m, i) => <span key={i} className="modal-tag">{m}</span>)}
          </div>
        </div>
      )}
      {condition.recommendations.length > 0 && (
        <div className="modal-section">
          <div className="modal-section-title">💡 Recommendations</div>
          <ul className="modal-recommendations">
            {condition.recommendations.map((r, i) => <li key={i} className="modal-recommendation">{r}</li>)}
          </ul>
        </div>
      )}
    </>
  );
}

function BiomarkerModalContent({ category }: { category: ProcessedData['biomarkerCategories'][0] }) {
  return (
    <>
      <div className="modal-section">
        <div className="modal-description">{category.summary}</div>
      </div>
      {category.markers.length > 0 && (
        <div className="modal-section">
          <div className="modal-section-title">📊 Detailed Markers</div>
          <div className="modal-marker-list">
            {category.markers.map((m, i) => {
              const status = m.indicator === 'RED' ? 'critical' : m.indicator === 'BLUE' ? 'warning' : 'normal';
              return (
                <div key={i} className={`modal-marker-item ${status}`}>
                  <div className="modal-marker-name">{m.marker}</div>
                  <div className="modal-marker-value">{m.value ?? 'N/A'} {m.unit || ''}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

function PathwayModalContent({ pathway }: { pathway: ProcessedData['pathways'][0] }) {
  return (
    <>
      <div className="modal-section">
        <div className="modal-score-badge info">{pathway.percentage}% Activity</div>
        <div className="modal-description">{pathway.description}</div>
      </div>
      {pathway.impact && (
        <div className="modal-section">
          <div className="modal-section-title">⚠️ Clinical Impact</div>
          <div className="modal-description">{pathway.impact}</div>
        </div>
      )}
      {pathway.markers.length > 0 && (
        <div className="modal-section">
          <div className="modal-section-title">🔬 Related Markers</div>
          <div className="modal-tags">
            {pathway.markers.map((m, i) => <span key={i} className="modal-tag">{m}</span>)}
          </div>
        </div>
      )}
    </>
  );
}

function ComplicationModalContent({ complication }: { complication: ProcessedData['complications'][0] }) {
  const riskLevel = complication.percentage >= 70 ? 'High Risk' : complication.percentage >= 40 ? 'Moderate Risk' : 'Low Risk';
  const riskClass = complication.percentage >= 70 ? 'critical' : complication.percentage >= 40 ? 'warning' : 'info';
  return (
    <>
      <div className="modal-section">
        <div className={`modal-score-badge ${riskClass}`}>{complication.percentage}% Risk</div>
        <div className="modal-description">
          This complication has a <strong>{riskLevel.toLowerCase()}</strong> probability based on your current biomarker profile.
        </div>
      </div>
      {complication.markers.length > 0 && (
        <div className="modal-section">
          <div className="modal-section-title">🔬 Risk Factors</div>
          <div className="modal-tags">
            {complication.markers.map((m, i) => <span key={i} className="modal-tag">{m}</span>)}
          </div>
        </div>
      )}
      <div className="modal-section">
        <div className="modal-section-title">💡 Prevention Strategies</div>
        <ul className="modal-recommendations">
          <li className="modal-recommendation">Regular monitoring of relevant biomarkers</li>
          <li className="modal-recommendation">Maintain optimal metabolic control</li>
          <li className="modal-recommendation">Discuss risk mitigation with your healthcare provider</li>
        </ul>
      </div>
    </>
  );
}

// ── Modal overlay ──────────────────────────────────────────────────────
function ReportModal({ modal, onClose }: { modal: ModalState; onClose: () => void }) {
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  return (
    <div className="rpt-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-content">
        <div className="modal-header">
          <div className="modal-title">
            <span className="modal-title-icon">{modal.icon}</span>
            {modal.title}
          </div>
          <button className="modal-close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">{modal.content}</div>
      </div>
    </div>
  );
}

// ── Types ──────────────────────────────────────────────────────────────
interface ReportListItem {
  id: number;
  report_date: string | null;
  generated_at: string | null;
}

// ── Main component ─────────────────────────────────────────────────────
const ReportView: React.FC<ReportViewProps> = ({ userId }) => {
  const [data, setData] = useState<ProcessedData | null>(null);
  const [eligibility, setEligibility] = useState<EligibilityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [noReport, setNoReport] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isWorkbenchOpen, setIsWorkbenchOpen] = useState(false);
  const [reportList, setReportList] = useState<ReportListItem[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<number | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);

  const loadData = useCallback(async () => {
    if (!userId || !selectedReportId) return;
    setLoading(true);
    setError(null);
    setNoReport(false);
    try {
      const json = await apiFetch<any>(apiUrl(API_CONFIG.BACKEND_API_URL, `/dashboard/report/${userId}?report_id=${selectedReportId}`));
      if (json.status === 201 || !json.analysis) {
        setNoReport(true);
      } else {
        setData(processHealthData(json.analysis));
        if (json.eligibility) setEligibility(json.eligibility as EligibilityData);
      }
    } catch (err: any) {
      if (err instanceof ApiCallError && err.statusCode === 404) {
        setNoReport(true);
        return;
      }
      setError(err.message || 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [userId, selectedReportId]);

  const loadReportList = useCallback(async () => {
    if (!userId) return;
    try {
      const list = await apiFetch<any[]>(apiUrl(API_CONFIG.BACKEND_API_URL, `/dashboard/reports/${userId}`));
      setReportList(list || []);
      if (list && list.length > 0 && selectedReportId === null) {
        setSelectedReportId(list[0].id);
      }
    } catch (err) {
      console.error('Failed to load report list:', err);
    }
  }, [userId]);

  useEffect(() => { loadReportList(); }, [loadReportList]);
  useEffect(() => { loadData(); }, [loadData]);

  const handleSaveReport = async (xml: string, reportDate: string) => {
    try {
      setLoading(true);

      // Raw fetch required here — backend returns SSE (text/event-stream) which apiFetch can't stream
      const token = getApiAuthToken();
      const res = await fetch(apiUrl(API_CONFIG.BACKEND_API_URL, `/health/report/${userId}/xml`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: token } : {}),
        },
        body: JSON.stringify({ xml_data: xml, report_date: reportDate }),
      });

      if (!res.ok) throw new Error(`Save failed: HTTP ${res.status}`);

      let reportId: number | null = null;
      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      if (reader) {
        let buffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            try {
              const payload = JSON.parse(line.slice(5).trim());
              if (payload.status === 'complete' && payload.report_id) {
                reportId = Number(payload.report_id);
              }
            } catch { /* skip malformed lines */ }
          }
        }
      }

      setIsWorkbenchOpen(false);
      const list = await apiFetch<any[]>(apiUrl(API_CONFIG.BACKEND_API_URL, `/dashboard/reports/${userId}`)).catch((err) => {
        console.error('Failed to refresh report list after save:', err);
        return [] as any[];
      });
      setReportList(list || []);
      if (reportId) setSelectedReportId(reportId);
      loadData();
    } catch (err: any) {
      setSaveError(err.message || 'Failed to save report');
    } finally {
      setLoading(false);
    }
  };

  // ── Render ──
  if (loading) {
    return (
      <div className="rpt-root">
        <div className="rpt-loading">
          <div className="rpt-spinner" />
          <p>Loading health report…</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rpt-root">
        <div className="rpt-error">
          <span className="rpt-error-icon">⚠️</span>
          <h3>Unable to load report</h3>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  if (noReport) {
    return (
      <div className="rpt-root">
        <div className="rpt-no-report">
          <span className="rpt-empty-icon">🧬</span>
          <h3>No Report Available</h3>
          <p>We don't have any health report for this patient yet. Once a report is available, it will appear here.</p>
          <button className="add-report-empty-btn" onClick={() => setIsWorkbenchOpen(true)}>
            <Droplets size={18} /> Add Manual Lab Report
          </button>
        </div>
        {isWorkbenchOpen && (
          <ClinicalLabWorkbench
            patient={{ name: 'Unknown Patient', age: '30', gender: 'M' }}
            onSave={handleSaveReport}
            onCancel={() => setIsWorkbenchOpen(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="rpt-root">
      {saveError && (
        <div className="rpt-error rpt-save-error">
          {saveError}
          <button className="rpt-save-error-dismiss" onClick={() => setSaveError(null)}>✕</button>
        </div>
      )}

      {reportList.length > 0 && (
        <div className="rpt-report-toolbar">
          <div className="rpt-toolbar-left">
            <span className="rpt-toolbar-label">Report Date</span>
            <div className="rpt-selector-wrap">
              <select
                className="rpt-report-selector"
                value={selectedReportId ?? ''}
                onChange={e => setSelectedReportId(Number(e.target.value))}
              >
                {reportList.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.report_date
                      ? new Date(r.report_date + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
                      : r.generated_at?.split('T')[0] ?? `Report #${r.id}`}
                  </option>
                ))}
              </select>
            </div>
            <span className="rpt-toolbar-count">{reportList.length} report{reportList.length !== 1 ? 's' : ''}</span>
            <button className="rpt-add-report-btn" onClick={() => setIsWorkbenchOpen(true)} title="Add Lab Report">
              <span className="rpt-add-report-plus">+</span> Add Lab Report
            </button>
          </div>
        </div>
      )}

      {data && (
        <>
          <ReportHeader data={data} onAddReport={() => setIsWorkbenchOpen(true)} />
          {eligibility && <EligibilityCard elig={eligibility} />}
          <PriorityConditions
            data={data}
            onConditionClick={c => setModal({ title: c.name, icon: '⚡', content: <ConditionModalContent condition={c} /> })}
          />
          <BiomarkerAnalysis
            data={data}
            onCategoryClick={cat => setModal({ title: cat.name, icon: cat.icons[cat.name] || '📊', content: <BiomarkerModalContent category={cat} /> })}
          />
          <MetabolicPathways
            data={data}
            onPathwayClick={p => setModal({ title: p.name, icon: '🔥', content: <PathwayModalContent pathway={p} /> })}
          />
          <ComplicationRisk
            data={data}
            onComplicationClick={c => setModal({ title: c.name, icon: '🎯', content: <ComplicationModalContent complication={c} /> })}
          />
          <HealthInsights data={data} />
        </>
      )}

      {modal && <ReportModal modal={modal} onClose={() => setModal(null)} />}

      {isWorkbenchOpen && (
        <ClinicalLabWorkbench
          patient={{
            name: data?.patient.name || 'Unknown Patient',
            age: data?.patient.meta.split('/')[0] || '30',
            gender: data?.patient.meta.split('/')[1] || 'M'
          }}
          onSave={handleSaveReport}
          onCancel={() => setIsWorkbenchOpen(false)}
        />
      )}
    </div>
  );
};

export default ReportView;
