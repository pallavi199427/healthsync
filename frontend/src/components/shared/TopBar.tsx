import React, { ReactNode } from 'react';
import { Icon } from './primitives';

export interface TopBarProps {
  title: string;
  subtitle?: string;
  onSearch?: (value: string) => void;
  alertCount?: number;
  right?: ReactNode;
}

export const TopBar: React.FC<TopBarProps> = ({ title, subtitle, onSearch, alertCount = 0, right }) => (
  <header style={{
    display: 'flex', alignItems: 'center', gap: 16, padding: '0 28px',
    height: 60, borderBottom: '1px solid var(--r365-border)', background: 'var(--r365-bg-surface)',
    flexShrink: 0,
  }}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <h1 style={{ margin: 0, font: `700 var(--r365-text-xl)/1.2 var(--r365-font-sans)`, color: 'var(--r365-fg-1)', letterSpacing: 'var(--r365-tracking-tight)' }}>
        {title}
      </h1>
      {subtitle && (
        <div style={{ font: `500 var(--r365-text-sm)/1 var(--r365-font-sans)`, color: 'var(--r365-fg-3)', marginTop: 3 }}>
          {subtitle}
        </div>
      )}
    </div>

    {onSearch && (
      <div style={{ position: 'relative', width: 260 }}>
        <div style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--r365-fg-4)', pointerEvents: 'none' }}>
          <Icon name="search" size={14} />
        </div>
        <input
          onChange={e => onSearch(e.target.value)}
          placeholder="Search patients, notes, IDs…"
          style={{
            width: '100%', boxSizing: 'border-box',
            font: `500 var(--r365-text-base)/1 var(--r365-font-sans)`,
            padding: '9px 12px 9px 32px', borderRadius: 'var(--r365-radius-sm)',
            border: '1.5px solid var(--r365-border)', outline: 'none', background: 'var(--r365-bg-subtle)',
            transition: `border-color var(--r365-timing-base), box-shadow var(--r365-timing-base)`,
          }}
          onFocus={e => { e.currentTarget.style.borderColor = 'var(--r365-border-focus)'; e.currentTarget.style.boxShadow = 'var(--r365-shadow-focus-ring)'; }}
          onBlur={e => { e.currentTarget.style.borderColor = 'var(--r365-border)'; e.currentTarget.style.boxShadow = 'none'; }}
        />
      </div>
    )}

    <button
      title="Notifications"
      style={{
        width: 36, height: 36, borderRadius: 'var(--r365-radius-md)',
        background: 'var(--r365-bg-app)', border: '1.5px solid var(--r365-border)',
        display: 'grid', placeItems: 'center', color: 'var(--r365-fg-3)', cursor: 'pointer',
        position: 'relative', flexShrink: 0,
      }}
    >
      <Icon name="bell" size={16} />
      {alertCount > 0 && (
        <span style={{
          position: 'absolute', top: -4, right: -4,
          background: 'var(--r365-critical)', color: '#fff',
          font: `700 9px/1 var(--r365-font-sans)`,
          width: 16, height: 16, borderRadius: '50%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          {alertCount}
        </span>
      )}
    </button>

    {right}
  </header>
);

export default TopBar;
