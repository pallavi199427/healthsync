import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ProtocolView from './ProtocolView';
import { Patient } from '../types';

describe('ProtocolView Component', () => {
  const mockOnBack = vi.fn();

  const mockPatient: Patient = {
    id: '1',
    name: 'John Doe',
    age: 45,
    lastVisit: '2025-04-20',
    hasProtocol: true,
  };

  const mockProtocol = {
    patientId: '1',
    generatedAt: '2025-04-20',
    mealPlan: {
      dailySchedule: [
        {
          mealName: 'Breakfast',
          calories: 400,
          carbs: 50,
          protein: 25,
          fat: 15,
        },
        {
          mealName: 'Lunch',
          calories: 600,
          carbs: 75,
          protein: 40,
          fat: 20,
        },
        {
          mealName: 'Dinner',
          calories: 500,
          carbs: 60,
          protein: 35,
          fat: 18,
        },
      ],
    },
    activityPlan: {
      dailySchedule: [
        {
          activity: 'Walking',
          duration: 30,
          intensity: 'moderate',
        },
      ],
    },
  };

  beforeEach(() => {
    mockOnBack.mockClear();
  });

  it('renders protocol view', () => {
    render(
      <ProtocolView patient={mockPatient} protocol={mockProtocol} onBack={mockOnBack} />
    );

    expect(screen.getByText(mockPatient.name)).toBeInTheDocument();
    expect(screen.getByText(/Protocol/i)).toBeInTheDocument();
  });

  it('displays meal plan information', () => {
    render(
      <ProtocolView patient={mockPatient} protocol={mockProtocol} onBack={mockOnBack} />
    );

    expect(screen.getByText('Breakfast')).toBeInTheDocument();
    expect(screen.getByText('Lunch')).toBeInTheDocument();
    expect(screen.getByText('Dinner')).toBeInTheDocument();
  });

  it('displays calorie information for each meal', () => {
    render(
      <ProtocolView patient={mockPatient} protocol={mockProtocol} onBack={mockOnBack} />
    );

    expect(screen.getByText(/400/)).toBeInTheDocument();
    expect(screen.getByText(/600/)).toBeInTheDocument();
    expect(screen.getByText(/500/)).toBeInTheDocument();
  });

  it('displays activity plan', () => {
    render(
      <ProtocolView patient={mockPatient} protocol={mockProtocol} onBack={mockOnBack} />
    );

    expect(screen.getByText(/Walking|Activity/i)).toBeInTheDocument();
  });

  it('calls onBack when back button is clicked', () => {
    render(
      <ProtocolView patient={mockPatient} protocol={mockProtocol} onBack={mockOnBack} />
    );

    const backButton = screen.getByRole('button', { name: /back|return/i });
    fireEvent.click(backButton);

    expect(mockOnBack).toHaveBeenCalled();
  });

  it('displays protocol generation date', () => {
    render(
      <ProtocolView patient={mockPatient} protocol={mockProtocol} onBack={mockOnBack} />
    );

    expect(screen.getByText(/2025-04-20|Generated/i)).toBeInTheDocument();
  });

  it('handles missing protocol gracefully', () => {
    render(
      <ProtocolView
        patient={mockPatient}
        protocol={null}
        onBack={mockOnBack}
      />
    );

    expect(screen.getByText(/no protocol|not available/i)).toBeInTheDocument();
  });

  it('displays macronutrient breakdown', () => {
    render(
      <ProtocolView patient={mockPatient} protocol={mockProtocol} onBack={mockOnBack} />
    );

    // Check for macronutrient labels
    const hasCarbs = screen.queryByText(/carbs|carbohydrate/i);
    const hasProtein = screen.queryByText(/protein/i);
    const hasFat = screen.queryByText(/fat/i);

    expect(hasCarbs || hasProtein || hasFat).toBeTruthy();
  });
});
