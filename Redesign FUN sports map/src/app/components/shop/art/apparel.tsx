import { Ground, Pin, Wash, type Drawing } from "./kit";

/*
 * Apparel as front-facing flat-lays on the same 400 × 400 canvas: one silhouette in the
 * body color, a vertical wash for volume, seams and folds in the shadow tone, the FUN pin
 * on the chest. Accent = trims and contrast panels; trim = cords and collars.
 */

const TEE = "M150,78 C168,92 182,98 200,98 C218,98 232,92 250,78 L320,106 L352,172 L306,192 L290,160 L290,330 C290,338 284,344 276,344 L124,344 C116,344 110,338 110,330 L110,160 L94,192 L48,172 L80,106 Z";

const tee: Drawing = ({ P, A, u }) => (
  <g>
    <defs>
      <Wash u={u} id="body" top={P.light} bottom={P.shadow} />
    </defs>
    <Ground u={u} cy={356} rx={120} ry={10} />
    <path d={TEE} fill={`url(#${u("body")})`} />
    {/* collar band */}
    <path d="M150,78 C168,92 182,98 200,98 C218,98 232,92 250,78 C240,104 222,116 200,116 C178,116 160,104 150,78 Z" fill={P.shadow} />
    <path d="M160,84 C174,98 186,104 200,104 C214,104 226,98 240,84" stroke={P.deep} strokeWidth="2" fill="none" opacity="0.5" />
    {/* sleeve seams + folds */}
    <path d="M110,160 L120,108 M290,160 L280,108" stroke={P.deep} strokeWidth="2" opacity="0.35" fill="none" />
    <path d="M140,200 C150,260 146,300 152,338 M258,210 C252,260 256,300 250,338" stroke={P.shadow} strokeWidth="6" opacity="0.35" fill="none" strokeLinecap="round" />
    <Pin x={244} y={150} s={9} fill={A.base} hole={P.base} />
  </g>
);

const hoodie: Drawing = ({ P, A, T, u }) => (
  <g>
    <defs>
      <Wash u={u} id="body" top={P.light} bottom={P.shadow} />
    </defs>
    <Ground u={u} cy={360} rx={130} ry={10} />
    {/* hood behind the neck */}
    <path d="M138,94 C136,48 166,26 200,26 C234,26 264,48 262,94 C242,108 222,114 200,114 C178,114 158,108 138,94 Z" fill={P.shadow} />
    <path d="M156,92 C158,60 176,44 200,44 C224,44 242,60 244,92 C230,100 216,104 200,104 C184,104 170,100 156,92 Z" fill={P.deep} />
    {/* body with long sleeves */}
    <path d="M146,84 C164,100 182,106 200,106 C218,106 236,100 254,84 L318,108 C330,150 344,230 352,306 L322,312 L298,178 L292,178 L292,334 C292,342 286,348 278,348 L122,348 C114,348 108,342 108,334 L108,178 L102,178 L78,312 L48,306 C56,230 70,150 82,108 Z" fill={`url(#${u("body")})`} />
    {/* cuffs + hem rib */}
    <path d="M48,306 L78,312 L76,330 L46,324 Z M322,312 L352,306 L354,324 L324,330 Z" fill={P.deep} />
    <path d="M108,326 L292,326 L292,334 C292,342 286,348 278,348 L122,348 C114,348 108,342 108,334 Z" fill={P.deep} />
    {/* kangaroo pocket */}
    <path d="M140,246 L260,246 C268,262 274,280 276,300 L124,300 C126,280 132,262 140,246 Z" fill={P.shadow} />
    <path d="M150,252 L250,252" stroke={P.deep} strokeWidth="2" strokeDasharray="5 4" opacity="0.6" />
    {/* drawcords */}
    <path d="M186,108 C184,140 186,160 182,186 M214,108 C216,140 214,160 218,186" stroke={T.base} strokeWidth="5" strokeLinecap="round" fill="none" />
    <circle cx="182" cy="190" r="5" fill={T.shadow} />
    <circle cx="218" cy="190" r="5" fill={T.shadow} />
    <Pin x={250} y={152} s={9} fill={A.base} hole={P.base} />
  </g>
);

