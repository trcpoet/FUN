import type { tones } from "../../../../lib/shop/art";

/** The three paints a drawing gets: body, accent, trim — each with its shading tones. */
export type Paint = ReturnType<typeof tones>;

export type DrawProps = {
  P: Paint;
  A: Paint;
  T: Paint;
  /** Namespaces an SVG id to this illustration (many share one page). */
  u: (name: string) => string;
};

export type Drawing = (props: DrawProps) => React.ReactElement;

/** The soft contact shadow every product sits on. */
export function Ground({ u, cx = 200, cy = 300, rx = 150, ry = 14 }: { u: DrawProps["u"]; cx?: number; cy?: number; rx?: number; ry?: number }) {
  return <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={`url(#${u("ground")})`} />;
}

/**
 * FUN's mark on gear: a map pin — the app's own symbol, so nothing here borrows a
 * sportswear brand's shape. `s` is roughly the pin's half-width in canvas units.
 */
export function Pin({ x, y, s = 10, fill, hole }: { x: number; y: number; s?: number; fill: string; hole: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s / 10})`}>
      <path d="M0,-12 C6.6,-12 12,-6.6 12,0 C12,7 0,18 0,18 C0,18 -12,7 -12,0 C-12,-6.6 -6.6,-12 0,-12 Z" fill={fill} />
      <circle cx="0" cy="-0.5" r="4.4" fill={hole} />
    </g>
  );
}

/** A vertical shading wash over a shape: light at the top, shadow at the bottom. */
export function Wash({ u, id, top, bottom, opacity = 1 }: { u: DrawProps["u"]; id: string; top: string; bottom: string; opacity?: number }) {
  return (
    <linearGradient id={u(id)} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor={top} stopOpacity={opacity} />
      <stop offset="1" stopColor={bottom} stopOpacity={opacity} />
    </linearGradient>
  );
}
