import styles from "./season.module.css";

export function Imlek() {
  return (
    <>
      <rect width="240" height="110" fill="#641e2b" />
      <circle cx="120" cy="64" r="57" fill="#ffd995" />
      <path
        stroke="#e4a456"
        strokeWidth="2"
        fill="none"
        d="M0 80h48a8 8 0 1 0-8-8H10m230-12h-44a7 7 0 1 1 7-7h29M0 101h77m86-4h77"
      />
      {[
        [49, 0.72, 13],
        [191, 0.72, 7],
        [120, 1, 0],
      ].map(([x, s, y]) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
          <g
            className={styles.lantern}
            style={{ animationDelay: x === 120 ? "0s" : ".22s" }}
          >
            <path d="M0-30V98" stroke="#efaf45" strokeWidth="3" />
            <path d="M-4 78 0 74 4 78 6 96H-6Z" fill="#e2462d" />
            <ellipse
              cy="43"
              rx="36"
              ry="28"
              fill="#b31828"
              stroke="#70212b"
              strokeWidth="2"
            />
            <ellipse
              cy="43"
              rx="25"
              ry="28"
              fill="#ef4728"
              stroke="#ffbf57"
              strokeWidth="2"
            />
            <ellipse
              cy="43"
              rx="11"
              ry="28"
              fill="#fc7134"
              stroke="#ffcf68"
              strokeWidth="2"
            />
            <path
              d="M-15 14h30v7h-30zm0 51h30v7h-30z"
              fill="#f5b13e"
              stroke="#85252a"
              strokeWidth="2"
            />
            <path d="M0 32 11 43 0 54-11 43Z" fill="#ffdc79" />
          </g>
        </g>
      ))}
    </>
  );
}

export function Ramadan() {
  return (
    <>
      <rect width="240" height="110" fill="#143450" />
      <path d="M0 80Q45 50 120 69T240 59V110H0Z" fill="#236374" />
      <path d="M92 12a33 33 0 1 0 34 43A30 30 0 0 1 92 12" fill="#ffe6a0" />
      {[
        [25, 29],
        [54, 12],
        [114, 33],
        [139, 15],
        [216, 19],
        [54, 73],
      ].map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <path
            className={styles.star}
            style={{ animationDelay: `${i * 0.23}s` }}
            fill="#ffedb1"
            d="M0-8 2-2 7 0 2 2 0 8-2 2-7 0-2-2Z"
          />
        </g>
      ))}
      <g fill="#0c253a">
        <path d="M110 110V78h26c-9-29 29-34 34-49 6 15 43 20 34 49h36v32Z" />
        <path d="M170 20v15m-43 43h84" stroke="#e7b959" strokeWidth="3" />
        {[26, 116, 223].map((x) => (
          <g key={x} transform={`translate(${x} 32)`}>
            <path d="M-6 80V29h-4v-7h4V11L0 0l6 11v11h4v7H6v51Z" />
            <path d="M-9 23H9M0 12v7" stroke="#fbd27c" strokeWidth="3" />
          </g>
        ))}
        {[144, 170, 196].map((x) => (
          <path
            key={x}
            transform={`translate(${x} 84)`}
            fill="#ffce7c"
            d="M-6 21V9Q-6 4 0 0 6 4 6 9v12Z"
          />
        ))}
      </g>
    </>
  );
}

export function Nyepi() {
  return (
    <>
      <rect width="240" height="110" fill="#171d3b" />
      <path
        d="M0 0H240V90H0Z"
        fill="#aa6684"
        className={styles.dusk}
        opacity=".13"
      />
      {Array.from({ length: 44 }, (_, i) => (
        <circle
          key={i}
          fill="#f3e2bc"
          cx={(i * 79) % 239}
          cy={5 + ((i * i * 7 + i * 13) % 56)}
          r={i % 5 === 0 ? 1.5 : 0.75}
        />
      ))}
      <path
        fill="#414061"
        d="M0 70 48 37 67 50 78 45 120 73 202 42 240 62V90H0Z"
      />
      <path fill="#6c7299" d="M0 80H240V110H0Z" />
      <path
        stroke="#acacca"
        strokeWidth="2"
        d="M14 90h47m-22 8h39m112-6h31m-60 11h34"
      />
      <g fill="#10172c">
        <path d="M57 88Q111 70 184 86L160 91H82Z" />
        {[
          [132, 8, 1],
          [87, 41, 0.55],
          [169, 51, 0.43],
        ].map(([x, y, s]) => (
          <g key={x} transform={`translate(${x} ${y}) scale(${s})`}>
            <path d="M-13 79V32H13V79ZM-3 35V7L0 0 3 7V35Z" />
            {[0, 1, 2, 3, 4].map((i) => (
              <path
                key={i}
                transform={`translate(0 ${i * 12 + 6}) scale(${0.55 + i * 0.13} 1)`}
                d="M-30 17Q-12 13 0 0 12 13 30 17Q0 23-30 17Z"
              />
            ))}
          </g>
        ))}
      </g>
    </>
  );
}

