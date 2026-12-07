import type { Metadata } from "next";
import { Suspense } from "react";
import { ReachabilityView } from "@/views/reachability";

export const metadata: Metadata = {
  title: "Erreichbarkeit",
  description: "Welche Mainzer Kitas sind von einer Adresse aus zu Fuß oder mit Bus und Bahn erreichbar? Startpunkt eintippen oder in die Karte klicken, Einzugsbereich einer Kita ansehen, stadtweites Raster der erreichbaren Plätze.",
};

export default function Page() {
  // Die Ansicht liest ?ansicht= und ?kita= aus der Adresse; dafür verlangt der statische Export eine Suspense-Grenze.
  return (
    <Suspense fallback={<div className="shell page" />}>
      <ReachabilityView />
    </Suspense>
  );
}
