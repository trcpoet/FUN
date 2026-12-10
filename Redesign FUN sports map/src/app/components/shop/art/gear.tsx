import { mix } from "../../../../lib/shop/art";
import { Ground, Pin, Wash, type DrawProps, type Drawing } from "./kit";

/* Equipment and accessories, three-quarter or front views on the 400 × 400 canvas. */

function BallShading({ u, id, P }: { u: DrawProps["u"]; id: string; P: { light: string; base: string; shadow: string } }) {
  return (
    <radialGradient id={u(id)} cx="0.36" cy="0.32" r="0.75">
      <stop offset="0" stopColor={P.light} />
      <stop offset="0.55" stopColor={P.base} />
      <stop offset="1" stopColor={P.shadow} />
    </radialGradient>
  );
}

const basketball: Drawing = ({ P, T, u }) => (
  <g>
    <defs>
      <BallShading u={u} id="ball" P={P} />
      <clipPath id={u("clip")}>
        <circle cx="200" cy="190" r="112" />
      </clipPath>
    </defs>
    <Ground u={u} cy={318} rx={110} ry={13} />
    <circle cx="200" cy="190" r="112" fill={`url(#${u("ball")})`} />
    <g clipPath={`url(#${u("clip")})`} stroke={T.deep} strokeWidth="6" fill="none" strokeLinecap="round">
      <path d="M200,78 L200,302" />
      <path d="M88,190 L312,190" />
      <path d="M118,104 C160,140 160,240 118,276" />
      <path d="M282,104 C240,140 240,240 282,276" />
    </g>
    {/* pebble texture */}
    {Array.from({ length: 26 }, (_, i) => {
      const a = (i * 137.5 * Math.PI) / 180;
      const r = 20 + ((i * 37) % 80);
      return <circle key={i} cx={200 + Math.cos(a) * r} cy={190 + Math.sin(a) * r} r="1.6" fill={P.shadow} opacity="0.5" />;
    })}
    <ellipse cx="158" cy="132" rx="34" ry="18" fill="#ffffff" opacity="0.18" transform="rotate(-30 158 132)" />
    <Pin x={240} y={226} s={8} fill={T.deep} hole={P.base} />
  </g>
);

const soccerBall: Drawing = ({ P, A, T, u }) => (
  <g>
    <defs>
      <BallShading u={u} id="ball" P={P} />
      <clipPath id={u("clip")}>
        <circle cx="200" cy="190" r="112" />
      </clipPath>
    </defs>
    <Ground u={u} cy={318} rx={110} ry={13} />
    <circle cx="200" cy="190" r="112" fill={`url(#${u("ball")})`} />
    <g clipPath={`url(#${u("clip")})`}>
      {/* bold modern panels */}
      <path d="M200,140 L236,166 L222,208 L178,208 L164,166 Z" fill={A.base} />
      <path d="M236,166 L300,140 L322,200 L262,236 L222,208 Z" fill={T.base} opacity="0.85" />
      <path d="M164,166 L100,140 L78,200 L138,236 L178,208 Z" fill={T.base} opacity="0.85" />
      <path d="M178,208 L222,208 L262,236 L240,300 L160,300 L138,236 Z" fill={A.shadow} opacity="0.4" />
      <path d="M200,140 L164,166 L130,96 C152,84 178,78 200,78 C222,78 248,84 270,96 L236,166 Z" fill={A.light} opacity="0.35" />
      <g stroke={P.deep} strokeWidth="2" fill="none" opacity="0.5">
        <path d="M200,140 L236,166 L222,208 L178,208 L164,166 Z" />
        <path d="M236,166 L300,140 M164,166 L100,140 M222,208 L262,236 M178,208 L138,236 M200,140 L200,78" />
      </g>
    </g>
    <ellipse cx="158" cy="128" rx="36" ry="18" fill="#ffffff" opacity="0.25" transform="rotate(-30 158 128)" />
  </g>
);

