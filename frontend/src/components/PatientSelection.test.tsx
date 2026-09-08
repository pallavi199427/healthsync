import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PatientSelection from './PatientSelection';
import { Patient } from '../types';

describe('PatientSelection Component', () => {
  const mockOnSelectPatient = vi.fn();
  const mockOnLogout = vi.fn();

  const mockPatients: Patient[] = [
    {
      id: '1',
      name: 'John Doe',
      age: 45,
      lastVisit: '2025-04-20',
      hasProtocol: true,
    },
    {
      id: '2',
      name: 'Jane Smith',
      age: 38,
      lastVisit: '2025-04-15',
      hasProtocol: false,
    },
  ];

  beforeEach(() => {
    mockOnSelectPatient.mockClear();
    mockOnLogout.mockClear();
  });

  it('renders patient list', () => {
    render(
      <PatientSelection
        patients={mockPatients}
        onSelectPatient={mockOnSelectPatient}
        onLogout={mockOnLogout}
      />
    );

    expect(screen.getByText('John Doe')).toBeInTheDocument();
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
  });

  it('displays patient details correctly', () => {
    render(
      <PatientSelection
        patients={mockPatients}
        onSelectPatient={mockOnSelectPatient}
        onLogout={mockOnLogout}
      />
    );

    expect(screen.getByText(/45/)).toBeInTheDocument();
    expect(screen.getByText(/38/)).toBeInTheDocument();
  });

  it('calls onSelectPatient when patient is clicked', async () => {
    render(
      <PatientSelection
        patients={mockPatients}
        onSelectPatient={mockOnSelectPatient}
        onLogout={mockOnLogout}
      />
    );

    const patientRow = screen.getByText('John Doe').closest('div');
    if (patientRow) {
      fireEvent.click(patientRow);
    }

    await waitFor(() => {
      expect(mockOnSelectPatient).toHaveBeenCalledWith(expect.objectContaining({
        name: 'John Doe',
      }));
    });
  });

  it('shows protocol indicator for patients with protocols', () => {
    render(
      <PatientSelection
        patients={mockPatients}
        onSelectPatient={mockOnSelectPatient}
        onLogout={mockOnLogout}
      />
    );

    const protocolBadges = screen.getAllByText(/protocol/i);
    expect(protocolBadges.length).toBeGreaterThan(0);
  });

  it('calls onLogout when logout button is clicked', () => {
    render(
      <PatientSelection
        patients={mockPatients}
        onSelectPatient={mockOnSelectPatient}
        onLogout={mockOnLogout}
      />
    );

    const logoutButton = screen.getByRole('button', { name: /logout/i });
    fireEvent.click(logoutButton);

    expect(mockOnLogout).toHaveBeenCalled();
  });

  it('renders empty state when no patients', () => {
    render(
      <PatientSelection
        patients={[]}
        onSelectPatient={mockOnSelectPatient}
        onLogout={mockOnLogout}
      />
    );

    expect(screen.getByText(/no patients/i)).toBeInTheDocument();
  });
});
