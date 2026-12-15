// Shared "mocha rose" building blocks (Phase 7). Screens compose these instead of repeating class lists.
import { Link } from 'react-router-dom';
import { masteryText, rangeHint } from '../../lib/format.js';

const BTN = {
  // ONE primary (masala) button per screen; everything else is outlined
  primary: 'bg-masala text-card hover:bg-masala-inner border border-masala',
  outline: 'bg-card text-masala border-[1.5px] border-masala hover:bg-flour',
  quiet: 'bg-transparent text-masala underline-offset-2 hover:underline',
};
const SIZE = { md: 'px-5 py-3 text-sm', sm: 'px-3.5 py-2 text-sm' };

export function Button({ variant = 'outline', size = 'md', to, className = '', children, ...props }) {
  const cls = `inline-flex items-center justify-center gap-2 rounded-btn font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${BTN[variant]} ${SIZE[size]} ${className}`;
  if (to) return <Link to={to} className={cls} {...props}>{children}</Link>;
  return <button type="button" className={cls} {...props}>{children}</button>;
}

export function Card({ className = '', as: Tag = 'div', children, ...props }) {
  return <Tag className={`rounded-card border border-line bg-card p-5 sm:p-6 ${className}`} {...props}>{children}</Tag>;
}

/** Dark masala panel: ONLY for key moments (readiness, topic cards, practise next) */
export function DarkPanel({ className = '', children, ...props }) {
  return <div className={`rounded-card bg-masala p-5 text-ondark sm:p-6 ${className}`} {...props}>{children}</div>;
}

export function Pill({ tone = 'mocha', className = '', children }) {
  const tones = {
    mocha: 'bg-mocha text-masala',
    sage: 'bg-sage-tint text-sage-ink',
    outline: 'border border-line bg-card text-ash',
    dark: 'bg-masala-inner text-ondark',
  };
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]} ${className}`}>{children}</span>;
}

const STATUS = {
  done: ['Done', 'sage'],
  mastered: ['Mastered', 'sage'],
  in_progress: ['In progress', 'mocha'],
  confirming: ['Likely mastered', 'mocha'],
  developing: ['Developing', 'mocha'],
  not_yet: ['Not yet', 'outline'],
};
export function StatusPill({ status, label }) {
  const [text, tone] = STATUS[status] || [status, 'outline'];
  return <Pill tone={tone}>{label || text}</Pill>;
}

/**
 * Mastery bar: the best estimate as a bar, the range as a faint band, and the text "72% · likely 64–80%".
 * Wide ranges and "no answers yet" get a plain-language hint. dark = on a masala panel.
 */
export function MasteryBar({ name, p, range, answers, status, dark = false, compact = false }) {
  const hint = rangeHint({ range, answers });
  const fill = status === 'mastered' ? 'bg-sage' : dark ? 'bg-ondark' : 'bg-masala';
  const band = dark ? 'bg-ondark/30' : 'bg-mocha/60';
  const muted = dark ? 'text-ondark-2' : 'text-ash';
  return (
    <div>
      {(name || !compact) && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
          {name && <span className={`font-medium ${dark ? 'text-ondark' : 'text-ink'}`}>{name}</span>}
          <span className={muted}>
            {status === 'mastered' && <span className={dark ? 'text-ondark' : 'font-semibold text-sage-ink'}>Mastered · </span>}
            {masteryText(p, range)}
          </span>
        </div>
      )}
      <div className={`relative mt-1.5 h-2 overflow-hidden rounded-full ${dark ? 'bg-masala-inner' : 'bg-track'}`} role="img" aria-label={`${name ? `${name}: ` : ''}${masteryText(p, range)}`}>
        {range?.low != null && (
          <div className={`absolute inset-y-0 ${band}`} style={{ left: `${range.low * 100}%`, width: `${Math.max(1, (range.high - range.low) * 100)}%` }} />
        )}
        <div className={`absolute inset-y-0 left-0 rounded-full ${fill}`} style={{ width: `${Math.max(1.5, (p ?? 0) * 100)}%` }} />
      </div>
      {hint && !compact && <p className={`mt-1 text-xs ${muted}`}>{hint}</p>}
    </div>
  );
}

export function PageHeader({ eyebrow, title, children, back }) {
  return (
    <div className="mb-6">
      {back && (
        <Link to={back.to} className="text-sm text-ash-page hover:text-ink">
          ← {back.label}
        </Link>
      )}
      {eyebrow && <p className="mt-2 text-sm text-ash-page">{eyebrow}</p>}
      <h1 className="mt-1 text-3xl sm:text-4xl">{title}</h1>
      {children && <div className="mt-2 max-w-2xl text-ash-page">{children}</div>}
    </div>
  );
}

/** Notices: tone 'info' (mocha), 'success' (sage), 'warn' (gentle), 'error' (REAL errors only) */
export function Notice({ tone = 'info', className = '', children, ...props }) {
  const tones = {
    info: 'border-mocha bg-card text-ink',
    success: 'border-sage bg-sage-tint text-sage-ink',
    warn: 'border-warn/40 bg-card text-warn',
    error: 'border-error/40 bg-card text-error',
  };
  return <div className={`rounded-btn border px-4 py-3 text-sm ${tones[tone]} ${className}`} {...props}>{children}</div>;
}

export function Field({ label, hint, className = '', ...props }) {
  return (
    <label className={`flex flex-col gap-1.5 text-sm font-medium text-masala ${className}`}>
      {label}
      <input
        {...props}
        className="rounded-btn border border-mocha bg-white px-3.5 py-3 font-normal text-ink outline-none focus:border-masala focus:ring-1 focus:ring-masala"
      />
      {hint && <span className="text-xs font-normal text-ash">{hint}</span>}
    </label>
  );
}

export function Logo({ className = '', light = false }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display text-xl font-semibold ${light ? 'text-ondark' : 'text-masala'} ${className}`}>
      <svg width="26" height="26" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <circle cx="12" cy="12" r="8" />
        <path d="M18 18l7 7" strokeLinecap="round" />
        <path d="M8.5 12.5l2.5 2.5 4.5-5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      MasteryLens
    </span>
  );
}
