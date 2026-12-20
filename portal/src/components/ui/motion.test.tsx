import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProgressBar, RingProgress, Skeleton, Spinner } from "./motion";

describe("ProgressBar", () => {
  it("renders determinate progress with scaleX transform (never inline width) and ARIA attributes", () => {
    render(<ProgressBar value={40} label="Memory usage" />);

    const bar = screen.getByRole("progressbar", { name: "Memory usage" });
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "100");
    expect(bar).toHaveAttribute("aria-valuenow", "40");
    expect(bar).not.toHaveAttribute("aria-busy");
    expect(bar).toHaveAttribute("data-state", "determinate");

    const indicator = bar.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(indicator).toBeTruthy();
    expect(indicator.style.transform).toBe("scaleX(0.4)");
    expect(indicator.style.width).toBe("");
    expect(indicator).toHaveClass("origin-left");
  });

  it("clamps out-of-range, custom-max, and non-finite fractions cleanly", () => {
    const { rerender } = render(<ProgressBar value={-25} label="Clamped" />);
    let bar = screen.getByRole("progressbar", { name: "Clamped" });
    let indicator = bar.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(indicator.style.transform).toBe("scaleX(0)");

    rerender(<ProgressBar value={180} label="Clamped" />);
    bar = screen.getByRole("progressbar", { name: "Clamped" });
    indicator = bar.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(bar).toHaveAttribute("aria-valuenow", "100");
    expect(indicator.style.transform).toBe("scaleX(1)");

    rerender(<ProgressBar value={50} max={200} label="Clamped" />);
    bar = screen.getByRole("progressbar", { name: "Clamped" });
    indicator = bar.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(bar).toHaveAttribute("aria-valuemax", "200");
    expect(bar).toHaveAttribute("aria-valuenow", "50");
    expect(indicator.style.transform).toBe("scaleX(0.25)");

    rerender(<ProgressBar value={Number.NaN} max={0} label="Clamped" />);
    bar = screen.getByRole("progressbar", { name: "Clamped" });
    indicator = bar.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(bar).toHaveAttribute("aria-valuemax", "100");
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(indicator.style.transform).toBe("scaleX(0)");

    rerender(<ProgressBar value={Number.POSITIVE_INFINITY} label="Clamped" />);
    bar = screen.getByRole("progressbar", { name: "Clamped" });
    indicator = bar.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(bar).toHaveAttribute("aria-valuenow", "100");
    expect(indicator.style.transform).toBe("scaleX(1)");

    rerender(<ProgressBar value={Number.NEGATIVE_INFINITY} label="Clamped" />);
    bar = screen.getByRole("progressbar", { name: "Clamped" });
    indicator = bar.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    expect(indicator.style.transform).toBe("scaleX(0)");
  });

  it("renders indeterminate progress without aria-valuenow and with shimmer class", () => {
    render(<ProgressBar value={null} label="Streaming response" tone="accent" />);

    const bar = screen.getByRole("progressbar", { name: "Streaming response" });
    expect(bar).not.toHaveAttribute("aria-valuenow");
    expect(bar).toHaveAttribute("aria-busy", "true");
    expect(bar).toHaveAttribute("data-state", "indeterminate");

    const indicator = bar.querySelector('[data-slot="progress-indicator"]') as HTMLElement;
    expect(indicator).toHaveClass("ui-progress-indeterminate", "bg-accent", "text-accent");
  });

  it("maps auto tone across primary, warning, and error thresholds", () => {
    const { rerender } = render(<ProgressBar value={40} tone="auto" label="Auto" />);
    const getIndicator = () =>
      screen
        .getByRole("progressbar", { name: "Auto" })
        .querySelector('[data-slot="progress-indicator"]') as HTMLElement;

    expect(getIndicator()).toHaveClass("bg-primary");

    rerender(<ProgressBar value={75} tone="auto" label="Auto" />);
    expect(getIndicator()).toHaveClass("bg-warning");

    rerender(<ProgressBar value={92} tone="auto" label="Auto" />);
    expect(getIndicator()).toHaveClass("bg-error");
  });
});

