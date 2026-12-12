import assert from "node:assert/strict";
import test from "node:test";
import { composeBriefing } from "../app/mac/briefing.mjs";

test("briefing matches the expected wording and never invents a schedule", () => {
  const text = composeBriefing({
    place: "서울",
    weather: { summary: "대체로 맑음", high: 6, feelsLike: -2, low: 0, rainChance: 10 },
    goals: ["자기 전 핸드폰 끊기"],
  });
  assert.equal(
    text,
    "서울은 대체로 맑음, 최고 6°C, 체감 -2°C, 최저 0°C, 비 확률은 10%입니다. " +
      "캘린더 연결이 확인되지 않아 오늘 일정은 이번 브리핑에 포함하지 못했습니다. " +
      "진행 중인 목표: 자기 전 핸드폰 끊기.",
  );
});

test("known calendar lists jobs, empty known calendar says so", () => {
  assert.match(composeBriefing({ place: "서울", jobs: ["10시 회의"], calendarKnown: true }), /오늘 일정은 10시 회의입니다/);
  assert.match(composeBriefing({ place: "서울", calendarKnown: true }), /오늘 등록된 일정은 없습니다/);
});