const volleyball: Drawing = ({ P, A, T, u }) => (
  <g>
    <defs>
      <clipPath id={u("clip")}>
        <circle cx="200" cy="190" r="112" />
      </clipPath>
      <radialGradient id={u("shade")} cx="0.36" cy="0.32" r="0.8">
        <stop offset="0" stopColor="#ffffff" stopOpacity="0.35" />
        <stop offset="0.6" stopColor="#ffffff" stopOpacity="0" />
        <stop offset="1" stopColor="#0b0f1a" stopOpacity="0.28" />
      </radialGradient>
    </defs>
    <Ground u={u} cy={318} rx={110} ry={13} />
    <g clipPath={`url(#${u("clip")})`}>
      <rect x="80" y="70" width="240" height="240" fill={P.base} />
      <path d="M200,190 C150,150 110,140 70,150 L70,70 L210,70 C190,110 190,150 200,190 Z" fill={A.base} />
      <path d="M200,190 C250,170 290,180 330,210 L330,320 L200,320 C230,280 230,230 200,190 Z" fill={T.base} />
      <g stroke={P.deep} strokeWidth="3" fill="none" opacity="0.55">
        <path d="M200,190 C150,150 110,140 70,150" />
        <path d="M200,190 C190,150 190,110 210,70" />
        <path d="M200,190 C250,170 290,180 330,210" />
        <path d="M200,190 C230,230 230,280 200,320" />
        <path d="M200,190 C170,220 130,240 80,236" />
      </g>
    </g>
    <circle cx="200" cy="190" r="112" fill={`url(#${u("shade")})`} />
  </g>
);

const racket: Drawing = ({ P, A, T, u }) => (
  <g transform="rotate(-32 200 200)">
    <Ground u={u} cx={200} cy={352} rx={60} ry={8} />
    {/* strings */}
    <clipPath id={u("face")}>
      <ellipse cx="200" cy="140" rx="70" ry="92" />
    </clipPath>
    <ellipse cx="200" cy="140" rx="70" ry="92" fill={T.base} opacity="0.22" />
    <g clipPath={`url(#${u("face")})`} stroke={T.base} strokeWidth="2.2" opacity="0.9">
      {Array.from({ length: 15 }, (_, i) => (
        <line key={`v${i}`} x1={130 + i * 10} y1="40" x2={130 + i * 10} y2="240" />
      ))}
      {Array.from({ length: 19 }, (_, i) => (
        <line key={`h${i}`} x1="120" y1={52 + i * 10} x2="280" y2={52 + i * 10} />
      ))}
    </g>
    {/* frame */}
    <ellipse cx="200" cy="140" rx="74" ry="96" fill="none" stroke={P.base} strokeWidth="12" />
    <ellipse cx="200" cy="140" rx="74" ry="96" fill="none" stroke={A.base} strokeWidth="3" strokeDasharray="30 60" />
    {/* throat + handle */}
    <path d="M168,226 L192,286 L208,286 L232,226 C222,232 212,236 200,236 C188,236 178,232 168,226 Z" fill={P.base} />
    <path d="M190,284 L210,284 L212,372 C212,378 207,382 200,382 C193,382 188,378 188,372 Z" fill={P.deep} />
    {[0, 1, 2, 3, 4, 5, 6].map((i) => (
      <line key={i} x1="189" y1={294 + i * 12} x2="211" y2={300 + i * 12} stroke={P.shadow} strokeWidth="3" />
    ))}
    <rect x="186" y="368" width="28" height="12" rx="4" fill={A.base} />
  </g>
);