describe("RingProgress", () => {
  it("renders determinate SVG stroke-dashoffset, ARIA contract, and optional tabular label", () => {
    render(<RingProgress value={40} label="RAM utilization" showValue />);

    const ring = screen.getByRole("progressbar", { name: "RAM utilization" });
    expect(ring).toHaveAttribute("aria-valuemin", "0");
    expect(ring).toHaveAttribute("aria-valuemax", "100");
    expect(ring).toHaveAttribute("aria-valuenow", "40");
    expect(ring).not.toHaveAttribute("aria-busy");

    const svg = ring.querySelector("svg");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).not.toHaveClass("ui-ring-indeterminate");

    const indicator = ring.querySelector('[data-slot="ring-progress-indicator"]');
    expect(indicator).toHaveAttribute("pathLength", "100");
    expect(indicator).toHaveAttribute("stroke-dasharray", "100 100");
    expect(indicator).toHaveAttribute("stroke-dashoffset", "60");

    const valueLabel = ring.querySelector('[data-slot="ring-progress-value"]');
    expect(valueLabel).toHaveTextContent("40%");
    expect(valueLabel).toHaveClass("tabular-nums");
    expect(valueLabel).toHaveAttribute("aria-hidden", "true");
  });

  it("clamps fractions and supports custom max values", () => {
    const { rerender } = render(<RingProgress value={-10} label="Ring" showValue />);
    const getIndicator = () =>
      screen
        .getByRole("progressbar", { name: "Ring" })
        .querySelector('[data-slot="ring-progress-indicator"]');

    expect(screen.getByRole("progressbar", { name: "Ring" })).toHaveAttribute("aria-valuenow", "0");
    expect(getIndicator()).toHaveAttribute("stroke-dashoffset", "100");

    rerender(<RingProgress value={250} max={200} label="Ring" showValue />);
    expect(screen.getByRole("progressbar", { name: "Ring" })).toHaveAttribute(
      "aria-valuenow",
      "200",
    );
    expect(getIndicator()).toHaveAttribute("stroke-dashoffset", "0");

    rerender(<RingProgress value={150} max={200} label="Ring" tone="auto" showValue />);
    expect(getIndicator()).toHaveAttribute("stroke-dashoffset", "25");
    expect(getIndicator()).toHaveClass("stroke-warning");
  });

  it("renders indeterminate rotating fixed-arc SVG and supports decorative mode without label", () => {
    const { rerender } = render(<RingProgress value={null} label="Waiting for sign-in" />);

    const ring = screen.getByRole("progressbar", { name: "Waiting for sign-in" });
    expect(ring).not.toHaveAttribute("aria-valuenow");
    expect(ring).toHaveAttribute("aria-busy", "true");

    const svg = ring.querySelector("svg");
    expect(svg).toHaveClass("ui-ring-indeterminate", "motion-safe:animate-spin-fast");

    const indicator = ring.querySelector('[data-slot="ring-progress-indicator"]');
    expect(indicator).toHaveAttribute("stroke-dasharray", "28 72");

    rerender(
      <RingProgress value={null} size={56} strokeWidth={2} tone="accent">
        <span data-testid="inner-mark">G</span>
      </RingProgress>,
    );
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByTestId("inner-mark")).toBeInTheDocument();
  });
});

describe("Spinner", () => {
  it("renders standalone status spinner with aria-hidden icon and sr-only label", () => {
    render(<Spinner label="Loading telemetry" size="md" />);

    const status = screen.getByRole("status", { name: "Loading telemetry" });
    expect(status).not.toHaveAttribute("aria-hidden");
    expect(status.querySelector(".sr-only")).toHaveTextContent("Loading telemetry");

    const svg = status.querySelector("svg");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveClass("ui-spinner", "motion-safe:animate-spin-fast", "h-4", "w-4");
  });

  it("renders decorative inline spinner when label is omitted", () => {
    const { container } = render(<Spinner data-icon="inline-start" size="xs" />);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    const root = container.querySelector('[data-slot="spinner"]');
    expect(root).toHaveAttribute("aria-hidden", "true");
    expect(root).toHaveAttribute("data-icon", "inline-start");
    expect(root?.querySelector(".sr-only")).toBeNull();
  });
});

describe("Skeleton", () => {
  it("renders single aria-hidden shimmer block with variant classes", () => {
    const { container, rerender } = render(<Skeleton variant="block" />);
    let el = container.querySelector('[data-slot="skeleton"]');
    expect(el).toHaveAttribute("aria-hidden", "true");
    expect(el).toHaveClass("ui-skeleton", "rounded-md");

    rerender(<Skeleton variant="circle" />);
    el = container.querySelector('[data-slot="skeleton"]');
    expect(el).toHaveClass("ui-skeleton", "rounded-full");
  });

  it("renders multi-line text skeletons with last line at 72% width", () => {
    const { container } = render(<Skeleton variant="text" lines={3} />);
    const group = container.querySelector('[data-slot="skeleton-group"]');
    expect(group).toHaveAttribute("aria-hidden", "true");

    const lines = container.querySelectorAll('[data-slot="skeleton"]');
    expect(lines).toHaveLength(3);
    lines.forEach((line) => {
      expect(line).toHaveAttribute("aria-hidden", "true");
      expect(line).toHaveClass("ui-skeleton");
    });
    expect(lines[0]).not.toHaveClass("w-[72%]");
    expect(lines[2]).toHaveClass("w-[72%]");
  });
});
