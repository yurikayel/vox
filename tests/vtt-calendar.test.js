import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { advanceTime, createDefaultCalendar, formatInWorldDate } from "../client/js/dungeon/vtt-calendar.js";

test("calendário: avança rodada e +10 min", () => {
  const cal = createDefaultCalendar({ minuteOfDay: 600 });
  const r1 = advanceTime(cal, "round");
  assert.equal(r1.calendar.totalRounds, 1);
  const r2 = advanceTime(r1.calendar, "minutes_10");
  assert.ok(r2.calendar.minuteOfDay >= 610);
  assert.match(formatInWorldDate(r2.calendar), /Ano 1/);
});

test("calendário: descanso longo avança 8h", () => {
  const cal = createDefaultCalendar({ minuteOfDay: 0 });
  const { calendar } = advanceTime(cal, "long_rest");
  assert.equal(calendar.minuteOfDay, 8 * 60);
});

test("calendário: 100 rodadas de 6 s avançam 10 minutos e acumulam segundos", () => {
  let cal = createDefaultCalendar({ minuteOfDay: 600 });
  for (let i = 0; i < 100; i += 1) cal = advanceTime(cal, "round").calendar;
  assert.equal(cal.totalRounds, 100);
  assert.equal(cal.minuteOfDay, 610);
  assert.equal(cal.secondInMinute, 0);
  // o relógio do dia fecha o ciclo de 24h mesmo avançando por rodadas
  let late = createDefaultCalendar({ minuteOfDay: 24 * 60 - 1, secondInMinute: 54 });
  late = advanceTime(late, "round").calendar;
  assert.equal(late.minuteOfDay, 0);
  assert.equal(late.day, 2);
});