function Paddle({ x, y, r, P, A }: { x: number; y: number; r: number; P: DrawProps["P"]; A: DrawProps["A"] }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r})`}>
      <rect x="-62" y="-150" width="124" height="150" rx="46" fill={P.base} />
      <path d="M-62,-60 C-30,-90 10,-40 62,-80 L62,-46 C20,-10 -20,-60 -62,-30 Z" fill={A.base} opacity="0.85" />
      <rect x="-62" y="-150" width="124" height="150" rx="46" fill="none" stroke={P.deep} strokeWidth="5" />
      <rect x="-14" y="-6" width="28" height="86" rx="10" fill={P.deep} />
      {[0, 1, 2, 3, 4].map((i) => (
        <line key={i} x1="-13" y1={8 + i * 14} x2="13" y2={14 + i * 14} stroke={P.shadow} strokeWidth="3" />
      ))}
    </g>
  );
}

const paddles: Drawing = ({ P, A, T, u }) => (
  <g>
    <Ground u={u} cy={330} rx={130} ry={12} />
    <Paddle x={160} y={250} r={-18} P={P} A={A} />
    <Paddle x={240} y={250} r={18} P={P} A={A} />
    <circle cx="300" cy="300" r="22" fill={T.base} />
    {[[-8, -6], [6, -8], [-2, 6], [10, 6], [-12, 8]].map(([dx, dy], i) => (
      <circle key={i} cx={300 + dx} cy={300 + dy} r="3" fill={T.deep} />
    ))}
  </g>
);

const ballCan: Drawing = ({ P, A, u }) => (
  <g>
    <defs>
      <BallShading u={u} id="ball" P={P} />
      <linearGradient id={u("glass")} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#ffffff" stopOpacity="0.12" />
        <stop offset="0.25" stopColor="#ffffff" stopOpacity="0.4" />
        <stop offset="0.6" stopColor="#ffffff" stopOpacity="0.08" />
        <stop offset="1" stopColor="#0b0f1a" stopOpacity="0.12" />
      </linearGradient>
    </defs>
    <Ground u={u} cy={350} rx={110} ry={11} />
    {[110, 182, 254].map((cy) => (
      <g key={cy}>
        <circle cx="180" cy={cy} r="34" fill={`url(#${u("ball")})`} />
        <path d={`M150,${cy - 14} C170,${cy - 2} 170,${cy + 4} 150,${cy + 16} M210,${cy - 14} C190,${cy - 2} 190,${cy + 4} 210,${cy + 16}`} stroke="#ffffff" strokeWidth="3" fill="none" opacity="0.8" />
      </g>
    ))}
    <rect x="138" y="70" width="84" height="226" rx="14" fill={`url(#${u("glass")})`} stroke="#c7d0db" strokeWidth="2" />
    <rect x="132" y="56" width="96" height="20" rx="8" fill={A.base} />
    <rect x="132" y="290" width="96" height="14" rx="6" fill={A.shadow} />
    {/* one ball out of the can */}
    <circle cx="262" cy="310" r="34" fill={`url(#${u("ball")})`} />
    <path d="M232,296 C252,308 252,314 232,326 M292,296 C272,308 272,314 292,326" stroke="#ffffff" strokeWidth="3" fill="none" opacity="0.8" />
  </g>
);

const kettlebell: Drawing = ({ P, A, u }) => (
  <g>
    <defs>
      <BallShading u={u} id="iron" P={P} />
    </defs>
    <Ground u={u} cy={318} rx={110} ry={12} />
    {/* handle */}
    <path d="M136,170 C126,96 160,66 200,66 C240,66 274,96 264,170 L236,170 C242,116 226,96 200,96 C174,96 158,116 164,170 Z" fill={P.shadow} />
    <path d="M150,150 C146,104 168,82 200,82 C232,82 254,104 250,150" stroke={P.light} strokeWidth="4" fill="none" opacity="0.4" />
    {/* bell */}
    <path d="M200,140 C268,140 304,186 304,238 C304,272 290,296 270,306 L130,306 C110,296 96,272 96,238 C96,186 132,140 200,140 Z" fill={`url(#${u("iron")})`} />
    <rect x="128" y="300" width="144" height="12" rx="4" fill={P.deep} />
    {/* weight plate */}
    <rect x="162" y="208" width="76" height="40" rx="10" fill={A.base} opacity="0.95" />
    <text x="200" y="236" textAnchor="middle" fontFamily="'Space Grotesk', system-ui, sans-serif" fontWeight="800" fontSize="20" fill={P.base}>
      FUN LAB
    </text>
  </g>
);

