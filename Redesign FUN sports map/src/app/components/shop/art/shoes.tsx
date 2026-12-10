import { Ground, Pin, Wash, type DrawProps, type Drawing } from "./kit";

/*
 * Footwear, side view, toe to the right, on a 400 × 400 canvas with the ground at y≈296.
 * Each shoe is built from the same parts — sole, upper, collar, heel, toe, laces, mark —
 * so the family reads as one brand.
 */

function Laces({ points, color, shadow }: { points: [number, number][]; color: string; shadow: string }) {
  return (
    <g strokeLinecap="round">
      {points.map(([x, y], i) => (
        <g key={i}>
          <line x1={x - 7} y1={y + 5} x2={x + 9} y2={y - 6} stroke={shadow} strokeWidth="7" />
          <line x1={x - 7} y1={y + 4} x2={x + 9} y2={y - 7} stroke={color} strokeWidth="5" />
        </g>
      ))}
    </g>
  );
}

function CourtShoe({ P, A, T, u, high }: DrawProps & { high: boolean }) {
  const upper = high
    ? "M80,244 L83,150 C84,127 98,114 120,112 L170,110 C183,110 191,118 193,131 L199,164 C206,183 222,193 243,197 L292,205 C320,210 336,224 336,244 Z"
    : "M82,244 L85,180 C87,163 101,154 121,153 L168,151 C180,151 188,158 192,170 L198,188 C208,200 224,206 246,208 L293,214 C320,218 336,230 336,244 Z";
  const collar = high
    ? "M83,150 C84,127 98,114 120,112 L170,110 C183,110 191,118 193,131 L186,134 C182,124 176,120 167,120 L121,122 C104,124 94,134 92,152 Z"
    : "M85,180 C87,163 101,154 121,153 L168,151 C180,151 188,158 192,170 L185,173 C181,164 176,160 167,160 L122,162 C107,163 97,171 94,182 Z";
  const lacePoints: [number, number][] = high
    ? [[199, 172], [213, 182], [227, 190], [241, 197]]
    : [[201, 192], [215, 200], [229, 206]];
  return (
    <g>
      <defs>
        <Wash u={u} id="upper" top={P.light} bottom={P.shadow} />
        <Wash u={u} id="sole" top={T.shine} bottom={T.base} />
      </defs>
      <Ground u={u} cy={298} rx={152} />
      {/* outsole + midsole */}
      <path d="M64,262 C64,280 78,292 98,292 L304,292 C326,292 342,280 342,262 Z" fill={T.deep} />
      <path d="M62,260 C60,244 72,234 92,234 L304,234 C328,234 344,244 344,260 C344,268 340,274 334,276 L72,276 C66,272 62,266 62,260 Z" fill={`url(#${u("sole")})`} />
      <path d="M78,282 L324,282" stroke={T.shadow} strokeWidth="2" strokeDasharray="6 5" opacity="0.7" />
      {/* upper */}
      <path d={upper} fill={`url(#${u("upper")})`} />
      <path d={collar} fill={P.light} />
      {/* tongue */}
      <path d={high ? "M188,126 L210,118 C216,142 214,162 205,178 L195,171 Z" : "M187,166 L209,158 C215,174 213,188 207,198 L197,192 Z"} fill={P.light} />
      {/* heel counter in the accent */}
      <path d={high ? "M80,244 L83,170 C101,169 117,180 123,198 C129,216 127,234 120,244 Z" : "M82,244 L84,190 C100,190 114,199 119,214 C122,228 121,238 117,244 Z"} fill={A.base} />
      {/* toe cap */}
      <path d="M262,212 C298,214 330,226 336,244 L246,244 C247,230 252,217 262,212 Z" fill={P.shadow} />
      <path d="M250,240 C252,226 258,217 266,214" stroke={P.light} strokeWidth="2" fill="none" opacity="0.6" />
      {/* stitching along the sole */}
      <path d="M90,236 L330,236" stroke={P.deep} strokeWidth="1.6" strokeDasharray="4 4" opacity="0.6" />
      <Laces points={lacePoints} color={T.shine} shadow={T.shadow} />
      <Pin x={high ? 168 : 165} y={high ? 204 : 210} s={9} fill={A.base} hole={P.base} />
    </g>
  );
}

