import React, { useState, useEffect, useMemo } from 'react';
import { Save, X, Search, Filter, AlertCircle, CheckCircle } from 'lucide-react';
import thyrocareTemplate from '../config/thyrocare_template.json';
import './ClinicalLabWorkbench.css';

interface TestResult {
  code: string;
  description: string;
  value: string;
  normal_range: string;
  units: string;
  category: string;
  indicator: 'WHITE' | 'RED' | 'NONE';
  isValid: boolean;
}

interface ClinicalLabWorkbenchProps {
  patient: { name: string; age: string; gender: string };
  onSave: (xml: string, reportDate: string) => void;
  onCancel: () => void;
}

const ClinicalLabWorkbench: React.FC<ClinicalLabWorkbenchProps> = ({ patient, onSave, onCancel }) => {
  const [results, setResults] = useState<TestResult[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [labCode, setLabCode] = useState(`LB-${Date.now().toString().slice(-6)}`);
  const [reportDate, setReportDate] = useState(new Date().toISOString().split('T')[0]);

  // Extract unique categories
  const categories = useMemo(() => {
    const cats = new Set(thyrocareTemplate.map(t => t.category));
    return ['All', ...Array.from(cats).sort()];
  }, []);

  // Initialize results from template with empty values
  useEffect(() => {
    const initialResults: TestResult[] = thyrocareTemplate.map(t => ({
      ...t,
      value: '',
      indicator: 'NONE',
      isValid: true
    }));
    setResults(initialResults);
  }, []);

  // Clinical Indicator Logic (Red/Green triage)
  const calculateIndicator = (value: string, range: string): 'WHITE' | 'RED' | 'NONE' => {
    if (!value || isNaN(Number(value))) {
        // Handle qualitative values like "Absent"
        if (range.toLowerCase() === 'absent' && value) {
            return value.toLowerCase() === 'absent' ? 'WHITE' : 'RED';
        }
        return 'NONE';
    }
    
    const val = parseFloat(value);
    
    // Range patterns
    const rangeMatch = range.match(/(\d+\.?\d*)\s*-\s*(\d+\.?\d*)/);
    if (rangeMatch) {
      const min = parseFloat(rangeMatch[1]);
      const max = parseFloat(rangeMatch[2]);
      return (val >= min && val <= max) ? 'WHITE' : 'RED';
    }

    const lessThanMatch = range.match(/<\s*(\d+\.?\d*)/);
    if (lessThanMatch) {
      const max = parseFloat(lessThanMatch[1]);
      return val < max ? 'WHITE' : 'RED';
    }

    const greaterThanMatch = range.match(/>\s*(\d+\.?\d*)/);
    if (greaterThanMatch) {
      const min = parseFloat(greaterThanMatch[1]);
      return val > min ? 'WHITE' : 'RED';
    }

    return 'WHITE'; 
  };

  const handleValueChange = (code: string, value: string) => {
    const isNumeric = /^-?\d*\.?\d*$/.test(value);
    const isQualitative = ['absent', 'present', 'negative', 'positive'].includes(value.toLowerCase());
    const isValidInput = isNumeric || isQualitative || value === '';

    setResults(prev => prev.map(res => {
      if (res.code === code) {
        const indicator = calculateIndicator(value, res.normal_range);
        return { ...res, value, indicator, isValid: isValidInput };
      }
      return res;
    }));
  };

  const filteredResults = useMemo(() => {
    return results.filter(res => {
      const matchesSearch = res.description.toLowerCase().includes(searchTerm.toLowerCase()) || 
                            res.code.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesCategory = categoryFilter === 'All' || res.category === categoryFilter;
      return matchesSearch && matchesCategory;
    });
  }, [results, searchTerm, categoryFilter]);

  const generateXML = () => {
    let xml = `<ThyrocareResult>\n  <DATES>\n    <DATE>${reportDate}\n      <ORDERS>\n        <ORDERNO>MANUAL-${labCode}</ORDERNO>\n        <LEADS>\n          <LEADDETAILS>\n`;
    xml += `            <PATIENT>${patient.name}(${patient.age}/${patient.gender})</PATIENT>\n`;
    xml += `            <LAB_CODE>${labCode}</LAB_CODE>\n`;
    xml += `            <RRT>${new Date().toISOString()}</RRT>\n`;
    xml += `            <TESTRESULTS>\n`;
    
    results.forEach(r => {
      const value = r.value || '0';
      const indicator = r.value ? r.indicator : 'NONE';
      xml += `              <TESTDETAIL>\n`;
      xml += `                <TEST_CODE>${r.code}</TEST_CODE>\n`;
      xml += `                <Description>${r.description}</Description>\n`;
      xml += `                <TEST_VALUE>${value}</TEST_VALUE>\n`;
      xml += `                <NORMAL_VAL>${r.normal_range}</NORMAL_VAL>\n`;
      xml += `                <UNITS>${r.units}</UNITS>\n`;
      xml += `                <INDICATOR>${indicator}</INDICATOR>\n`;
      xml += `                <REPORT_GROUP_ID>${r.category}</REPORT_GROUP_ID>\n`;
      xml += `              </TESTDETAIL>\n`;
    });

    xml += `            </TESTRESULTS>\n          </LEADDETAILS>\n        </LEADS>\n      </ORDERS>\n    </DATE>\n  </DATES>\n</ThyrocareResult>`;
    return xml;
  };

  const filledCount = results.filter(r => r.value).length;

  return (
    <div className="lab-workbench-overlay">
      <div className="lab-workbench-container">
        <div className="workbench-header">
           <div className="header-patient-info">
             <div className="info-title">Manual Lab Report Entry</div>
             <div className="patient-tag">{patient.name} • {patient.age}Y • {patient.gender}</div>
           </div>
           <div className="header-actions">
              <button className="btn-cancel" onClick={onCancel}><X size={18} /> Cancel</button>
              <button
                className="btn-save"
                onClick={() => onSave(generateXML(), reportDate)}
                disabled={results.some(r => !r.isValid)}
              >
                <Save size={18} /> Save Report ({filledCount})
              </button>
           </div>
        </div>

        <div className="workbench-controls">
          <div className="input-group">
            <label>Report Date</label>
            <input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} />
          </div>
          <div className="input-group">
            <label>Lab Code</label>
            <input type="text" value={labCode} onChange={(e) => setLabCode(e.target.value)} />
          </div>
          <div className="search-group">
            <Search className="search-icon" size={18} />
            <input 
              type="text" 
              placeholder="Search 90+ clinical markers..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="filter-group">
            <Filter className="filter-icon" size={18} />
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>

        <div className="workbench-grid-wrapper">
          <table className="workbench-grid">
            <thead>
              <tr>
                <th>Marker Description</th>
                <th>Category</th>
                <th className="cell-value">Value</th>
                <th>Units</th>
                <th>Normal Range</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredResults.map((res) => (
                <tr key={res.code} className={res.value ? 'row-filled' : ''}>
                  <td className="cell-desc">
                    <div className="desc-main">{res.description}</div>
                    <div className="desc-code">{res.code}</div>
                  </td>
                  <td className="cell-cat">{res.category}</td>
                  <td className="cell-value">
                    <input 
                      type="text" 
                      placeholder="--"
                      className={!res.isValid ? 'invalid' : ''}
                      value={res.value} 
                      onChange={(e) => handleValueChange(res.code, e.target.value)}
                    />
                  </td>
                  <td className="cell-units">{res.units}</td>
                  <td className="cell-range">{res.normal_range}</td>
                  <td className="cell-status">
                    {!res.isValid && <div className="status-indicator invalid"><AlertCircle size={14} /> Invalid</div>}
                    {res.isValid && res.indicator === 'WHITE' && <div className="status-indicator normal"><CheckCircle size={14} /> Normal</div>}
                    {res.isValid && res.indicator === 'RED' && <div className="status-indicator abnormal"><AlertCircle size={14} /> Abnormal</div>}
                    {res.isValid && res.indicator === 'NONE' && <div className="status-indicator empty">Pending</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default ClinicalLabWorkbench;
