// Three sine waves 120° apart (R, Y, B) scrolling continuously. Pure SVG + CSS,
// no JavaScript, so it renders on the server and respects reduced motion.

const W = 800;

function wavePath(phaseDeg: number, amplitude: number, mid: number, periods: number) {
  const pts: string[] = [];
  const steps = 160;
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * W * 2;
    const y = mid - amplitude * Math.sin(((x / W) * periods * 2 * Math.PI) + (phaseDeg * Math.PI) / 180);
    pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(" ");
}

export default function PhaseWaves({ height = 160, amplitude = 52, periods = 2, className = "" }: {
  height?: number;
  amplitude?: number;
  periods?: number;
  className?: string;
}) {
  const mid = height / 2;
  const waves = [
    { color: "var(--color-phase-r)", deg: 0, label: "R" },
    { color: "var(--color-phase-y)", deg: -120, label: "Y" },
    { color: "var(--color-phase-b)", deg: -240, label: "B" },
  ];
  return (
    <div className={`relative overflow-hidden ${className}`} aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="w-full h-full">
        <defs>
          <linearGradient id="wave-fade" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.12" stopColor="#fff" stopOpacity="1" />
            <stop offset="0.88" stopColor="#fff" stopOpacity="1" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id="wave-mask"><rect width={W} height={height} fill="url(#wave-fade)" /></mask>
        </defs>
        <line x1="0" x2={W} y1={mid} y2={mid} stroke="rgba(148,163,184,0.18)" strokeDasharray="4 6" />
        <g mask="url(#wave-mask)">
          {waves.map(w => (
            <g key={w.label} className="animate-wave" style={{ transformBox: "fill-box" }}>
              <path d={wavePath(w.deg, amplitude, mid, periods)} fill="none" stroke={w.color} strokeWidth="2.2" strokeLinecap="round" opacity="0.95" />
              <path d={wavePath(w.deg, amplitude, mid, periods)} fill="none" stroke={w.color} strokeWidth="9" opacity="0.12" />
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
