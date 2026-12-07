import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { dashboard, districtBySlug, districtSlug } from "@/lib/data";
import { DistrictView } from "@/views/district";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return dashboard.districts.map((district) => ({ slug: districtSlug(district.name) }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const district = districtBySlug((await params).slug);
  if (!district) return {};
  return {
    title: district.name,
    description: `Kindertagesbetreuung in Mainz-${district.name}: ${district.facilityCount} Einrichtungen, Bedarf, Plätze, Versorgungsgrad und geplante Maßnahmen bis 2030.`,
  };
}

export default async function Page({ params }: Props) {
  const district = districtBySlug((await params).slug);
  if (!district) notFound();
  return <DistrictView name={district.name} />;
}
