import {
  Imlek,
  Ramadan,
  Nyepi,
  Idulfitri,
  Waisak,
  Independence,
} from "./HolidayArt";
import type { Scene } from "./calendar";
import styles from "./season.module.css";

function Christmas() {
  return (
    <>
      <rect
        width="240"
        height="110"
        className="fill-[#275069] dark:fill-[#172f48]"
      />
      <circle cx="185" cy="28" r="17" fill="#fff3c4" />
      <path
        fill="#7399a8"
        d="M0 66 48 31 89 67 137 46 165 61 202 38 240 62V110H0Z"
      />
      <path fill="#c5dce1" d="M0 78Q54 55 110 77T240 60V110H0Z" />
      {[
        [20, 88, 1.2],
        [45, 81, 0.8],
        [69, 83, 0.55],
        [170, 80, 0.7],
        [193, 85, 1],
        [221, 92, 1.4],
      ].map(([x, y, s]) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
          <path
            fill="#123942"
            d="M-2 0v-9h-16l10-15h-6l10-15h-5L0-60l9 21H4l10 15H8L18-9H2v9Z"
          />
          <path
            fill="#ebf6f5"
            d="M-9-39 0-60 6-46 0-50-2-44Zm-5 15 8-12 5 4 7-2-8 6-4-3Z"
          />
        </g>
      ))}
      <path fill="#ab4833" d="M79 89V60l24-22 48 21v30Z" />
      <path fill="#73362c" d="M104 38h34l18 23h-34Z" />
      <path fill="#863629" d="M130 48V30h9v18" />
      <path
        fill="none"
        stroke="#fff8e6"
        strokeWidth="6"
        strokeLinejoin="round"
        d="m73 63 30-26 22 24h32l-18-24h-36"
      />
      <path fill="#ffd27c" d="M94 89V66h14v23m21-11V66h15v12" />
      <path stroke="#8f4529" strokeWidth="2" d="M136 66v12m-7-6h15" />
      <path fill="#f6fbfa" d="M0 93Q46 79 107 89T240 86V110H0Z" />
      <path fill="#f4d092" d="M94 89h14l19 21H83l24-11Z" />
      <path fill="#ffdf89" d="m66 10 2 8 8 2-8 2-2 8-2-8-8-2 8-2Z" />
      {[0, 1].map((layer) => (
        <g
          key={layer}
          className={layer ? styles.flakes : styles.distant}
          fill="white"
        >
          {Array.from({ length: 4 }, (_, row) => (
            <g key={row} transform={`translate(0 ${(row - 1) * 40})`}>
              {Array.from({ length: layer ? 7 : 15 }, (_, i) => (
                <circle
                  key={i}
                  cx={(i * 83 + layer * 24) % 241}
                  cy={(i * i * 17 + i * 3) % 40}
                  r={layer ? 1.9 : 1}
                />
              ))}
            </g>
          ))}
        </g>
      ))}
    </>
  );
}

function Sunrise({ book }: { book: boolean }) {
  return (
    <>
      <rect
        width="240"
        height="110"
        className="fill-[#f6dbad] dark:fill-[#aa6250]"
      />
      <g className={book ? styles.sun : undefined}>
        <circle
          cx={book ? 120 : 164}
          cy="42"
          r="31"
          fill={book ? "#c54330" : "#e68642"}
        />
        <path
          d="M15 31h53m-35 6h52m94-16h44m-58 6h42"
          stroke="#fff0ce"
          strokeWidth="3"
        />
      </g>
      <path
        fill={book ? "#b76545" : "#668982"}
        d="M0 52 42 35 72 56 109 47 162 65 212 38 240 49V110H0Z"
      />
      <path
        fill={book ? "#863929" : "#305a55"}
        d="M0 64Q65 52 118 75L240 53V110H0Z"
      />
      <path
        d="M0 76Q94 64 157 97T250 84M0 82Q94 70 157 103M0 94Q76 75 139 107M87 108Q113 76 240 71M155 108Q174 87 240 86"
        fill="none"
        stroke="#fae2a6"
        strokeOpacity=".65"
        strokeWidth="2"
      />
      <path
        d="M30 18q6-1 9 5 1-6 8-8m12 9q4 0 6 4 1-5 7-6"
        fill="none"
        stroke="#553729"
        strokeWidth="2"
      />
      {book && (
        <g stroke="#643023" strokeLinejoin="round">
          <path
            fill="#442721"
            strokeWidth="4"
            d="M48 87 64 48l56 12 56-12 16 39-72 11Z"
          />
          <path
            fill="#dfad72"
            d="m52 83 13-40 55 12 55-12 13 40q-42-3-68 12-26-15-68-12Z"
          />
          <path
            fill="#fff2cf"
            strokeWidth="2"
            d="M56 78 68 39q32-2 52 14 20-16 52-14l12 39q-36-3-64 14-28-17-64-14Z"
          />
          <path
            fill="none"
            d="M120 53v39m11-35q15-10 34-10m-34 17q15-10 38-10m-38 17q15-10 40-10m-40 17q15-10 42-10"
          />
          <path fill="#cf3425" stroke="none" d="m144 40 9-2 5 58-6-5-5 7Z" />
          <path fill="white" stroke="none" d="m145 61 9-2 1 11-9 2Z" />
          <text
            x="71"
            y="64"
            transform="rotate(8 86 61)"
            fill="#723323"
            stroke="none"
            fontSize="17"
            fontFamily="Georgia,serif"
            fontWeight="bold"
          >
            1908
          </text>
        </g>
      )}
    </>
  );
}

const artwork = {
  christmas: Christmas,
  everyday: () => <Sunrise book={false} />,
  harkitnas: () => <Sunrise book />,
  imlek: Imlek,
  ramadan: Ramadan,
  nyepi: Nyepi,
  idulfitri: Idulfitri,
  waisak: Waisak,
  independence: Independence,
} satisfies Record<Scene, React.ComponentType>;

export default function Stamp({ scene }: { scene: Scene }) {
  const Artwork = artwork[scene];
  return (
    <span className={styles.stamp} aria-hidden="true">
      <svg viewBox="0 0 240 110" className="block w-full">
        <Artwork />
      </svg>
    </span>
  );
}
