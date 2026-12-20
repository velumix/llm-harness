import type { ReactNode, Ref } from "react";
import { Loader2 } from "lucide-react";

export type ProgressTone = "primary" | "accent" | "success" | "warning" | "error" | "auto";
export type ProgressSize = "xs" | "sm" | "md";
export type RingTone = ProgressTone;
export type SpinnerSize = "xs" | "sm" | "md" | "lg";
export type SkeletonVariant = "text" | "block" | "circle";

type ResolvedTone = Exclude<ProgressTone, "auto">;

function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

function clampProgress(value: number, max: number) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100;
  const raw = Number.isNaN(value) ? 0 : value;
  const clamped = Math.min(safeMax, Math.max(0, raw));
  const fraction = Number((clamped / safeMax).toFixed(6));
  const percent = Number(((clamped / safeMax) * 100).toFixed(4));
  return { safeMax, clamped, fraction, percent };
}

function resolveTone(tone: ProgressTone, percent: number | null): ResolvedTone {
  if (tone !== "auto") return tone;
  if (percent === null) return "primary";
  if (percent >= 90) return "error";
  if (percent >= 75) return "warning";
  return "primary";
}

const PROGRESS_SIZE_CLASS: Record<ProgressSize, string> = {
  xs: "h-1",
  sm: "h-1.5",
  md: "h-2",
};

const PROGRESS_FILL_TONE_CLASS: Record<ResolvedTone, string> = {
  primary: "bg-primary",
  accent: "bg-accent",
  success: "bg-success",
  warning: "bg-warning",
  error: "bg-error",
};

const PROGRESS_TEXT_TONE_CLASS: Record<ResolvedTone, string> = {
  primary: "text-primary",
  accent: "text-accent",
  success: "text-success",
  warning: "text-warning",
  error: "text-error",
};

const RING_STROKE_TONE_CLASS: Record<ResolvedTone, string> = {
  primary: "stroke-primary",
  accent: "stroke-accent",
  success: "stroke-success",
  warning: "stroke-warning",
  error: "stroke-error",
};

const SPINNER_SIZE_CLASS: Record<SpinnerSize, string> = {
  xs: "h-3 w-3",
  sm: "h-3.5 w-3.5",
  md: "h-4 w-4",
  lg: "h-5 w-5",
};

const SKELETON_VARIANT_CLASS: Record<SkeletonVariant, string> = {
  text: "h-3.5 w-full rounded-sm",
  block: "h-12 w-full rounded-md",
  circle: "h-8 w-8 rounded-full",
};

