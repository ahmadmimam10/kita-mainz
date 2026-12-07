import type { Metadata } from "next";
import { Suspense } from "react";
import { FacilitiesView } from "@/views/facilities";

export const metadata: Metadata = {
  title: "Einrichtungen",
  description: "Alle Kindertagesstätten in Mainz mit Plätzen, Trägern, Öffnungszeiten und Grundschulbezirken – als Liste und auf der Karte.",
};

export default function Page() {
  return (
    <Suspense fallback={<div className="shell page" />}>
      <FacilitiesView />
    </Suspense>
  );
}
