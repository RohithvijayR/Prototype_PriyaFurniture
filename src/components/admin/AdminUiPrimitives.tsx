import { type ReactNode } from 'react';
import { AlertTriangle, Inbox, RefreshCw, ServerOff, ShieldAlert, X } from 'lucide-react';
import type { AdminErpErrorCode } from '../../services/adminErpService';

export function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return '—';
  }
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatStatusLabel(status: string): string {
  return status
    .split('_')
    .map((part) => (part ? `${part[0].toUpperCase()}${part.slice(1)}` : ''))
    .join(' ');
}

export function getStatusTextTone(status: string): string {
  switch (status) {
    case 'approved':
    case 'converted':
    case 'converted_to_order':
    case 'delivered':
    case 'paid':
    case 'active':
    case 'succeeded':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'submitted':
    case 'new':
    case 'confirmed':
    case 'quotation_prepared':
    case 'awaiting_customer_approval':
    case 'in_production':
    case 'quality_check':
    case 'advance_received':
      return 'text-[#9B4D17] dark:text-amber-400';
    case 'declined':
    case 'cancelled':
    case 'expired':
    case 'suspended':
    case 'denied':
    case 'failed':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-[#586070] dark:text-slate-400';
  }
}

export function AdminGlassPanel({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`admin-glass-surface rounded-2xl border border-[#D9CBB8]/80 dark:border-slate-700/80 ${className}`}
    >
      {children}
    </div>
  );
}

export function AdminPageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#D9CBB8]/85 dark:border-slate-800">
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-xs font-medium text-[#9B4D17] dark:text-amber-400 mb-1">{eyebrow}</p>
        )}
        <h1 className="font-display text-2xl sm:text-[28px] font-medium text-[#202735] dark:text-slate-100 leading-tight">
          {title}
        </h1>
        <p className="mt-1.5 text-sm text-[#586070] dark:text-slate-400 max-w-2xl leading-relaxed">
          {description}
        </p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </section>
  );
}

export function AdminLoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="p-5 space-y-3" aria-busy="true" aria-label="Loading records">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-11 rounded-xl skeleton-shimmer dark:bg-slate-800/80"
        />
      ))}
    </div>
  );
}

export function AdminEmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="px-6 py-12 flex flex-col items-center text-center gap-3">
      <div className="w-10 h-10 rounded-xl bg-[#FAF8F4] dark:bg-slate-800 border border-[#E9E0D3] dark:border-slate-700 flex items-center justify-center text-[#586070] dark:text-slate-400">
        <Inbox className="w-5 h-5" aria-hidden="true" />
      </div>
      <div className="max-w-md space-y-1">
        <h3 className="text-sm font-medium text-[#202735] dark:text-slate-100">{title}</h3>
        <p className="text-xs sm:text-sm text-[#586070] dark:text-slate-400 leading-relaxed">
          {description}
        </p>
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

export function AdminErrorState({
  code,
  message,
  onRetry,
}: {
  code?: AdminErpErrorCode | null;
  message: string;
  onRetry?: () => void;
}) {
  const Icon =
    code === 'backend-unavailable'
      ? ServerOff
      : code === 'permission-denied' || code === 'unauthenticated'
        ? ShieldAlert
        : AlertTriangle;

  const heading =
    code === 'backend-unavailable'
      ? 'ERP Backend Functions Unavailable'
      : code === 'permission-denied' || code === 'unauthenticated'
        ? 'Authorization Required'
        : 'Unable to Load Records';

  return (
    <AdminGlassPanel className="p-6 sm:p-8">
      <div className="flex flex-col sm:flex-row sm:items-start gap-4">
        <div className="w-10 h-10 rounded-xl bg-[#FAF8F4] dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 flex items-center justify-center text-[#9B4D17] dark:text-amber-400 shrink-0">
          <Icon className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          <h3 className="text-sm font-semibold text-[#202735] dark:text-slate-100">{heading}</h3>
          <p className="text-sm text-[#586070] dark:text-slate-400 leading-relaxed">{message}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry Connection</span>
            </button>
          )}
        </div>
      </div>
    </AdminGlassPanel>
  );
}

