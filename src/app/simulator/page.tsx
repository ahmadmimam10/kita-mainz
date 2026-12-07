import type { Metadata } from "next";
import { SimulatorView } from "@/views/simulator";

export const metadata: Metadata = {
  title: "Simulator",
  description: "Szenarien für die Mainzer Kindertagesbetreuung durchrechnen: Ausbauziele, Plätze und Kinderzahlen verändern und die Wirkung auf Bedarf und Versorgung bis 2030 sehen.",
};

export default function Page() {
  return <SimulatorView />;
}
