import React, { CSSProperties, ReactNode } from 'react';

export interface IconProps {
  name: string;
  size?: number;
  stroke?: number;
}

export interface ButtonProps {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'ink';
  size?: 'sm' | 'md' | 'lg';
  children?: ReactNode;
  icon?: string;
  onClick?: () => void;
  disabled?: boolean;
  style?: CSSProperties;
}

export interface PillProps {
  tone?: 'critical' | 'warning' | 'success' | 'info' | 'violet' | 'brand' | 'slate';
  dot?: boolean;
  children?: ReactNode;
  style?: CSSProperties;
}

export interface AvatarProps {
  name: string;
  size?: number;
  tone?: number;
}

export interface StatCardProps {
  label: string;
  value: string | number;
  icon?: string;
  accent?: string;
  soft?: string;
  sub?: string;
  delta?: string;
  deltaTone?: 'up' | 'down';
}

export interface TabItem {
  id: string;
  label: string;
  icon?: string;
}

export interface TabBarProps {
  tabs: TabItem[];
  active: string;
  onChange: (id: string) => void;
}

const ICON_PATHS: Record<string, ReactNode> = {
  heartbeat: <path d="M3 12h4l2-6 4 12 2-6h6" />,
  alert: <g><circle cx="12" cy="12" r="10" /><path d="M12 9v4" /><path d="M12 17h0" /></g>,
  clock: <g><circle cx="12" cy="12" r="10" /><path d="M12 8v4l3 2" /></g>,
  user: <g><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /></g>,
  users: <g><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></g>,
  calendar: <g><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 11h18" /></g>,
  chart: <g><path d="M3 3v18h18" /><path d="m19 9-5 5-4-4-3 3" /></g>,
  search: <g><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></g>,
  video: <g><path d="m22 8-6 4 6 4V8Z" /><rect x="2" y="6" width="14" height="12" rx="2" /></g>,
  home: <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  file: <g><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></g>,
  check: <g><path d="m9 12 2 2 4-4" /><circle cx="12" cy="12" r="10" /></g>,
  chevRight: <path d="m9 18 6-6-6-6" />,
  chevLeft: <path d="m15 18-6-6 6-6" />,
  arrowDown: <path d="M12 5v14M19 12l-7 7-7-7" />,
  arrowUp: <path d="M12 19V5M5 12l7-7 7 7" />,
  arrowFlat: <path d="M5 12h14" />,
  bell: <g><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></g>,
  plus: <path d="M12 5v14M5 12h14" />,
  logout: <g><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></g>,
  settings: <g><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></g>,
  pill: <g><path d="M10.5 20.5 5 15a5 5 0 0 1 7-7l5.5 5.5a5 5 0 0 1-7 7z" /><path d="m8.5 8.5 7 7" /></g>,
};

export const Icon: React.FC<IconProps> = ({ name, size = 16, stroke = 2 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
    {ICON_PATHS[name] ?? null}
  </svg>
);

export const Button: React.FC<ButtonProps> = ({ variant = 'primary', size = 'md', children, icon, onClick, disabled, style }) => {
  const sizes = { sm: { p: '6px 12px', fs: 12 }, md: { p: '9px 16px', fs: 13 }, lg: { p: '12px 20px', fs: 14 } };
  const variants: Record<string, CSSProperties> = {
    primary:   { background: 'var(--r365-brand)',    color: '#fff',                    border: 'none' },
    secondary: { background: '#fff',                 color: 'var(--r365-slate-700)',   border: '1px solid var(--r365-slate-300)' },
    ghost:     { background: 'transparent',          color: 'var(--r365-brand)',       border: 'none' },
    danger:    { background: 'var(--r365-critical)', color: '#fff',                    border: 'none' },
    ink:       { background: 'var(--r365-ink)',      color: '#fff',                    border: 'none' },
  };
  const v = variants[variant];
  const s = sizes[size];
  return (
    <button onClick={onClick} disabled={disabled} style={{
      font: `600 ${s.fs}px/1 var(--r365-font-sans)`, padding: s.p, borderRadius: 6,
      cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1,
      display: 'inline-flex', alignItems: 'center', gap: 6, transition: 'all .15s ease',
      ...v, ...style,
    }}>
      {icon && <Icon name={icon} size={s.fs + 2} />}
      {children}
    </button>
  );
};

export const Pill: React.FC<PillProps> = ({ tone = 'slate', dot = true, children, style }) => {
  const tones: Record<string, { bg: string; fg: string; dot: string }> = {
    critical: { bg: 'var(--r365-critical-soft)', fg: 'var(--r365-critical-deep)', dot: 'var(--r365-critical)' },
    warning:  { bg: 'var(--r365-warning-soft)',  fg: 'var(--r365-warning-deep)',  dot: 'var(--r365-warning)'  },
    success:  { bg: 'var(--r365-success-soft)',  fg: 'var(--r365-success-deep)',  dot: 'var(--r365-success)'  },
    info:     { bg: 'var(--r365-info-soft)',     fg: 'var(--r365-info-deep)',     dot: 'var(--r365-info)'     },
    violet:   { bg: 'var(--r365-violet-soft)',   fg: 'var(--r365-violet-deep)',   dot: 'var(--r365-violet)'   },
    brand:    { bg: 'var(--r365-brand-soft)',    fg: 'var(--r365-brand-active)',  dot: 'var(--r365-brand)'    },
    slate:    { bg: 'var(--r365-slate-100)',     fg: 'var(--r365-slate-600)',     dot: 'var(--r365-slate-400)'},
  };
  const t = tones[tone];
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999,
      font: '600 11px/1 var(--r365-font-sans)', background: t.bg, color: t.fg, letterSpacing: '.2px', ...style,
    }}>
      {dot && <span style={{ width: 6, height: 6, borderRadius: '50%', background: t.dot }} />}
      {children}
    </span>
  );
};

