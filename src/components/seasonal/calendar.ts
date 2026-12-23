import cache from "./calendar-cache.json";
import overrides from "./calendar-overrides.json";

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

const movable = ["imlek", "nyepi", "waisak", "idulfitri", "ramadan"] as const;
type Movable = (typeof movable)[number];
type Dates = Record<Movable, string[]>;
type Cache = Record<string, { source: string; dates: Dates }>;
type Overrides = Record<string, Partial<Dates>>;

const jakarta = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  day: "2-digit",
  month: "2-digit",
});

function dateKey(year: string, day: string) {
  const key = `${year}-${day}`;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(key) ||
    !Number.isFinite(Date.parse(key)) ||
    new Date(key).toISOString().slice(0, 10) !== key
  ) {
    throw new Error(`Invalid seasonal date: ${key}`);
  }
  return key;
}

function addDays(key: string, days: number) {
  return new Date(Date.parse(key) + days * 86400000).toISOString().slice(0, 10);
}

// Build once. Each override replaces one holiday's start dates for one year.
export function createCalendar(records: Cache, corrections: Overrides) {
  const active = new Map<string, Scene[]>();
  const starts: Record<Movable, string[]> = {
    imlek: [],
    nyepi: [],
    waisak: [],
    idulfitri: [],
    ramadan: [],
  };
  for (const year of new Set([
    ...Object.keys(records),
    ...Object.keys(corrections),
  ])) {
    const dates = { ...records[year]?.dates, ...corrections[year] };
    for (const [id, days] of Object.entries(dates)) {
      if (!Object.hasOwn(starts, id) || !Array.isArray(days))
        throw new Error(`Invalid calendar entry: ${year} ${id}`);
      for (const day of days) starts[id as Movable].push(dateKey(year, day));
    }
  }
  for (const id of movable) {
    for (const start of starts[id]) {
      // A future year's Eid can end a December Ramadan. Never extend past 30 days.
      const length = id === "ramadan" ? 30 : id === "idulfitri" ? 2 : 1;
      for (let offset = 0; offset < length; offset++) {
        const day = addDays(start, offset);
        const matches = active.get(day) ?? [];
        if (id === "ramadan" && matches.includes("idulfitri")) break;
        if (!matches.includes(id)) matches.push(id);
        active.set(day, matches);
      }
    }
  }

  return (date: Date): Scene[] => {
    const parts = jakarta.formatToParts(date);
    const part = (type: string) => parts.find((p) => p.type === type)?.value;
    const day = `${part("month")}-${part("day")}`;
    const matches: Scene[] = [];
    if (day === "05-20") matches.push("harkitnas");
    if (day === "08-17") matches.push("independence");
    matches.push(...(active.get(`${part("year")}-${day}`) ?? []));
    if (day >= "12-20" && day <= "12-25") {
      if (day === "12-25") matches.unshift("christmas");
      else matches.push("christmas");
    }
    return matches.length ? matches : ["everyday"];
  };
}

export const scenesOn = createCalendar(cache, overrides);