const yogaMat: Drawing = ({ P, A, T, u }) => (
  <g>
    <defs>
      <Wash u={u} id="roll" top={P.light} bottom={P.shadow} />
    </defs>
    <Ground u={u} cy={300} rx={150} ry={13} />
    {/* unrolled tail */}
    <path d="M216,262 L344,262 C350,262 352,266 350,270 L340,290 L210,290 Z" fill={P.shadow} />
    <path d="M232,276 L330,276" stroke={T.base} strokeWidth="2" opacity="0.6" />
    {/* roll body */}
    <rect x="70" y="150" width="200" height="140" rx="70" fill={`url(#${u("roll")})`} />
    <circle cx="270" cy="220" r="70" fill={P.base} />
    {[56, 42, 28, 14].map((r, i) => (
      <circle key={r} cx="270" cy="220" r={r} fill="none" stroke={i % 2 ? P.shadow : P.light} strokeWidth="5" opacity="0.8" />
    ))}
    {/* strap */}
    <rect x="130" y="146" width="18" height="148" rx="4" fill={A.base} />
    <rect x="200" y="146" width="18" height="148" rx="4" fill={A.base} />
  </g>
);

const jumpRope: Drawing = ({ P, A, T, u }) => (
  <g>
    <Ground u={u} cy={322} rx={140} ry={11} />
    <path d="M118,132 C70,220 90,316 200,316 C310,316 330,220 282,132" stroke={T.base} strokeWidth="5" fill="none" strokeLinecap="round" />
    <path d="M118,132 C140,200 170,240 210,250 C260,262 290,200 282,132" stroke={T.shadow} strokeWidth="4" fill="none" opacity="0.6" />
    {[
      [118, 132, -20],
      [282, 132, 20],
    ].map(([x, y, r], i) => (
      <g key={i} transform={`translate(${x} ${y}) rotate(${r})`}>
        <rect x="-11" y="-98" width="22" height="98" rx="11" fill={P.base} />
        <rect x="-11" y="-98" width="8" height="98" rx="4" fill={P.light} opacity="0.5" />
        <rect x="-13" y="-8" width="26" height="14" rx="5" fill={A.base} />
      </g>
    ))}
  </g>
);

const bands: Drawing = ({ P, u }) => {
  const shades = [0.62, 0.45, 0.28, 0.12, 0];
  return (
    <g>
      <Ground u={u} cy={318} rx={140} ry={12} />
      {shades.map((s, i) => {
        const color = mix(P.base, "#ffffff", s);
        return (
          <g key={i} transform={`translate(${200 + (i - 2) * 22} ${206 + (i - 2) * 14}) rotate(${(i - 2) * 9})`}>
            <rect x="-120" y="-34" width="240" height="68" rx="34" fill="none" stroke={color} strokeWidth="18" />
            <rect x="-120" y="-34" width="240" height="68" rx="34" fill="none" stroke="#0b0f1a" strokeWidth="18" opacity="0.08" strokeDasharray="2 10" />
          </g>
        );
      })}
    </g>
  );
};

function Cone({ x, y, s, P }: { x: number; y: number; s: number; P: DrawProps["P"] }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="0" cy="0" rx="62" ry="16" fill={P.shadow} />
      <path d="M-58,-2 C-50,-34 -26,-44 0,-44 C26,-44 50,-34 58,-2 C40,8 -40,8 -58,-2 Z" fill={P.base} />
      <ellipse cx="0" cy="-40" rx="16" ry="5" fill={P.deep} />
      <path d="M-40,-22 C-20,-32 20,-32 40,-22" stroke={P.light} strokeWidth="3" fill="none" opacity="0.6" />
    </g>
  );
}

const cones: Drawing = ({ P, A, u }) => (
  <g>
    <Ground u={u} cy={318} rx={150} ry={12} />
    {/* the stack on its carry holder */}
    <rect x="150" y="96" width="8" height="190" rx="4" fill={A.deep} />
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <Cone key={i} x={154} y={282 - i * 22} s={0.9} P={P} />
    ))}
    <Cone x={276} y={290} s={0.8} P={P} />
    <Cone x={252} y={238} s={0.6} P={P} />
  </g>
);

