import type { Metadata } from "next";
import { MeasuresView } from "@/views/measures";

export const metadata: Metadata = {
  title: "Maßnahmen",
  description: "Geplante Neubauten, Erweiterungen und Anpassungen der Mainzer Kindertagesstätten von 2026 bis 2030 mit ihrer Platzwirkung.",
};

export default function Page() {
  return <MeasuresView />;
}
