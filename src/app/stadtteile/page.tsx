import type { Metadata } from "next";
import { DistrictsView } from "@/views/districts";

export const metadata: Metadata = {
  title: "Stadtteile",
  description: "Bedarf, Plätze und Versorgungsgrad der Kindertagesbetreuung in allen 15 Mainzer Stadtteilen im Vergleich.",
};

export default function Page() {
  return <DistrictsView />;
}
