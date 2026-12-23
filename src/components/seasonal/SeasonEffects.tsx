import type { Scene } from "./calendar";
import styles from "./effects.module.css";

type Holiday = Exclude<Scene, "everyday">;

const motifs = {
  imlek: (
    <>
      <path fill="#cc3928" d="M4 6Q12 1 20 6L17 18H7Z" />
      <path fill="#f6b83d" d="M8 6Q12 4 16 6L14 17H10Z" />
      <path stroke="#a94622" strokeWidth="2" d="M7 18H17M12 19V23" />
    </>
  ),
  ramadan: (
    <path
      fill="currentColor"
      d="M12 0 14 9 22 12 14 14 12 24 10 14 2 12 10 9Z"
    />
  ),
  nyepi: (
    <>
      <circle cx="12" cy="12" r="11" fill="currentColor" opacity=".18" />
      <circle cx="12" cy="12" r="4" fill="currentColor" />
    </>
  ),
  idulfitri: (
    <>
      <path fill="currentColor" d="M2 22Q0 4 22 2 21 21 2 22Z" />
      <path
        d="M2 22 17 7M10 14v-5m-3 8h6"
        stroke="#e7ed9d"
        strokeWidth="1.5"
        fill="none"
      />
    </>
  ),
  harkitnas: (
    <>
      <path
        d="M1 4q6-2 11 3 5-5 11-3v15q-6-2-11 2-5-4-11-2Z"
        fill="currentColor"
      />
      <path
        stroke="#fff1ce"
        strokeWidth="1.5"
        d="M12 7v14M4 8l5 1m6 0 5-1M4 12l5 1m6 0 5-1"
      />
    </>
  ),
  waisak: (
    <>
      <path fill="currentColor" d="M12 22Q-2 14 12 1q14 13 0 21Z" />
      <path d="M12 22V8" stroke="#ffdbd4" strokeWidth="1.5" />
    </>
  ),
  independence: (
    <>
      <path
        d="M5 2Q12 6 19 2L16 22 10 18 3 22Z"
        fill="#fffcf3"
        stroke="#b65949"
      />
      <path d="M5 2Q12 6 19 2L18 11Q11 15 4 11Z" fill="#dc2926" />
    </>
  ),
  christmas: <circle fill="currentColor" cx="12" cy="12" r="10" />,
} satisfies Record<Holiday, React.ReactNode>;

export default function SeasonEffects({
  scene,
  continuous,
}: {
  scene: Holiday;
  continuous: boolean;
}) {
  const count = scene === "christmas" ? 15 : 7;
  return (
    <div
      aria-hidden="true"
      className={styles.effects}
      data-season={scene}
      data-repeat={continuous}
    >
      {[0, 1].map((side) => (
        <div key={side} className={styles.margin}>
          {Array.from({ length: count }, (_, i) => {
            // Stagger both sides deterministically, keeping the first three spread over phone screens.
            const seed = i * 2 + side;
            const phase = ((seed * 37) % 100) / 100;
            return (
              <svg
                key={i}
                viewBox="0 0 24 24"
                style={{
                  left: `${16 + ((seed * 43) % 68)}%`,
                  top: `${10 + ((i * 31 + side * 13) % 82)}%`,
                  animationDelay: `${continuous ? -phase * 7 : phase * 0.95}s`,
                  animationDuration: `${continuous ? 6 + (seed % 4) : 3.8}s`,
                }}
              >
                {motifs[scene]}
              </svg>
            );
          })}
        </div>
      ))}
    </div>
  );
}