const duffel: Drawing = ({ P, A, T, u }) => (
  <g>
    <defs>
      <Wash u={u} id="body" top={P.light} bottom={P.shadow} />
    </defs>
    <Ground u={u} cy={310} rx={160} ry={13} />
    {/* handles */}
    <path d="M150,148 C150,96 250,96 250,148" stroke={P.deep} strokeWidth="14" fill="none" strokeLinecap="round" />
    <path d="M60,170 C120,120 280,120 340,170" stroke={T.base} strokeWidth="6" fill="none" opacity="0.6" />
    {/* barrel */}
    <rect x="62" y="140" width="276" height="160" rx="60" fill={`url(#${u("body")})`} />
    <path d="M62,200 C62,164 90,140 122,140 L122,300 C90,300 62,276 62,240 Z" fill={P.shadow} />
    <path d="M338,200 C338,164 310,140 278,140 L278,300 C310,300 338,276 338,240 Z" fill={P.shadow} />
    {/* vented shoe pocket */}
    <rect x="278" y="190" width="54" height="82" rx="18" fill={A.base} />
    {[0, 1, 2].map((r) => [0, 1].map((c) => <circle key={`${r}${c}`} cx={294 + c * 22} cy={210 + r * 22} r="4" fill={A.deep} />))}
    {/* zip */}
    <path d="M122,146 L278,146" stroke={T.base} strokeWidth="4" strokeDasharray="4 3" />
    <rect x="240" y="140" width="10" height="22" rx="3" fill={T.shadow} />
    <Pin x={176} y={226} s={11} fill={A.base} hole={P.base} />
  </g>
);

const bottle: Drawing = ({ P, A, T, u }) => (
  <g>
    <defs>
      <linearGradient id={u("body")} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor={P.shadow} />
        <stop offset="0.3" stopColor={P.light} />
        <stop offset="0.55" stopColor={P.base} />
        <stop offset="1" stopColor={P.deep} />
      </linearGradient>
    </defs>
    <Ground u={u} cy={350} rx={90} ry={10} />
    {/* lid with loop, in the trim color — the mark keeps the accent */}
    <path d="M176,62 C176,46 224,46 224,62" stroke={T.base} strokeWidth="10" fill="none" />
    <rect x="160" y="64" width="80" height="44" rx="12" fill={T.base} />
    <rect x="166" y="70" width="12" height="32" rx="5" fill={T.light} opacity="0.5" />
    {/* body */}
    <path d="M152,110 L248,110 C262,124 266,140 266,160 L266,330 C266,340 258,348 248,348 L152,348 C142,348 134,340 134,330 L134,160 C134,140 138,124 152,110 Z" fill={`url(#${u("body")})`} />
    <rect x="150" y="150" width="10" height="170" rx="5" fill="#ffffff" opacity="0.18" />
    <Pin x={200} y={228} s={12} fill={A.base} hole={P.base} />
  </g>
);

const cap: Drawing = ({ P, A, u }) => (
  <g>
    <defs>
      <radialGradient id={u("crown")} cx="0.4" cy="0.3" r="0.8">
        <stop offset="0" stopColor={P.light} />
        <stop offset="0.6" stopColor={P.base} />
        <stop offset="1" stopColor={P.shadow} />
      </radialGradient>
    </defs>
    <Ground u={u} cy={300} rx={150} ry={13} />
    {/* brim */}
    <path d="M178,236 C230,222 300,230 344,262 C330,280 290,288 240,284 C210,282 186,270 178,236 Z" fill={P.shadow} />
    <path d="M190,244 C236,236 290,244 328,264" stroke={P.deep} strokeWidth="2" fill="none" opacity="0.5" />
    {/* crown */}
    <path d="M70,240 C62,170 104,104 186,98 C262,92 300,150 296,222 C260,212 222,214 186,232 C150,248 104,252 70,240 Z" fill={`url(#${u("crown")})`} />
    <path d="M186,98 C176,150 178,200 186,232 M186,98 C130,120 96,170 92,244 M186,98 C240,112 270,150 280,214" stroke={P.deep} strokeWidth="2" fill="none" opacity="0.4" />
    <circle cx="186" cy="98" r="8" fill={P.deep} />
    {/* eyelets */}
    <circle cx="130" cy="150" r="3" fill={P.deep} />
    <circle cx="240" cy="134" r="3" fill={P.deep} />
    <Pin x={228} y={178} s={12} fill={A.base} hole={P.base} />
  </g>
);

export const GEAR: Record<string, Drawing> = {
  basketball,
  "soccer-ball": soccerBall,
  volleyball,
  racket,
  paddles,
  "ball-can": ballCan,
  kettlebell,
  "yoga-mat": yogaMat,
  "jump-rope": jumpRope,
  bands,
  cones,
  duffel,
  bottle,
  cap,
};