const shell: Drawing = ({ P, A, T, u }) => (
  <g>
    <defs>
      <Wash u={u} id="body" top={P.light} bottom={P.shadow} />
      <Wash u={u} id="sleeve" top={A.light} bottom={A.shadow} />
    </defs>
    <Ground u={u} cy={360} rx={130} ry={10} />
    <path d="M140,92 C138,50 166,30 200,30 C234,30 262,50 260,92 C240,104 222,110 200,110 C178,110 160,104 140,92 Z" fill={P.shadow} />
    {/* contrast sleeves */}
    <path d="M146,86 L84,110 C70,160 56,236 48,306 L78,312 L104,178 L110,178 Z" fill={`url(#${u("sleeve")})`} />
    <path d="M254,86 L316,110 C330,160 344,236 352,306 L322,312 L296,178 L290,178 Z" fill={`url(#${u("sleeve")})`} />
    {/* body */}
    <path d="M146,86 C164,102 182,108 200,108 C218,108 236,102 254,86 L292,104 L292,334 C292,342 286,348 278,348 L122,348 C114,348 108,342 108,334 L108,104 Z" fill={`url(#${u("body")})`} />
    {/* zip + chest pocket zip */}
    <path d="M200,108 L200,348" stroke={A.deep} strokeWidth="5" />
    <path d="M200,108 L200,348" stroke={A.light} strokeWidth="1.5" strokeDasharray="3 3" />
    <path d="M226,150 L268,146" stroke={A.deep} strokeWidth="4" strokeLinecap="round" />
    {/* reflective hits */}
    <path d="M118,300 L160,300 M240,300 L282,300" stroke={T.shine} strokeWidth="4" strokeLinecap="round" opacity="0.9" />
    <path d="M108,336 L292,336" stroke={P.deep} strokeWidth="4" opacity="0.5" />
    <Pin x={150} y={152} s={8} fill={A.base} hole={P.base} />
  </g>
);

const shorts: Drawing = ({ P, A, T, u }) => (
  <g>
    <defs>
      <Wash u={u} id="body" top={P.light} bottom={P.shadow} />
    </defs>
    <Ground u={u} cy={322} rx={130} ry={10} />
    <path d="M100,112 L300,112 L318,300 C318,306 314,310 308,310 L216,310 C210,310 206,306 205,300 L200,196 L195,300 C194,306 190,310 184,310 L92,310 C86,310 82,306 82,300 Z" fill={`url(#${u("body")})`} />
    {/* waistband */}
    <path d="M98,96 L302,96 L304,124 L96,124 Z" fill={P.deep} />
    <path d="M100,110 L300,110" stroke={P.shadow} strokeWidth="2" strokeDasharray="6 4" />
    {/* drawcord */}
    <path d="M190,124 C186,150 180,166 176,178 M210,124 C214,150 220,166 224,178" stroke={T.base} strokeWidth="4" strokeLinecap="round" fill="none" />
    {/* side panels in the accent (mesh) */}
    <path d="M86,140 L100,128 L110,300 L84,300 Z M314,140 L300,128 L290,300 L316,300 Z" fill={A.base} opacity="0.9" />
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <circle key={i} cx={96} cy={160 + i * 22} r="2.4" fill={A.deep} />
    ))}
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <circle key={`r${i}`} cx={304} cy={160 + i * 22} r="2.4" fill={A.deep} />
    ))}
    <path d="M200,124 L200,196" stroke={P.deep} strokeWidth="2" opacity="0.5" />
    <Pin x={262} y={270} s={8} fill={A.base} hole={P.base} />
  </g>
);

const leggings: Drawing = ({ P, A, u }) => (
  <g>
    <defs>
      <Wash u={u} id="body" top={P.light} bottom={P.shadow} />
    </defs>
    <Ground u={u} cy={366} rx={110} ry={9} />
    <path d="M126,94 L274,94 L288,352 C288,358 284,362 278,362 L228,362 C222,362 218,358 217,352 L200,186 L183,352 C182,358 178,362 172,362 L122,362 C116,362 112,358 112,352 Z" fill={`url(#${u("body")})`} />
    <path d="M124,64 L276,64 L274,98 L126,98 Z" fill={P.deep} />
    <path d="M190,74 L210,74" stroke={A.base} strokeWidth="4" strokeLinecap="round" />
    <path d="M200,98 L200,186 M150,110 C146,200 140,280 140,352 M250,110 C254,200 260,280 260,352" stroke={P.deep} strokeWidth="2" opacity="0.4" fill="none" />
    <Pin x={256} y={130} s={7} fill={A.base} hole={P.base} />
  </g>
);

const bra: Drawing = ({ P, A, u }) => (
  <g>
    <defs>
      <Wash u={u} id="body" top={P.light} bottom={P.shadow} />
    </defs>
    <Ground u={u} cy={300} rx={110} ry={9} />
    {/* shoulder straps, wide and slightly splayed */}
    <path d="M136,156 L146,70 C148,62 168,62 170,70 L182,142 Z" fill={P.shadow} />
    <path d="M264,156 L254,70 C252,62 232,62 230,70 L218,142 Z" fill={P.shadow} />
    {/* body with a scoop neck */}
    <path d="M104,176 C110,152 126,140 146,138 L180,140 C186,170 214,170 220,140 L254,138 C274,140 290,152 296,176 L298,240 C266,256 234,262 200,262 C166,262 134,256 102,240 Z" fill={`url(#${u("body")})`} />
    {/* cup seams */}
    <path d="M128,182 C140,214 164,232 194,236 M272,182 C260,214 236,232 206,236" stroke={P.deep} strokeWidth="2" opacity="0.35" fill="none" />
    {/* underband */}
    <path d="M102,240 C134,256 166,262 200,262 C234,262 266,256 298,240 L298,270 C266,286 234,292 200,292 C166,292 134,286 102,270 Z" fill={P.deep} />
    <Pin x={200} y={276} s={7} fill={A.base} hole={P.deep} />
  </g>
);

