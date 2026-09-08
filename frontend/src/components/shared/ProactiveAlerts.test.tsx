import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProactiveAlerts } from './ProactiveAlerts';
import { fetchClinicalAlerts, updateClinicalAlert } from '../../services/clinicalService';

vi.mock('../../services/clinicalService', () => ({
  fetchClinicalAlerts: vi.fn(),
  updateClinicalAlert: vi.fn(),
}));

const mockFetchClinicalAlerts = vi.mocked(fetchClinicalAlerts);
const mockUpdateClinicalAlert = vi.mocked(updateClinicalAlert);

describe('ProactiveAlerts', () => {
  beforeEach(() => {
    mockFetchClinicalAlerts.mockReset();
    mockUpdateClinicalAlert.mockReset();
  });

  it('renders backend clinical alerts', async () => {
    mockFetchClinicalAlerts.mockResolvedValue([
      {
        id: 10,
        user_id: 132,
        alert_type: 'pancreatic_enzyme_elevation',
        severity: 'urgent',
        title: 'Elevated lipase',
        message: 'Lipase is 238.6, above the report reference range.',
        evidence_json: { marker: 'LIPASE', value: 238.6 },
        evidence_fingerprint: 'abc',
        status: 'active',
        assigned_to: null,
        triggered_at: '2026-04-22T08:00:00Z',
        acknowledged_at: null,
        resolved_at: null,
        updated_at: '2026-04-22T08:00:00Z',
      },
    ]);

    render(<ProactiveAlerts userId="132" currentUserName="Dr Test" />);

    await waitFor(() => expect(screen.getByText('1')).toBeInTheDocument());
    fireEvent.click(screen.getByTitle('Clinical Alerts'));

    expect(screen.getByText('Elevated lipase')).toBeInTheDocument();
    expect(screen.getByText('Lipase is 238.6, above the report reference range.')).toBeInTheDocument();
  });

  it('acknowledges an alert through the backend service', async () => {
    mockFetchClinicalAlerts.mockResolvedValue([
      {
        id: 11,
        user_id: 132,
        alert_type: 'oral_health_risk',
        severity: 'warning',
        title: 'Oral health symptom',
        message: 'Questionnaire reports dental symptoms.',
        evidence_json: { answer: 'Tooth decay' },
        evidence_fingerprint: 'def',
        status: 'active',
        assigned_to: null,
        triggered_at: '2026-04-22T08:00:00Z',
        acknowledged_at: null,
        resolved_at: null,
        updated_at: '2026-04-22T08:00:00Z',
      },
    ]);
    mockUpdateClinicalAlert.mockResolvedValue({} as any);

    render(<ProactiveAlerts userId="132" currentUserName="Dr Test" />);

    await waitFor(() => expect(screen.getByText('1')).toBeInTheDocument());
    fireEvent.click(screen.getByTitle('Clinical Alerts'));
    fireEvent.click(screen.getByText('Acknowledge'));

    await waitFor(() => {
      expect(mockUpdateClinicalAlert).toHaveBeenCalledWith(11, 'acknowledge', 'Dr Test');
    });
  });

  it('shows empty state when no active alerts exist', async () => {
    mockFetchClinicalAlerts.mockResolvedValue([]);

    render(<ProactiveAlerts userId="132" />);

    await waitFor(() => expect(mockFetchClinicalAlerts).toHaveBeenCalled());
    fireEvent.click(screen.getByTitle('Clinical Alerts'));

    expect(screen.getByText('Stable Patient. No critical alerts.')).toBeInTheDocument();
  });
});
