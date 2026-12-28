/**
 * Line-art campus behind the login card. Every piece is drawn in the same
 * 1344 x 756 frame as the design, so the shapes line up with it; CSS places
 * each piece on its own corner so it still fits on phones and wide screens.
 */
const line = { fill: 'none', vectorEffect: 'non-scaling-stroke' };

function Tree({ x, base, cy, rx, ry }) {
  return (
    <g>
      <ellipse cx={x} cy={cy} rx={rx} ry={ry} />
      <path d={`M${x} ${base} V${cy - ry * 0.45} M${x} ${cy + ry * 0.2} l${-rx * 0.5} ${-ry * 0.4} M${x} ${cy + ry * 0.45} l${rx * 0.5} ${-ry * 0.4}`} />
    </g>
  );
}

const arch = (cx, w, bottom, spring) => {
  const r = w / 2;
  return `M${cx - r} ${bottom} V${spring} A${r} ${r} 0 0 1 ${cx + r} ${spring} V${bottom}`;
};

function Piece({ className, viewBox, children }) {
  return (
    <svg className={`fl-piece ${className}`} viewBox={viewBox} aria-hidden="true" focusable="false">
      <g {...line}>{children}</g>
    </svg>
  );
}

export default function LoginBackdrop() {
  return (
    <div className="fl-art" aria-hidden="true">
      {/* geometry: horizon, circles and guide lines */}
      <svg className="fl-geo" viewBox="0 0 1344 756" preserveAspectRatio="xMidYMid slice" focusable="false">
        <g {...line}>
          <path d="M0 378 H1344" className="fl-horizon" />
          <path d="M880 92 H1344 M1180 0 V180 M1180 180 H1344 M940 0 L1120 180 M1250 0 L1344 94 M1180 40 L1320 180" />
          <circle cx="1236" cy="96" r="56" />
          <path d="M432 384 V470" strokeDasharray="5 6" />
          <path d="M330 520 A150 150 0 0 1 580 420" />
          <circle cx="115" cy="486" r="13" />
          <path d="M0 520 H150 M60 380 L0 440" />
          <path d="M960 400 A120 120 0 0 0 1200 400" />
          <path d="M1180 440 H1300" />
          <path d="M1310 440 H1344" strokeDasharray="4 5" />
        </g>
      </svg>

      {/* top left: clock tower and arcade */}
      <Piece className="fl-tl" viewBox="20 36 440 344">
        <Tree x={55} base={378} cy={305} rx={16} ry={27} />
        <path d="M68 378 V318 H184 M246 318 H300 V378" />
        <path d={`${arch(96, 18, 378, 346)} ${arch(126, 18, 378, 346)} ${arch(156, 18, 378, 346)} ${arch(272, 18, 378, 346)}`} />
        {/* tower */}
        <path d="M184 378 V208 M246 208 V378" />
        <rect x="180" y="200" width="70" height="8" />
        <path d={arch(215, 24, 378, 352)} />
        <path d={`${arch(206, 8, 320, 244)} ${arch(224, 8, 320, 244)}`} />
        <rect x="182" y="138" width="66" height="62" />
        <circle cx="215" cy="169" r="17" />
        <path d="M215 169 V158 M215 169 H224" />
        <path d="M182 138 L186 120 L190 138 M240 138 L244 120 L248 138" />
        <rect x="194" y="100" width="42" height="38" />
        <path d={`${arch(205, 6, 130, 113)} ${arch(215, 6, 130, 113)} ${arch(225, 6, 130, 113)}`} />
        <rect x="190" y="94" width="50" height="6" />
        <path d="M196 94 L215 52 L234 94 M215 52 V42" />
        {/* small temple */}
        <path d="M290 286 L357 252 L424 286 Z" />
        <rect x="295" y="286" width="125" height="10" />
        <path d="M306 296 V372 M314 296 V372 M322 296 V372 M392 296 V372 M400 296 V372 M408 296 V372" />
        <path d={arch(357, 46, 378, 330)} />
        <path d="M290 372 H424" />
        <Tree x={437} base={378} cy={332} rx={14} ry={21} />
      </Piece>

      {/* top right: classical hall */}
      <Piece className="fl-tr" viewBox="880 156 440 224">
        <path d="M886 378 V250 H1000 M1170 250 H1280 V378 M886 258 H1000 M1170 258 H1280" />
        <path d="M896 292 h14 v22 h-14 Z M922 292 h14 v22 h-14 Z M948 292 h14 v22 h-14 Z M974 292 h14 v22 h-14 Z M1182 292 h14 v22 h-14 Z M1208 292 h14 v22 h-14 Z M1234 292 h14 v22 h-14 Z M1258 292 h14 v22 h-14 Z" />
        <path d="M993 205 L1085 168 L1177 205 Z M1012 201 L1085 176 L1158 201" />
        <rect x="985" y="205" width="200" height="13" />
        <path d="M1000 218 V378 M1170 218 V378" />
        <path d="M1011 224 V366 M1019 224 V366 M1046 224 V366 M1054 224 V366 M1116 224 V366 M1124 224 V366 M1151 224 V366 M1159 224 V366" />
        <path d={`${arch(1032, 16, 320, 262)} ${arch(1138, 16, 320, 262)}`} />
        <path d={arch(1085, 44, 378, 300)} />
        <path d="M1074 378 V336 H1096 V378" />
        <path d="M990 366 H1180 M984 372 H1186" />
        <path d="M900 378 a10 10 0 0 1 20 0" />
        <Tree x={1300} base={378} cy={330} rx={16} ry={25} />
      </Piece>

      {/* bottom left: gate building */}
      <Piece className="fl-bl" viewBox="56 470 404 286">
        <Tree x={76} base={756} cy={682} rx={16} ry={27} />
        <path d="M90 756 V570 H175 M330 570 H415 V756 M90 578 H175 M330 578 H415" />
        <path d="M102 596 h14 v24 h-14 Z M124 596 h14 v24 h-14 Z M146 596 h14 v24 h-14 Z M102 646 h14 v24 h-14 Z M124 646 h14 v24 h-14 Z M146 646 h14 v24 h-14 Z M344 596 h14 v24 h-14 Z M366 596 h14 v24 h-14 Z M388 596 h14 v24 h-14 Z M344 646 h14 v24 h-14 Z M366 646 h14 v24 h-14 Z M388 646 h14 v24 h-14 Z" />
        <path d="M168 530 L252 478 L336 530 Z" />
        <rect x="160" y="530" width="185" height="15" />
        <path d="M175 545 V756 M330 545 V756" />
        <path d={`${arch(200, 14, 588, 562)} ${arch(226, 14, 588, 562)} ${arch(252, 14, 588, 562)} ${arch(278, 14, 588, 562)} ${arch(304, 14, 588, 562)}`} />
        <path d={arch(252, 82, 756, 662)} />
        <path d={arch(252, 64, 756, 666)} />
        <rect x="247" y="614" width="10" height="12" />
        <Tree x={432} base={756} cy={692} rx={16} ry={25} />
      </Piece>

      {/* bottom right: library */}
      <Piece className="fl-br" viewBox="820 444 510 312">
        <Tree x={846} base={756} cy={700} rx={18} ry={27} />
        <path d="M862 756 V592 H948 M862 600 H948" />
        <path d="M876 614 h16 v20 h-16 Z M906 614 h16 v20 h-16 Z M876 652 h16 v20 h-16 Z M906 652 h16 v20 h-16 Z M876 690 h16 v20 h-16 Z M906 690 h16 v20 h-16 Z" />
        <path d="M950 528 L1112 455 L1274 528 Z M976 523 L1112 463 L1248 523" />
        <circle cx="1112" cy="500" r="14" />
        <rect x="945" y="528" width="335" height="32" />
        <text x="1112" y="550" textAnchor="middle" className="fl-lib-text">UNIVERSITY LIBRARY</text>
        <path d="M955 566 H1270" />
        {[972, 1012, 1052, 1172, 1212, 1252].map((x) => (
          <path key={x} d={`M${x - 7} 572 h14 M${x - 5} 572 V732 M${x + 5} 572 V732 M${x - 8} 732 h16`} />
        ))}
        <path d="M1086 600 h14 v22 h-14 Z M1124 600 h14 v22 h-14 Z" />
        <path d={arch(1112, 44, 740, 690)} />
        <path d="M940 740 H1286 M932 748 H1294" />
        <Tree x={1306} base={756} cy={706} rx={15} ry={24} />
      </Piece>
    </div>
  );
}
