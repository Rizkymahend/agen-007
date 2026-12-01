import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { RISK_LABEL, STATE_LABEL } from '../lib/format';

export function Panel({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon?: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>
          {Icon && <Icon size={16} aria-hidden />}
          {title}
        </h2>
        {action}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

const TONE: Record<string, string> = {
  up: 'ok',
  running: 'ok',
  paused: 'warn',
  disabled: 'muted',
  unknown: 'muted',
  down: 'bad',
  offline: 'bad',
  scanning: 'ok',
  idle: 'ok',
  completed: 'ok',
  partial: 'warn',
  degraded: 'warn',
  rate_limited: 'warn',
  failed: 'bad',
  no_provider: 'bad',
  skipped: 'muted',
};

export function StatusDot({ state }: { state: string }) {
  return (
    <span className={`status status-${TONE[state] ?? 'muted'}`}>
      <span className="dot" aria-hidden />
      {STATE_LABEL[state] ?? state}
    </span>
  );
}

export function Empty({
  icon: Icon,
  title,
  hint,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
}) {
  return (
    <div className="empty">
      <Icon size={28} aria-hidden />
      <p className="empty-title">{title}</p>
      {hint && <p className="empty-hint">{hint}</p>}
    </div>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="error-note" role="alert">
      {message}
    </p>
  );
}

export function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="page-header">
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
  );
}

export function RiskBadge({ level }: { level: string }) {
  return <span className={`risk risk-${level}`}>{RISK_LABEL[level] ?? level}</span>;
}