const AVATAR_GRADIENTS = [
  'linear-gradient(135deg,#0EA5E9,#0369A1)',
  'linear-gradient(135deg,#8B5CF6,#5B21B6)',
  'linear-gradient(135deg,#10B981,#065F46)',
  'linear-gradient(135deg,#F59E0B,#92400E)',
  'linear-gradient(135deg,#EF4444,#991B1B)',
  'linear-gradient(135deg,#3B82F6,#1E40AF)',
];

export const Avatar: React.FC<AvatarProps> = ({ name, size = 36, tone }) => {
  const initials = name.split(' ').map(w => w[0]).slice(0, 2).join('');
  const idx = tone ?? (name.charCodeAt(0) % AVATAR_GRADIENTS.length);
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%', background: AVATAR_GRADIENTS[idx], color: '#fff',
      display: 'grid', placeItems: 'center', font: `700 ${Math.round(size * 0.36)}px/1 var(--r365-font-sans)`, flexShrink: 0,
    }}>
      {initials}
    </div>
  );
};

export const StatCard: React.FC<StatCardProps> = ({ label, value, icon, accent = 'var(--r365-brand)', soft = 'var(--r365-brand-soft)', sub, delta, deltaTone }) => (
  <div style={{
    background: 'var(--r365-bg-surface)', borderRadius: 'var(--r365-radius-xl)', padding: 16,
    border: '1px solid var(--r365-border)', boxShadow: 'var(--r365-shadow-xs)',
    display: 'flex', flexDirection: 'column', gap: 8, position: 'relative', overflow: 'hidden',
  }}>
    <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: accent }} />
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <span style={{ font: '600 11px/1 var(--r365-font-sans)', color: 'var(--r365-fg-3)', textTransform: 'uppercase', letterSpacing: '.4px' }}>{label}</span>
      {icon && (
        <div style={{ width: 28, height: 28, borderRadius: 7, background: soft, color: accent, display: 'grid', placeItems: 'center' }}>
          <Icon name={icon} size={16} stroke={2.2} />
        </div>
      )}
    </div>
    <div style={{ font: '800 28px/1 var(--r365-font-sans)', color: 'var(--r365-fg-1)', letterSpacing: '-.5px' }}>{value}</div>
    {delta && <span style={{ font: '600 11px/1 var(--r365-font-sans)', color: deltaTone === 'up' ? 'var(--r365-success-deep)' : 'var(--r365-critical-deep)' }}>{delta}</span>}
    {sub && <span style={{ font: '500 11px/1.3 var(--r365-font-sans)', color: 'var(--r365-fg-4)' }}>{sub}</span>}
  </div>
);

export const TabBar: React.FC<TabBarProps> = ({ tabs, active, onChange }) => (
  <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--r365-border)', padding: '0 4px' }}>
    {tabs.map(t => {
      const on = active === t.id;
      return (
        <button key={t.id} onClick={() => onChange(t.id)} style={{
          background: 'transparent', border: 'none', padding: '12px 16px', cursor: 'pointer',
          font: `${on ? 700 : 500} 13px/1 var(--r365-font-sans)`, color: on ? 'var(--r365-brand)' : 'var(--r365-fg-3)',
          borderBottom: `2px solid ${on ? 'var(--r365-brand)' : 'transparent'}`, marginBottom: -1,
          display: 'inline-flex', alignItems: 'center', gap: 6,
        }}>
          {t.icon && <Icon name={t.icon} size={14} />}
          {t.label}
        </button>
      );
    })}
  </div>
);
