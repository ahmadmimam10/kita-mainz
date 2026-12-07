export type SocialRoom = { id: string; name: string; short: string; districts: readonly string[] };

export const SOCIAL_ROOMS: readonly SocialRoom[] = [
  { id: "sozialraum-1", short: "Sozialraum 1", name: "Sozialraum 1 – Neustadt", districts: ["Neustadt"] },
  { id: "sozialraum-2", short: "Sozialraum 2", name: "Sozialraum 2 – Altstadt, Laubenheim und Weisenau", districts: ["Altstadt", "Laubenheim", "Weisenau"] },
  { id: "sozialraum-3", short: "Sozialraum 3", name: "Sozialraum 3 – Oberstadt, Hechtsheim und Ebersheim", districts: ["Oberstadt", "Hechtsheim", "Ebersheim"] },
  { id: "sozialraum-4", short: "Sozialraum 4", name: "Sozialraum 4 – Bretzenheim, Drais, Lerchenberg und Marienborn", districts: ["Bretzenheim", "Drais", "Lerchenberg", "Marienborn"] },
  { id: "sozialraum-5", short: "Sozialraum 5", name: "Sozialraum 5 – Gonsenheim und Finthen", districts: ["Gonsenheim", "Finthen"] },
  { id: "sozialraum-6", short: "Sozialraum 6", name: "Sozialraum 6 – Hartenberg/Münchfeld und Mombach", districts: ["Hartenberg/Münchfeld", "Mombach"] },
];

const byDistrict = new Map(SOCIAL_ROOMS.flatMap((room) => room.districts.map((district) => [district, room] as const)));

export function socialRoomForDistrict(district: string) {
  return byDistrict.get(district);
}
