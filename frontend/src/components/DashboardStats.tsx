import { PatientListStats } from '../services/patientSelectionService';
import { StatCard } from './shared/primitives';

interface DashboardStatsProps {
  stats: PatientListStats;
  onCardClick?: (category: string) => void;
}

const CARDS = [
  { key: 'urgent',       icon: 'alert',    accent: 'var(--r365-critical)', soft: 'var(--r365-critical-soft)', label: 'Urgent',         navTarget: 'patients-urgent',            statKey: 'urgent' as const },
  { key: 'appt',         icon: 'calendar', accent: 'var(--r365-info)',     soft: 'var(--r365-info-soft)',     label: 'Appointments',   navTarget: 'patients-appointments',      statKey: 'upcomingAppointments' as const },
  { key: 'review',       icon: 'alert',    accent: 'var(--r365-warning)',  soft: 'var(--r365-warning-soft)',  label: 'Needs Review',   navTarget: 'patients-needs_review',      statKey: 'needsReview' as const },
  { key: 'med',          icon: 'pill',     accent: 'var(--r365-violet)',   soft: 'var(--r365-violet-soft)',   label: 'Medication',     navTarget: 'patients-medication_review', statKey: 'medicationReview' as const },
  { key: 'reversal',     icon: 'heartbeat',accent: 'var(--r365-brand)',    soft: 'var(--r365-brand-soft)',    label: 'Reversal',       navTarget: 'patients-reversal_program',  statKey: 'reversalProgram' as const },
  { key: 'stable',       icon: 'check',    accent: 'var(--r365-success)', soft: 'var(--r365-success-soft)',  label: 'Stable',         navTarget: 'patients-stable',            statKey: 'stable' as const },
  { key: 'total',        icon: 'users',    accent: 'var(--r365-slate-500)',soft: 'var(--r365-slate-100)',     label: 'Total Patients', navTarget: 'patients',                   statKey: 'total' as const },
];

function DashboardStats({ stats, onCardClick }: DashboardStatsProps) {
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(7, 1fr)',
      gap: 10,
      marginBottom: 20,
    }}>
      {CARDS.map(card => (
        <div
          key={card.key}
          onClick={() => onCardClick?.(card.navTarget)}
          title={`View ${card.label} patients`}
          style={{ cursor: 'pointer', transition: 'transform var(--r365-timing-base)' }}
          onMouseEnter={e => (e.currentTarget.style.transform = 'translateY(-2px)')}
          onMouseLeave={e => (e.currentTarget.style.transform = '')}
        >
          <StatCard
            label={card.label}
            value={stats[card.statKey]}
            icon={card.icon}
            accent={card.accent}
            soft={card.soft}
          />
        </div>
      ))}
    </div>
  );
}

export default DashboardStats;
