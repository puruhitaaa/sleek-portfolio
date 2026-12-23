export const scenes = {
  everyday: "Everyday",
  imlek: "Imlek",
  ramadan: "Ramadan",
  nyepi: "Nyepi",
  idulfitri: "Idulfitri",
  harkitnas: "Hari Kebangkitan Nasional",
  waisak: "Waisak",
  independence: "Hari Kemerdekaan",
  christmas: "Christmas",
};

export type Scene = keyof typeof scenes;
export type Selection = Scene | "auto";

export function selection(value: string | null): Selection {
  return value && Object.hasOwn(scenes, value) ? (value as Scene) : "auto";
}

type SeasonWindow = readonly [id: Scene, start: string, end?: string];

const annual: SeasonWindow[] = [
  ["harkitnas", "05-20"],
  ["independence", "08-17"],
  ["christmas", "12-20", "12-25"],
];

// Inclusive Jakarta dates. See DESIGN.md for the decrees and Ramadan estimates.
// List single-day celebrations before longer periods so Nyepi takes priority.
const movable: Record<string, SeasonWindow[]> = {
  "2026": [
    ["imlek", "02-17"],
    ["nyepi", "03-19"],
    ["waisak", "05-31"],
    ["ramadan", "02-19", "03-20"],
    ["idulfitri", "03-21", "03-22"],
  ],
  "2027": [
    ["imlek", "02-06"],
    ["nyepi", "03-08"],
    ["waisak", "05-20"],
    ["ramadan", "02-08", "03-09"],
    ["idulfitri", "03-10", "03-11"],
  ],
};

const jakarta = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  day: "2-digit",
  month: "2-digit",
});

export function scenesOn(date: Date): Scene[] {
  const parts = jakarta.formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  const day = `${part("month")}-${part("day")}`;
  const dates = [...annual, ...(movable[part("year") ?? ""] ?? [])];
  const matches = dates
    .filter(([, start, end = start]) => day >= start && day <= end)
    .map(([id]) => id);
  return matches.length ? matches : ["everyday"];
}
