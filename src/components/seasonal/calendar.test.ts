import { throws } from "node:assert/strict";
import { expect, test } from "bun:test";
import cache from "./calendar-cache.json";
import overrides from "./calendar-overrides.json";
import { createCalendar, scenesOn, selection } from "./calendar";

test("season boundaries follow Jakarta midnight every year", () => {
  const annual = createCalendar({}, {});
  for (const [instant, expected] of [
    ["2026-12-19T16:59:59Z", "everyday"],
    ["2026-12-19T17:00:00Z", "christmas"],
    ["2026-12-25T16:59:59Z", "christmas"],
    ["2026-12-25T17:00:00Z", "everyday"],
    ["2027-05-19T16:59:59Z", "everyday"],
    ["2027-05-19T17:00:00Z", "harkitnas"],
    ["2027-05-20T16:59:59Z", "harkitnas"],
    ["2027-05-20T17:00:00Z", "everyday"],
    ["2028-12-24T00:00:00Z", "christmas"],
  ] as const)
    expect(annual(new Date(instant))[0]).toBe(expected);
});

test("the bundled calendar activates every effective start date", () => {
  for (const [year, record] of Object.entries(cache)) {
    const corrections: Record<string, Record<string, string[]>> = overrides;
    const dates = { ...record.dates, ...corrections[year] };
    for (const [name, starts] of Object.entries(dates)) {
      for (const day of starts) {
        expect(
          scenesOn(new Date(`${year}-${day}T00:00:00+07:00`)) as string[],
        ).toContain(name);
      }
    }
  }
});

test("only explicit scene names override the calendar", () => {
  for (const name of [
    "christmas",
    "harkitnas",
    "everyday",
    "imlek",
    "ramadan",
    "nyepi",
    "waisak",
    "idulfitri",
    "independence",
  ] as const)
    expect(selection(name)).toBe(name);
  for (const value of ["auto", "", null, "unknown", "constructor"])
    expect(selection(value)).toBe("auto");
});

test("movable dates, overlaps and unlisted years", () => {
  // Keep these historical examples independent of future corrections.
  const fixture = createCalendar(
    {
      "2026": {
        source: "fixture",
        dates: {
          imlek: ["02-17"],
          nyepi: ["03-19"],
          waisak: ["05-31"],
          ramadan: ["02-19"],
          idulfitri: ["03-21"],
        },
      },
      "2027": {
        source: "fixture",
        dates: {
          imlek: ["02-06"],
          nyepi: ["03-08"],
          waisak: ["05-20"],
          ramadan: ["02-08"],
          idulfitri: ["03-10"],
        },
      },
    },
    {},
  );
  const on = (day: string) => fixture(new Date(day + "T05:00:00Z"));
  expect(on("2026-02-17")).toEqual(["imlek"]);
  expect(on("2026-02-19")).toEqual(["ramadan"]);
  expect(on("2026-03-19")).toEqual(["nyepi", "ramadan"]);
  expect(on("2026-03-20")).toEqual(["ramadan"]);
  expect(on("2026-03-21")).toEqual(["idulfitri"]);
  expect(on("2026-03-22")).toEqual(["idulfitri"]);
  expect(on("2026-03-23")).toEqual(["everyday"]);
  expect(on("2026-05-31")).toEqual(["waisak"]);
  expect(on("2027-02-06")).toEqual(["imlek"]);
  expect(on("2027-02-08")).toEqual(["ramadan"]);
  expect(on("2027-03-08")).toEqual(["nyepi", "ramadan"]);
  expect(on("2027-03-10")).toEqual(["idulfitri"]);
  expect(on("2027-05-20")).toEqual(["harkitnas", "waisak"]);
  const noCache = createCalendar({}, {});
  expect(noCache(new Date("2028-05-20"))).toEqual(["harkitnas"]);
  expect(noCache(new Date("2028-02-08"))).toEqual(["everyday"]);
  expect(on("2028-08-17")).toContain("independence");
});

test("a manual edit replaces just that holiday, including the end of Ramadan", () => {
  const calendar = createCalendar(
    {
      "2032": {
        source: "fixture",
        dates: {
          imlek: ["02-03"],
          nyepi: ["03-10"],
          waisak: ["05-11"],
          ramadan: ["01-02"],
          idulfitri: ["02-01"],
        },
      },
    },
    { "2032": { idulfitri: ["01-31"], nyepi: [] } },
  );
  expect(calendar(new Date("2032-01-30"))).toEqual(["ramadan"]);
  expect(calendar(new Date("2032-01-31"))).toEqual(["idulfitri"]);
  expect(calendar(new Date("2032-02-02"))).toEqual(["everyday"]);
  expect(calendar(new Date("2032-02-03"))).toEqual(["imlek"]);
  expect(calendar(new Date("2032-03-10"))).toEqual(["everyday"]);
  throws(
    () => createCalendar({}, { "2032": { nyepi: ["02-31"] } }),
    /Invalid seasonal date/,
  );
});

test("two Ramadan starts in one year and Jakarta midnight across New Year", () => {
  const calendar = createCalendar(
    {},
    {
      "2030": { ramadan: ["01-05", "12-26"] },
      "2031": { idulfitri: ["01-24"] },
    },
  );
  expect(calendar(new Date("2030-01-05"))).toEqual(["ramadan"]);
  expect(calendar(new Date("2030-12-26"))).toEqual(["ramadan"]);
  expect(calendar(new Date("2031-01-23T16:59:59Z"))).toEqual(["ramadan"]);
  expect(calendar(new Date("2031-01-23T17:00:00Z"))).toEqual(["idulfitri"]);
  expect(calendar(new Date("2031-01-26"))).toEqual(["everyday"]);
});