const jerseyTank: Drawing = ({ P, A, u }) => (
  <g>
    <defs>
      <Wash u={u} id="body" top={P.light} bottom={P.shadow} />
    </defs>
    <Ground u={u} cy={352} rx={120} ry={10} />
    <path d="M144,66 C160,96 178,106 200,106 C222,106 240,96 256,66 L294,78 C288,120 294,148 312,162 L312,328 C312,336 306,340 298,340 L102,340 C94,340 88,336 88,328 L88,162 C106,148 112,120 106,78 Z" fill={`url(#${u("body")})`} />
    {/* reversible trim: the other side's color at neck and armholes */}
    <path d="M144,66 C160,96 178,106 200,106 C222,106 240,96 256,66" stroke={A.base} strokeWidth="10" fill="none" strokeLinecap="round" />
    <path d="M106,78 C112,120 106,148 88,162 M294,78 C288,120 294,148 312,162" stroke={A.base} strokeWidth="9" fill="none" strokeLinecap="round" />
    {/* number */}
    <text x="200" y="250" textAnchor="middle" fontFamily="'Space Grotesk', system-ui, sans-serif" fontWeight="800" fontSize="96" fill={A.base} opacity="0.95">
      23
    </text>
    <Pin x={236} y={136} s={8} fill={A.base} hole={P.base} />
  </g>
);

const jerseySoccer: Drawing = ({ P, A, T, u }) => (
  <g>
    <defs>
      <linearGradient id={u("body")} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={P.light} />
        <stop offset="0.55" stopColor={P.base} />
        <stop offset="1" stopColor={A.base} />
      </linearGradient>
    </defs>
    <Ground u={u} cy={356} rx={120} ry={10} />
    <path d={TEE} fill={`url(#${u("body")})`} />
    {/* pinstripes */}
    {[130, 160, 190, 220, 250, 270].map((x) => (
      <path key={x} d={`M${x},${x < 200 ? 110 : 110} L${x},340`} stroke={A.light} strokeWidth="1.5" opacity="0.35" />
    ))}
    {/* V-neck collar in the trim */}
    <path d="M150,78 L200,140 L250,78 L236,74 L200,120 L164,74 Z" fill={T.base} />
    {/* raglan seams */}
    <path d="M150,78 L118,170 M250,78 L282,170" stroke={P.deep} strokeWidth="2" opacity="0.35" />
    {/* sleeve cuffs */}
    <path d="M48,172 L94,192 L98,182 L52,162 Z M352,172 L306,192 L302,182 L348,162 Z" fill={T.base} />
    <circle cx="244" cy="150" r="16" fill={T.base} opacity="0.95" />
    <Pin x={244} y={150} s={7} fill={P.base} hole={T.base} />
  </g>
);

function Sock({ x, y, r, P, A }: { x: number; y: number; r: number; P: { base: string; shadow: string; light: string; deep: string }; A: { base: string } }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r})`}>
      <path d="M0,0 L56,0 L56,138 C56,166 72,178 100,182 L118,185 C136,188 142,212 126,222 C112,230 80,228 46,222 C16,216 0,198 0,172 Z" fill={P.base} stroke={P.shadow} strokeWidth="2.5" />
      <path d="M1,1 L55,1 L55,30 L1,30 Z" fill={P.light} />
      <path d="M0,18 L56,18" stroke={A.base} strokeWidth="7" />
      <path d="M18,40 L18,172 M38,40 L38,176" stroke={P.shadow} strokeWidth="1.5" opacity="0.3" />
      <path d="M92,186 C104,196 112,206 118,218" stroke={P.shadow} strokeWidth="2" fill="none" opacity="0.5" />
      <path d="M100,182 L118,185 C136,188 142,212 126,222 C116,228 98,228 82,226 C96,214 100,198 100,182 Z" fill={P.shadow} />
    </g>
  );
}

const socks: Drawing = ({ P, A, u }) => (
  <g>
    <Ground u={u} cy={330} rx={140} ry={11} />
    <Sock x={70} y={84} r={-12} P={P} A={A} />
    <Sock x={148} y={66} r={0} P={P} A={A} />
    <Sock x={226} y={60} r={12} P={P} A={A} />
  </g>
);

export const APPAREL: Record<string, Drawing> = {
  tee,
  hoodie,
  shell,
  shorts,
  leggings,
  bra,
  "jersey-tank": jerseyTank,
  "jersey-soccer": jerseySoccer,
  socks,
};
