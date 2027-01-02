import type { ReactNode } from "react";

type Point = readonly [x: number, y: number];

const barbs = {
  up: [
    [-8, 9],
    [8, 9],
  ],
  down: [
    [8, -9],
    [-8, -9],
  ],
} as const;

/** Marigold lines carry actions. Peacock lines carry state. */
type Kind = "action" | "state";

/** A line with an arrowhead. `d` is the path up to the vertical line that ends at `y`. */
export function Arrow({
  kind,
  d,
  y,
  points,
}: {
  kind: Kind;
  d: string;
  y: number;
  points: keyof typeof barbs;
}) {
  const [[ax, ay], [bx, by]] = barbs[points];
  return <path data-kind={kind} d={`${d}V${y}m${ax} ${ay}l${-ax} ${-ay}l${bx} ${by}`} />;
}

/**
 * Two lines side by side, each with half of the arrowhead: an action and the state it produced.
 * `action` and `state` are the paths up to the vertical line that ends at `y`.
 */
export function PairedArrow({ action, state, y }: { action: string; state: string; y: number }) {
  const [[ax, ay], [bx, by]] = barbs.up;
  return (
    <>
      <path data-kind="action" d={`${action}V${y}l${ax} ${ay}`} />
      <path data-kind="state" d={`${state}V${y}l${bx} ${by}`} />
    </>
  );
}

export function Part({ at: [x, y], children }: { at: Point; children: ReactNode }) {
  return (
    <text className="diagram-part" x={x} y={y}>
      {children}
    </text>
  );
}

/** The state is the one solid part: the rest are code that runs. `at` is the middle of the box. */
export function StatePart({ at: [x, y], width }: { at: Point; width: number }) {
  return (
    <>
      <rect x={x - width / 2} y={y - 20} width={width} height={40} rx={6} />
      <text className="diagram-part" data-solid x={x} y={y + 7}>
        State
      </text>
    </>
  );
}

export function Label({
  at: [x, y],
  align = "start",
  code = false,
  children,
}: {
  at: Point;
  align?: "start" | "middle" | "end";
  code?: boolean;
  children: ReactNode;
}) {
  return (
    <text className="diagram-label" data-code={code || undefined} x={x} y={y} textAnchor={align}>
      {children}
    </text>
  );
}

export function Drawing({
  size,
  width,
  height,
  children,
}: {
  size: "wide" | "narrow";
  width: number;
  height: number;
  children: ReactNode;
}) {
  return (
    <svg
      aria-hidden="true"
      data-size={size}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
    >
      {children}
    </svg>
  );
}

/**
 * A diagram drawn twice, for wide and narrow columns. CSS shows one. Screen readers get `steps`.
 * The parts hang from the headline bar, which stands for actions in order.
 */
export function Diagram({
  name,
  steps,
  children,
}: {
  name: string;
  steps: readonly string[];
  children: ReactNode;
}) {
  return (
    <figure className="diagram not-prose" aria-label={name}>
      <ul className="sr-only">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ul>
      {children}
    </figure>
  );
}
