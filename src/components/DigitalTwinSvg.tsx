import { MachineStatus } from '../types/sentinel';

interface DigitalTwinSvgProps {
  machineCode: string;
  machineName: string;
  temperature: number;
  vibration: number;
  pressure: number;
  rpm: number;
  failureProbability: number;
  anomalyScore: number;
  healthStatus: MachineStatus;
  running: boolean;
  speedMultiplier: number;
}

export function DigitalTwinSvg({
  machineCode,
  machineName,
  temperature,
  vibration,
  pressure,
  rpm,
  failureProbability,
  anomalyScore,
  healthStatus,
  running,
  speedMultiplier,
}: DigitalTwinSvgProps) {
  const statusStroke =
    healthStatus === 'CRITICAL'
      ? '#EF4444'
      : healthStatus === 'WARNING'
        ? '#F59E0B'
        : '#10B981';

  const thermalFill =
    temperature >= 92
      ? 'rgba(239, 68, 68, 0.25)'
      : temperature >= 80
        ? 'rgba(245, 158, 11, 0.22)'
        : 'rgba(6, 182, 212, 0.16)';

  const spinDurationSec =
    running && rpm > 0 ? Math.max(0.25, 2400 / (rpm * Math.max(speedMultiplier, 0.5))) : 0;

  const pressureAngle = Math.min(180, Math.max(0, ((pressure - 60) / 120) * 180));
  const vibBars = Math.min(8, Math.max(1, Math.round(vibration)));

  return (
    <div className="rounded-lg border border-slate-800 bg-[#0B1120] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-800/80 text-xs">
        <span className="font-mono text-slate-300">
          {machineCode} · {machineName}
        </span>
        <span className="text-slate-400">
          Decision-Support 2D Digital Twin · Simulated Scenario
        </span>
      </div>

      <svg
        viewBox="0 0 760 320"
        className="w-full h-auto"
        role="img"
        aria-label={`2D Digital Twin visualization for ${machineCode}`}
      >
        <defs>
          <pattern id="twinGrid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#1E293B" strokeWidth="0.6" />
          </pattern>
        </defs>
        <rect width="760" height="320" fill="url(#twinGrid)" rx="8" />

        {/* Base Plinth */}
        <rect x="90" y="246" width="580" height="26" rx="4" fill="#1E293B" stroke="#334155" />

        {/* Drive Motor Housing */}
        <rect
          x="120"
          y="112"
          width="190"
          height="134"
          rx="8"
          fill={thermalFill}
          stroke={statusStroke}
          strokeWidth="2"
        />
        <text x="136" y="138" fill="#94A3B8" fontSize="11" fontFamily="JetBrains Mono, monospace">
          STATOR / MOTOR CORE
        </text>
        <text x="136" y="170" fill="#F8FAFC" fontSize="22" fontWeight="600" fontFamily="JetBrains Mono, monospace">
          {temperature.toFixed(1)} °C
        </text>
        <text x="136" y="192" fill="#94A3B8" fontSize="11" fontFamily="Plus Jakarta Sans, sans-serif">
          Thermal Envelope
        </text>

        {/* Connecting Coupling Shaft */}
        <rect x="310" y="166" width="84" height="26" fill="#334155" stroke="#475569" />
        <line x1="330" y1="166" x2="330" y2="192" stroke="#64748B" strokeWidth="2" />
        <line x1="374" y1="166" x2="374" y2="192" stroke="#64748B" strokeWidth="2" />

        {/* Main Rotor Assembly */}
        <circle
          cx="470"
          cy="179"
          r="74"
          fill="#0F172A"
          stroke={statusStroke}
          strokeWidth="2.5"
        />
        <circle cx="470" cy="179" r="56" fill="none" stroke="#1E293B" strokeDasharray="5 4" />

        <g
          style={
            spinDurationSec > 0
              ? {
                  transformOrigin: '470px 179px',
                  animation: `spin ${spinDurationSec}s linear infinite`,
                }
              : undefined
          }
        >
          <line x1="470" y1="116" x2="470" y2="242" stroke="#38BDF8" strokeWidth="4" strokeLinecap="round" />
          <line x1="407" y1="179" x2="533" y2="179" stroke="#38BDF8" strokeWidth="4" strokeLinecap="round" />
          <line x1="426" y1="135" x2="514" y2="223" stroke="#0EA5E9" strokeWidth="2.5" strokeLinecap="round" />
          <line x1="514" y1="135" x2="426" y2="223" stroke="#0EA5E9" strokeWidth="2.5" strokeLinecap="round" />
        </g>
        <circle cx="470" cy="179" r="14" fill="#1E293B" stroke="#38BDF8" strokeWidth="2" />

        {/* RPM Callout */}
        <text x="470" y="84" textAnchor="middle" fill="#94A3B8" fontSize="11" fontFamily="JetBrains Mono, monospace">
          ROTOR SPEED: {Math.round(rpm)} RPM
        </text>

        {/* Vibration Amplitude Bars */}
        <g transform="translate(574, 112)">
          <rect width="146" height="62" rx="6" fill="#0F172A" stroke="#334155" />
          <text x="12" y="20" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
            VIBRATION: {vibration.toFixed(2)} mm/s
          </text>
          {Array.from({ length: 8 }).map((_, idx) => (
            <rect
              key={idx}
              x={12 + idx * 15}
              y={32}
              width="10"
              height="18"
              rx="2"
              fill={
                idx < vibBars
                  ? vibBars >= 6
                    ? '#EF4444'
                    : vibBars >= 4
                      ? '#F59E0B'
                      : '#06B6D4'
                  : '#1E293B'
              }
            />
          ))}
        </g>

        {/* Pressure Gauge Block */}
        <g transform="translate(574, 184)">
          <rect width="146" height="62" rx="6" fill="#0F172A" stroke="#334155" />
          <text x="12" y="20" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
            PRESSURE: {pressure.toFixed(1)} bar
          </text>
          <rect x="12" y="34" width="122" height="10" rx="4" fill="#1E293B" />
          <rect
            x="12"
            y="34"
            width={Math.max(8, (pressureAngle / 180) * 122)}
            height="10"
            rx="4"
            fill={pressure > 145 || pressure < 75 ? '#F59E0B' : '#38BDF8'}
          />
        </g>

        {/* Top Telemetry Strip inside Canvas */}
        <g transform="translate(24, 18)">
          <rect width="230" height="46" rx="6" fill="#0F172A" stroke={statusStroke} />
          <text x="14" y="20" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
            TWIN STATUS · ANOMALY {anomalyScore.toFixed(2)}
          </text>
          <text x="14" y="37" fill={statusStroke} fontSize="13" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            {healthStatus} · RISK {(failureProbability * 100).toFixed(1)}%
          </text>
        </g>
      </svg>

      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
