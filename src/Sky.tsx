// A deterministic city skyline. Stable positions keep the lights still during data refreshes.
const wave = (i: number) => Math.sin(i * 19.27) * 0.5 + 0.5;
function Buildings({ near }: { near: boolean }) {
  const width = near ? 52 : 31;
  return (
    <>
      {Array.from({ length: near ? 18 : 29 }, (_, i) => {
        const height = Math.floor(
          34 + wave(i + Number(near) * 30) * (near ? 96 : 138),
        );
        return (
          <g key={i} transform={`translate(${i * width - 10} ${330 - height})`}>
            <rect
              width={width - 1}
              height={height}
              fill={near ? "#191b44" : "#41417e"}
            />
            <rect
              width={width * 0.26}
              height={height}
              fill="#b1a2ff"
              opacity=".11"
            />
            {i % 3 === 0 && (
              <path d="M8 0v-9h11v9m-6-9v-16" stroke="#35336b" fill="#35336b" />
            )}
            {Array.from({ length: Math.floor(height / 13) * 3 }, (_, j) => (
              <rect
                key={j}
                x={5 + (j % 3) * width * 0.29}
                y={9 + Math.floor(j / 3) * 12}
                width={near ? 8 : 4}
                height={near ? 4 : 3}
                fill={wave(i * 63 + j) > 0.81 ? "#ffdda6" : "#a7b9ff"}
                opacity={wave(i * 114 + j) > 0.65 ? 0.86 : 0.12}
              />
            ))}
          </g>
        );
      })}
    </>
  );
}

export function Sky() {
  return (
    <svg
      className="sky"
      viewBox="0 0 860 330"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="night" x2="0" y2="1">
          <stop stopColor="#272655" />
          <stop offset=".44" stopColor="#6862bd" />
          <stop offset=".83" stopColor="#ed9b9c" />
          <stop offset="1" stopColor="#f7bd9c" />
        </linearGradient>
        <radialGradient id="glow">
          <stop stopColor="#fff6cc" stopOpacity=".63" />
          <stop offset="1" stopColor="#f8d0df" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path fill="url(#night)" d="M0 0h860v330H0z" />
      {Array.from({ length: 90 }, (_, i) => (
        <circle
          key={i}
          cx={wave(i) * 850}
          cy={wave(i + 17) * 150}
          r={i % 8 === 0 ? 1.6 : 0.8}
          fill="#fff"
          opacity={wave(i + 42)}
        />
      ))}
      <circle cx="655" cy="97" r="124" fill="url(#glow)" />
      <circle cx="655" cy="97" r="43" fill="#fff1c9" />
      <path
        d="M441 95l99 -47m143 82h110m-255 12h85M260 83h146"
        stroke="#ffe7e0"
        strokeOpacity=".4"
        strokeWidth="2"
      />
      <path
        d="M0 271L168 145 244 200 379 144 473 219 524 170 621 204 840 133 860 136V330H0"
        fill="#6961a5"
      />
      <Buildings near={false} />
      <Buildings near />
      <path d="M0 310H860V330H0z" fill="#111432" />
    </svg>
  );
}
