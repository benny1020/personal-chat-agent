// Morning briefing composer: weather + today's jobs + open goals in one
// message, in the same shape as Muse's trial briefing. Pure and testable;
// callers supply verified data and must not invent a schedule they cannot see.
export function composeBriefing({ place, weather, jobs = [], goals = [], calendarKnown = false }) {
  const lines = [];
  if (weather)
    lines.push(
      `${place}은 ${weather.summary}, 최고 ${weather.high}°C, 체감 ${weather.feelsLike}°C, ` +
        `최저 ${weather.low}°C, 비 확률은 ${weather.rainChance}%입니다.`,
    );
  if (calendarKnown)
    lines.push(jobs.length ? `오늘 일정은 ${jobs.join(", ")}입니다.` : "오늘 등록된 일정은 없습니다.");
  else
    lines.push("캘린더 연결이 확인되지 않아 오늘 일정은 이번 브리핑에 포함하지 못했습니다.");
  if (goals.length) lines.push(`진행 중인 목표: ${goals.join(", ")}.`);
  return lines.join(" ");
}
