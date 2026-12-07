import type { Metadata } from "next";
import { MainzView } from "@/views/mainz";

export const metadata: Metadata = {
  title: "Mainz gesamt",
  description: "Bedarf, Plätze und Versorgungsgrad der Kindertagesbetreuung in Mainz von 2025 bis 2030, mit Rückblick bis 2014.",
};

export default function Page() {
  return <MainzView />;
}