/** Shoes are wide and short; a little larger than the canvas grid reads as "product shot". */
function Larger({ children }: { children: React.ReactNode }) {
  return <g transform="translate(200 240) scale(1.13) translate(-200 -236)">{children}</g>;
}

const sneakerHigh: Drawing = (p) => (
  <Larger>
    <CourtShoe {...p} high />
  </Larger>
);
const sneakerLow: Drawing = (p) => (
  <Larger>
    <CourtShoe {...p} high={false} />
  </Larger>
);

function RunningShoe({ P, A, T, u, trail }: DrawProps & { trail: boolean }) {
  return (
    <g>
      <defs>
        <Wash u={u} id="upper" top={P.light} bottom={P.shadow} />
        <Wash u={u} id="sole" top={T.shine} bottom={T.shadow} />
      </defs>
      <Ground u={u} cy={298} rx={150} />
      {/* rocker midsole: thick at the heel, curling up at the toe */}
      <path d="M68,232 C68,226 74,222 86,222 L314,222 C334,222 348,232 346,246 C342,266 318,278 288,280 L116,284 C86,286 68,272 68,252 Z" fill={`url(#${u("sole")})`} />
      <path d="M86,252 C140,246 250,246 330,240" stroke={T.deep} strokeWidth="3" fill="none" opacity="0.35" />
      {/* outsole */}
      <path d="M82,280 C96,288 112,290 128,289 L290,285 C312,284 330,276 340,262 C336,276 318,288 292,290 L120,294 C100,294 88,288 82,280 Z" fill={trail ? A.deep : T.deep} />
      {trail
        ? [96, 122, 148, 174, 200, 226, 252, 278, 304].map((x, i) => (
            <path key={x} d={`M${x},${292 - (i > 6 ? (i - 6) * 3 : 0)} l8,10 l8,-10 Z`} fill={A.deep} />
          ))
        : null}
      {/* knit upper */}
      <path d="M80,226 C76,202 86,184 108,180 L150,176 C166,175 177,181 185,191 C199,206 224,213 255,215 L302,219 C324,221 338,226 342,234 L82,234 Z" fill={`url(#${u("upper")})`} />
      {[0, 1, 2, 3].map((i) => (
        <path key={i} d={`M${112 + i * 30},${186 + i * 4} C${130 + i * 34},${200 + i * 3} ${150 + i * 38},${212 + i * 2} ${176 + i * 42},${222}`} stroke={P.light} strokeWidth="2" fill="none" opacity="0.5" />
      ))}
      {/* collar + heel tab */}
      <path d="M80,226 C76,202 86,184 108,180 L150,176 C160,176 168,179 174,184 L168,188 C162,184 156,183 148,183 L110,187 C94,190 86,202 88,222 Z" fill={P.light} />
      <path d="M96,186 C93,172 99,163 111,163 L117,180 Z" fill={A.base} />
      {/* toe bumper for trail */}
      {trail ? <path d="M286,218 C314,220 338,226 344,238 L278,238 C278,228 280,221 286,218 Z" fill={P.deep} /> : null}
      <path d="M86,212 L100,206" stroke={T.shine} strokeWidth="4" strokeLinecap="round" opacity="0.9" />
      <Laces points={[[190, 197], [204, 205], [218, 210]]} color={A.base} shadow={P.deep} />
      <Pin x={150} y={208} s={8} fill={A.base} hole={P.base} />
    </g>
  );
}

const runner: Drawing = (p) => (
  <Larger>
    <RunningShoe {...p} trail={false} />
  </Larger>
);
const trail: Drawing = (p) => (
  <Larger>
    <RunningShoe {...p} trail />
  </Larger>
);