export interface ProgressBarProps {
  /** 0..max for determinate mode; omit or pass null/undefined for indeterminate sweep. */
  value?: number | null;
  /** Maximum value (default 100). */
  max?: number;
  /** Accessible name (required for role="progressbar"). */
  label: string;
  /** Visual fill tone. "auto" maps >=90% -> error, >=75% -> warning, else primary. */
  tone?: ProgressTone;
  size?: ProgressSize;
  /** Optional track override classes (e.g., bg-series-output/45 for memory split). */
  trackClassName?: string;
  /** Optional indicator override classes. */
  indicatorClassName?: string;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function ProgressBar({
  value,
  max = 100,
  label,
  tone = "primary",
  size = "sm",
  trackClassName,
  indicatorClassName,
  className,
  ref,
}: ProgressBarProps) {
  const isDeterminate = value !== null && value !== undefined;
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100;
  const metrics = isDeterminate ? clampProgress(value, safeMax) : null;
  const resolvedTone = resolveTone(tone, metrics ? metrics.percent : null);

  return (
    <div
      ref={ref}
      data-slot="progress"
      data-state={isDeterminate ? "determinate" : "indeterminate"}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={metrics ? Math.round(metrics.clamped) : undefined}
      aria-busy={!isDeterminate || undefined}
      className={cx(
        "relative w-full overflow-hidden rounded-full bg-surface-hover contain-strict",
        PROGRESS_SIZE_CLASS[size],
        trackClassName,
        className,
      )}
    >
      {metrics ? (
        <span
          data-slot="progress-indicator"
          data-state="determinate"
          className={cx(
            "block h-full w-full origin-left rounded-full transition-transform duration-[var(--motion-duration-data)] ease-standard motion-reduce:transition-none",
            PROGRESS_FILL_TONE_CLASS[resolvedTone],
            indicatorClassName,
          )}
          style={{ transform: `scaleX(${metrics.fraction})` }}
        />
      ) : (
        <span
          data-slot="progress-indicator"
          data-state="indeterminate"
          className={cx(
            "ui-progress-indeterminate block h-full w-1/2 origin-left rounded-full",
            PROGRESS_FILL_TONE_CLASS[resolvedTone],
            PROGRESS_TEXT_TONE_CLASS[resolvedTone],
            indicatorClassName,
          )}
        />
      )}
    </div>
  );
}

export interface RingProgressProps {
  /** 0..max for determinate arc; omit or pass null/undefined for indeterminate spinning arc. */
  value?: number | null;
  /** Maximum value (default 100). */
  max?: number;
  /** Outer diameter in px (default 40). */
  size?: number;
  /** Stroke thickness in px (default 3). */
  strokeWidth?: number;
  /** Visual stroke tone. "auto" maps >=90% -> error, >=75% -> warning, else primary. */
  tone?: RingTone;
  /** Accessible name (adds role="progressbar" when provided; omit for decorative rings). */
  label?: string;
  /** Render a centered tabular percentage label when determinate and no children are provided. */
  showValue?: boolean;
  /** Optional centered content (e.g., custom metric readout or brand icon). */
  children?: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

export function RingProgress({
  value,
  max = 100,
  size = 40,
  strokeWidth = 3,
  tone = "primary",
  label,
  showValue = false,
  children,
  className,
  ref,
}: RingProgressProps) {
  const isDeterminate = value !== null && value !== undefined;
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100;
  const safeSize = Number.isFinite(size) && size > 0 ? size : 40;
  const safeStroke = Number.isFinite(strokeWidth) && strokeWidth > 0 ? strokeWidth : 3;
  const metrics = isDeterminate ? clampProgress(value, safeMax) : null;
  const resolvedTone = resolveTone(tone, metrics ? metrics.percent : null);

  // Convert px stroke into normalized 36x36 viewBox units so strokes stay crisp without clipping.
  const vbStroke = Number(Math.min(12, Math.max(1, (safeStroke / safeSize) * 36)).toFixed(3));
  const radius = Number(Math.max(1, 18 - vbStroke / 2).toFixed(3));
  const dashOffset = metrics ? Number((100 - metrics.percent).toFixed(4)) : 0;

  const hasLabel = Boolean(label && label.trim().length > 0);
  const showAutoValue = children === undefined && showValue && metrics !== null;

  return (
    <div
      ref={ref}
      data-slot="ring-progress"
      data-state={isDeterminate ? "determinate" : "indeterminate"}
      role={hasLabel ? "progressbar" : undefined}
      aria-label={hasLabel ? label : undefined}
      aria-valuemin={hasLabel ? 0 : undefined}
      aria-valuemax={hasLabel ? safeMax : undefined}
      aria-valuenow={hasLabel && metrics ? Math.round(metrics.clamped) : undefined}
      aria-busy={hasLabel && !isDeterminate ? true : undefined}
      className={cx("relative inline-flex items-center justify-center shrink-0", className)}
      style={{ width: safeSize, height: safeSize }}
    >
      <svg
        viewBox="0 0 36 36"
        width={safeSize}
        height={safeSize}
        aria-hidden="true"
        className={cx(
          "block overflow-visible",
          !isDeterminate && "ui-ring-indeterminate motion-safe:animate-spin-fast",
        )}
      >
        <circle
          data-slot="ring-progress-track"
          cx="18"
          cy="18"
          r={radius}
          fill="none"
          strokeWidth={vbStroke}
          pathLength={100}
          className="stroke-surface-hover"
        />
        <circle
          data-slot="ring-progress-indicator"
          cx="18"
          cy="18"
          r={radius}
          fill="none"
          strokeWidth={vbStroke}
          pathLength={100}
          strokeDasharray={isDeterminate ? "100 100" : "28 72"}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          transform="rotate(-90 18 18)"
          className={cx(
            RING_STROKE_TONE_CLASS[resolvedTone],
            isDeterminate &&
              "transition-[stroke-dashoffset] duration-[var(--motion-duration-data)] ease-standard motion-reduce:transition-none",
          )}
        />
      </svg>
      {(children !== undefined || showAutoValue) && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          {children !== undefined ? (
            children
          ) : (
            <span
              data-slot="ring-progress-value"
              aria-hidden={hasLabel || undefined}
              className="tabular-nums font-mono text-[10px] font-medium leading-none text-ink"
            >
              {Math.round(metrics!.percent)}%
            </span>
          )}
        </span>
      )}
    </div>
  );
}

export interface SpinnerProps {
  size?: SpinnerSize;
  /** Matches shadcn/ui button icon slot spacing. */
  "data-icon"?: "inline-start" | "inline-end";
  /** Provide for standalone loaders (renders role="status" + sr-only text); omit inside aria-busy buttons. */
  label?: string;
  className?: string;
  ref?: Ref<HTMLSpanElement>;
}

export function Spinner({
  size = "sm",
  "data-icon": dataIcon,
  label,
  className,
  ref,
}: SpinnerProps) {
  const hasLabel = Boolean(label && label.trim().length > 0);

  return (
    <span
      ref={ref}
      data-slot="spinner"
      data-icon={dataIcon}
      role={hasLabel ? "status" : undefined}
      aria-label={hasLabel ? label : undefined}
      aria-hidden={hasLabel ? undefined : true}
      className={cx("inline-flex items-center justify-center shrink-0", className)}
    >
      <Loader2
        aria-hidden="true"
        strokeWidth={2}
        className={cx(
          "ui-spinner shrink-0 motion-safe:animate-spin-fast motion-reduce:opacity-90",
          SPINNER_SIZE_CLASS[size],
        )}
      />
      {hasLabel && <span className="sr-only">{label}</span>}
    </span>
  );
}

export interface SkeletonProps {
  variant?: SkeletonVariant;
  /** Optional multi-line text helper (renders N lines with last line at 72% width). */
  lines?: number;
  className?: string;
  ref?: Ref<HTMLSpanElement>;
}

export function Skeleton({
  variant = "block",
  lines,
  className,
  ref,
}: SkeletonProps) {
  if (typeof lines === "number" && Number.isFinite(lines) && Math.floor(lines) > 1) {
    const count = Math.min(20, Math.floor(lines));
    return (
      <span
        ref={ref}
        data-slot="skeleton-group"
        aria-hidden="true"
        className={cx("flex w-full flex-col gap-2", className)}
      >
        {Array.from({ length: count }, (_, idx) => (
          <span
            key={idx}
            data-slot="skeleton"
            data-variant="text"
            aria-hidden="true"
            className={cx(
              "ui-skeleton relative block overflow-hidden border border-border-subtle/60 bg-surface-raised",
              SKELETON_VARIANT_CLASS.text,
              idx === count - 1 && "w-[72%]",
            )}
          />
        ))}
      </span>
    );
  }

  return (
    <span
      ref={ref}
      data-slot="skeleton"
      data-variant={variant}
      aria-hidden="true"
      className={cx(
        "ui-skeleton relative block overflow-hidden border border-border-subtle/60 bg-surface-raised",
        SKELETON_VARIANT_CLASS[variant],
        className,
      )}
    />
  );
}
