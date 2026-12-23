import { expect, test } from "bun:test";
import { scenesOn, selection } from "./calendar";

test("season boundaries follow Jakarta midnight every year", () => {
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
    expect(scenesOn(new Date(instant))[0]).toBe(expected);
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
  const on = (day: string) => scenesOn(new Date(day + "T05:00:00Z"));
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
  expect(on("2028-05-20")).toEqual(["harkitnas"]);
  expect(on("2028-02-08")).toEqual(["everyday"]);
  expect(on("2028-08-17")).toEqual(["independence"]);
});