const cleat: Drawing = ({ P, A, T, u }) => (
  <Larger>
    <defs>
      <Wash u={u} id="upper" top={P.light} bottom={P.shadow} />
    </defs>
    <Ground u={u} cy={300} rx={148} />
    {/* studs */}
    {[100, 132, 164, 236, 270, 304].map((x) => (
      <path key={x} d={`M${x - 9},262 L${x + 9},262 L${x + 4},286 L${x - 4},286 Z`} fill={T.deep} />
    ))}
    {/* plate */}
    <path d="M72,250 C72,242 80,236 92,236 L314,236 C330,236 340,242 340,252 C340,260 332,266 320,266 L90,266 C80,266 72,260 72,250 Z" fill={T.base} />
    {/* sleek upper */}
    <path d="M82,240 L86,202 C88,188 100,180 118,180 L170,178 C182,178 190,184 194,194 C204,210 228,216 262,218 L304,222 C324,224 338,230 340,240 Z" fill={`url(#${u("upper")})`} />
    <path d="M86,202 C88,188 100,180 118,180 L170,178 C178,178 184,181 188,186 L182,190 C178,186 173,185 167,185 L120,187 C106,188 97,195 95,206 Z" fill={P.light} />
    {/* texture for touch */}
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <line key={i} x1={210 + i * 18} y1={226} x2={222 + i * 18} y2={214} stroke={P.light} strokeWidth="2" opacity="0.45" />
    ))}
    <path d="M86,240 L120,240 C122,226 118,212 108,204 L87,206 Z" fill={A.base} />
    <Pin x={160} y={212} s={8} fill={A.base} hole={P.base} />
  </Larger>
);

function SlideFoot({ cx, flip, P, A, T, u }: DrawProps & { cx: number; flip: boolean }) {
  return (
    <g transform={flip ? `translate(${cx * 2} 0) scale(-1 1)` : undefined}>
      {/* footbed, toe up, heel down, with a raised rim */}
      <path d={`M${cx - 42},112 C${cx - 46},80 ${cx - 20},60 ${cx + 6},60 C${cx + 38},60 ${cx + 52},86 ${cx + 50},122 C${cx + 48},172 ${cx + 42},232 ${cx + 38},284 C${cx + 35},322 ${cx + 13},340 ${cx - 6},340 C${cx - 30},340 ${cx - 42},318 ${cx - 42},288 C${cx - 42},232 ${cx - 40},162 ${cx - 42},112 Z`} fill={P.shadow} />
      <path d={`M${cx - 32},116 C${cx - 35},90 ${cx - 14},74 ${cx + 6},74 C${cx + 30},74 ${cx + 40},94 ${cx + 39},124 C${cx + 37},172 ${cx + 32},230 ${cx + 28},280 C${cx + 26},310 ${cx + 10},326 ${cx - 5},326 C${cx - 22},326 ${cx - 32},310 ${cx - 32},286 C${cx - 32},232 ${cx - 30},164 ${cx - 32},116 Z`} fill={`url(#${u("bed")})`} />
      {/* wide strap across the front */}
      <path d={`M${cx - 54},126 C${cx - 22},106 ${cx + 30},106 ${cx + 60},122 L${cx + 58},196 C${cx + 28},180 ${cx - 22},180 ${cx - 52},198 Z`} fill={`url(#${u("strap")})`} />
      <path d={`M${cx - 50},134 C${cx - 20},116 ${cx + 28},116 ${cx + 56},130`} stroke={A.light} strokeWidth="2" fill="none" opacity="0.5" />
      <Pin x={cx + 3} y={150} s={11} fill={T.base} hole={A.base} />
    </g>
  );
}

const slide: Drawing = (p) => (
  <g>
    <defs>
      <Wash u={p.u} id="strap" top={p.A.light} bottom={p.A.shadow} />
      <Wash u={p.u} id="bed" top={p.P.light} bottom={p.P.base} />
    </defs>
    <Ground u={p.u} cy={350} rx={140} ry={12} />
    <SlideFoot {...p} cx={146} flip />
    <SlideFoot {...p} cx={256} flip={false} />
  </g>
);

export const SHOES: Record<string, Drawing> = {
  "sneaker-high": sneakerHigh,
  "sneaker-low": sneakerLow,
  runner,
  trail,
  cleat,
  slide,
};