export function AdminModal({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidthClass = 'max-w-2xl',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  maxWidthClass?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="Close modal overlay"
        onClick={onClose}
        className="fixed inset-0 bg-[#202735]/45 dark:bg-black/65 backdrop-blur-xs cursor-pointer"
      />
      <div
        className={`relative z-10 w-full ${maxWidthClass} max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 shadow-2xl overflow-hidden`}
      >
        <div className="px-6 py-4 border-b border-[#E9E0D3] dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-medium text-[#202735] dark:text-slate-100 truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-[#586070] dark:text-slate-400 mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[#586070] dark:text-slate-400 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}

export function AdminSlideOver({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="Close drawer overlay"
        onClick={onClose}
        className="fixed inset-0 bg-[#202735]/40 dark:bg-black/60 backdrop-blur-xs cursor-pointer"
      />
      <aside className="relative z-10 w-full max-w-2xl h-full bg-white dark:bg-slate-900 border-l border-[#D9CBB8] dark:border-slate-700 shadow-2xl flex flex-col">
        <div className="px-6 py-4 border-b border-[#E9E0D3] dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-medium text-[#202735] dark:text-slate-100 truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-[#586070] dark:text-slate-400 mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close detail panel"
            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[#586070] dark:text-slate-400 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">{children}</div>
      </aside>
    </div>
  );
}

/**
 * Pure SVG Monthly Bar Chart — renders verified series cleanly with tabular labels
 * and honest zero-state presentation (zero fabricated baselines).
 */
export function AdminBarChart({
  data,
  valueFormatter = (v) => String(v),
  barColorClass = 'fill-[#9B4D17] dark:fill-amber-500',
  secondaryBarColorClass = 'fill-[#202735]/75 dark:fill-slate-400',
  primaryLabel,
  secondaryLabel,
}: {
  data: Array<{ label: string; value: number; secondaryValue?: number }>;
  valueFormatter?: (value: number) => string;
  barColorClass?: string;
  secondaryBarColorClass?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
}) {
  const maxVal = Math.max(
    1,
    ...data.map((d) => Math.max(d.value, d.secondaryValue ?? 0))
  );
  const allZero = data.every((d) => d.value === 0 && (d.secondaryValue ?? 0) === 0);

  if (allZero) {
    return (
      <div className="py-10 text-center text-xs text-[#586070] dark:text-slate-400">
        No verified activity recorded in this 6-month window yet.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {(primaryLabel || secondaryLabel) && (
        <div className="flex items-center gap-5 text-xs text-[#586070] dark:text-slate-400">
          {primaryLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#9B4D17] dark:bg-amber-500 inline-block" />
              {primaryLabel}
            </span>
          )}
          {secondaryLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#202735]/75 dark:bg-slate-400 inline-block" />
              {secondaryLabel}
            </span>
          )}
        </div>
      )}

      <div className="w-full overflow-x-auto">
        <svg viewBox="0 0 540 190" className="w-full h-48 min-w-[360px]" role="img" aria-label="Monthly performance bar chart">
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = 152 - ratio * 124;
            return (
              <line
                key={ratio}
                x1="8"
                x2="532"
                y1={y}
                y2={y}
                className="stroke-[#E9E0D3] dark:stroke-slate-800"
                strokeWidth="1"
              />
            );
          })}

          {data.map((point, index) => {
            const slotWidth = 520 / Math.max(1, data.length);
            const centerX = 12 + slotWidth * index + slotWidth / 2;
            const hasSecondary = point.secondaryValue !== undefined;
            const barWidth = hasSecondary ? 18 : 28;
            const primaryHeight = Math.max(point.value > 0 ? 4 : 0, (point.value / maxVal) * 124);
            const secondaryHeight = hasSecondary
              ? Math.max((point.secondaryValue ?? 0) > 0 ? 4 : 0, ((point.secondaryValue ?? 0) / maxVal) * 124)
              : 0;

            return (
              <g key={point.label}>
                <rect
                  x={hasSecondary ? centerX - barWidth - 2 : centerX - barWidth / 2}
                  y={152 - primaryHeight}
                  width={barWidth}
                  height={primaryHeight}
                  rx="4"
                  className={`${barColorClass} transition-opacity hover:opacity-85`}
                >
                  <title>{`${point.label}: ${valueFormatter(point.value)}`}</title>
                </rect>

                {hasSecondary && (
                  <rect
                    x={centerX + 2}
                    y={152 - secondaryHeight}
                    width={barWidth}
                    height={secondaryHeight}
                    rx="4"
                    className={`${secondaryBarColorClass} transition-opacity hover:opacity-85`}
                  >
                    <title>{`${point.label}: ${valueFormatter(point.secondaryValue ?? 0)}`}</title>
                  </rect>
                )}

                <text
                  x={centerX}
                  y="172"
                  textAnchor="middle"
                  className="fill-[#586070] dark:fill-slate-400 text-[11px] font-mono"
                >
                  {point.label}
                </text>
                <text
                  x={centerX}
                  y={Math.max(16, 146 - Math.max(primaryHeight, secondaryHeight))}
                  textAnchor="middle"
                  className="fill-[#202735] dark:fill-slate-200 text-[10px] font-mono"
                >
                  {point.value > 0 ? valueFormatter(point.value) : ''}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function AdminBreakdownBars({
  items,
  valueFormatter = (v) => String(v),
}: {
  items: Array<{ label: string; value: number; toneClass?: string }>;
  valueFormatter?: (v: number) => string;
}) {
  const total = items.reduce((sum, i) => sum + i.value, 0);
  if (total === 0) {
    return (
      <p className="text-xs text-[#586070] dark:text-slate-400 py-4">
        No records available for this breakdown yet.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      {items.map((item) => {
        const pct = Math.round((item.value / total) * 100);
        return (
          <div key={item.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#202735] dark:text-slate-200 font-medium truncate">
                {item.label}
              </span>
              <span className="font-mono tabular-nums text-[#586070] dark:text-slate-400 shrink-0 ml-3">
                {valueFormatter(item.value)} · {pct}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-[#EFE8DC] dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full ${item.toneClass ?? 'bg-[#9B4D17] dark:bg-amber-500'}`}
                style={{ width: `${Math.max(item.value > 0 ? 4 : 0, pct)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
