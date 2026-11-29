import { z } from "zod";
const coordinate = {
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
};
export const placeCatalog = [
  {
    id: "place_save",
    title: "지도에 장소 보관",
    scope: "현재 공간에 이름과 좌표 저장",
    initial: "ask",
  },
  {
    id: "place_weather",
    title: "장소의 날씨 조회",
    scope: "선택한 좌표만 Open-Meteo에 전달",
    initial: "ask",
  },
];
export function placeTools(library, transport = fetch) {
  return [
    {
      name: "place_save",
      description:
        "사용자가 지정하거나 지도에서 확인한 장소의 이름, 좌표와 제안 이유를 보관한다. 좌표를 추측하지 않는다.",
      parameters: z.object({
        ...coordinate,
        name: z.string().trim().min(1).max(100),
        reason: z.string().max(400),
      }),
      run: ({ latitude, longitude, name, reason }) =>
        library.addItem({
          kind: "place",
          title: name,
          body: JSON.stringify({ latitude, longitude, reason }),
        }),
    },
    {
      name: "place_weather",
      title: "장소의 날씨 조회",
      description:
        "사용자가 고른 좌표의 향후 7일 기온·강수 확률과 날짜를 조회한다.",
      parameters: z.object(coordinate),
      summary: (p) => "Open-Meteo · " + p.latitude + ", " + p.longitude,
      async run(p) {
        const url = new URL("https://api.open-meteo.com/v1/forecast");
        url.search = new URLSearchParams({
          ...p,
          timezone: "auto",
          daily:
            "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        });
        const response = await transport(url, {
          redirect: "error",
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw Error("날씨를 조회할 수 없어요.");
        const { timezone, daily, daily_units } = await response.json();
        return { source: "Open-Meteo", timezone, daily, units: daily_units };
      },
    },
  ];
}