export function Idulfitri() {
  return (
    <>
      <rect width="240" height="110" fill="#104b42" />
      <path
        fill="#447d52"
        d="M0 100V16q25 43 19 70Q27 40 52 17q-6 48-31 73l34-15-28 35H0Zm240 0V16q-25 43-19 70-8-46-33-69 6 48 31 73l-34-15 28 35h27Z"
      />
      <circle cx="120" cy="49" r="49" fill="#f6d78d" />
      {[
        [87, 1],
        [155, 0.83],
      ].map(([x, s], i) => (
        <g key={i} transform={`translate(${x} 0) scale(${s})`}>
          <g
            className={styles.ketupat}
            style={{ animationDelay: i ? ".25s" : "0s" }}
          >
            <path d="M0-5V21" stroke="#94bc5b" strokeWidth="5" />
            <path
              fill="#b6d76c"
              d="M-4 73-23 104-12 100-7 107 1 75 10 108 15 99 25 102 5 72Z"
            />
            <g transform="translate(0 45) rotate(45)">
              <rect
                x="-24"
                y="-24"
                width="48"
                height="48"
                fill="#e0ed8c"
                stroke="#205637"
                strokeWidth="5"
              />
              {Array.from({ length: 16 }, (_, j) => (
                <rect
                  key={j}
                  x={(j % 4) * 12 - 24}
                  y={Math.floor(j / 4) * 12 - 24}
                  width="12"
                  height="12"
                  fill={(j + Math.floor(j / 4)) % 2 ? "#6c9e42" : "#d5e680"}
                  stroke="#497532"
                  strokeWidth="1"
                />
              ))}
            </g>
          </g>
        </g>
      ))}
    </>
  );
}

export function Waisak() {
  return (
    <>
      <rect width="240" height="110" fill="#744663" />
      <circle cx="120" cy="54" r="47" fill="#ffbb79" />
      <circle cx="120" cy="54" r="39" fill="#ffda98" />
      <path fill="#ad6574" d="M0 43 35 35 91 61 135 58 203 33 240 47V78H0Z" />
      <path fill="#245361" d="M0 69H240V110H0Z" />
      {[0, 1].map((i) => (
        <ellipse
          key={i}
          className={styles.ripple}
          cx="120"
          cy="84"
          rx={99 - i * 22}
          ry={19 - i * 6}
          stroke="#efbc98"
          strokeWidth="2"
          fill="none"
          style={{ animationDelay: `${i * 0.55}s` }}
        />
      ))}
      <path
        d="M120 82Q85 58 55 77q14 18 65 5 40 15 65-5-22-16-65 5Z"
        fill="#608f74"
      />
      {[-66, 66, -37, 37, 0].map((angle) => (
        <path
          key={angle}
          transform={`rotate(${angle} 120 81)`}
          d="M120 81Q86 61 120 23 154 61 120 81Z"
          fill={
            angle === 0
              ? "#fff4e3"
              : Math.abs(angle) > 40
                ? "#df657c"
                : "#ffa3a2"
          }
          stroke="#943857"
          strokeWidth="2"
        />
      ))}
      <circle cx="120" cy="73" r="7" fill="#f7ad4c" />
    </>
  );
}

export function Independence() {
  return (
    <>
      <rect width="240" height="110" fill="#8ac4cf" />
      <path
        d="M0 51h56q-2-10-15-9-9-22-28-7L0 36Zm240-24h-64q4-11 19-8 12-20 30-3l15 2Z"
        fill="#fff8db"
      />
      <path fill="#477e7d" d="M0 72 41 62 101 89 192 56 240 72V110H0Z" />
      <path fill="#285953" d="M0 96 71 87 120 98 240 71V110H0Z" />
      <path d="M69 105V10" stroke="#6e4732" strokeWidth="5" />
      <circle cx="69" cy="9" r="5" fill="#ffd568" />
      <g className={styles.flag}>
        <path
          fill="#fffdf4"
          d="M71 16C108-4 135 40 177 18V74C135 96 108 52 71 72Z"
        />
        <path
          fill="#d6222a"
          d="M71 16C108-4 135 40 177 18V46C135 68 108 24 71 44Z"
        />
        <path d="M106 15Q132 29 129 80L109 71Z" fill="#8c2026" opacity=".13" />
      </g>
      {[0, 1].map((i) => (
        <g key={i} transform={i ? "translate(240 0) scale(-1 1)" : undefined}>
          <path
            d="M0 60Q33 91 101 102"
            fill="none"
            stroke="#773d30"
            strokeWidth="2"
          />
          {[0, 1, 2, 3, 4].map((j) => (
            <path
              key={j}
              transform={`translate(${j * 18} ${60 + j * 14 - j * j * 1.25}) rotate(${34 - j * 4})`}
              d="M0 0H18L9 16Z"
              fill={j % 2 ? "#fff9e9" : "#d5282d"}
            />
          ))}
        </g>
      ))}
    </>
  );
}
