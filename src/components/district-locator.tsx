"use client";

import Link from "next/link";
import { districtPath } from "@/lib/data";
import { useDistrictShapes } from "./use-district-shapes";

/** Kleine Lagekarte: zeigt, wo der Stadtteil in Mainz liegt. Nachbarn sind anklickbar. */
export function DistrictLocator({ name }: { name: string }) {
  const { shapes } = useDistrictShapes(168, 178, 4);
  return (
    <svg aria-label={`Lage von ${name} im Stadtgebiet`} className="locator" role="group" viewBox="0 0 168 178">
      {shapes?.filter((shape) => shape.name !== name).map((shape) => (
        <Link aria-label={shape.name} href={districtPath(shape.name)} key={shape.name}>
          <path className="locator-shape" d={shape.path}><title>{shape.name}</title></path>
        </Link>
      ))}
      {shapes?.filter((shape) => shape.name === name).map((shape) => (
        <path className="locator-shape" d={shape.path} data-current="true" key={shape.name} />
      ))}
    </svg>
  );
}
