import type { Metadata, Viewport } from "next";
import { Big_Shoulders, IBM_Plex_Sans } from "next/font/google";
import { Assistant } from "@/components/assistant";
import { Providers } from "@/components/providers";
import { RasterButtons } from "@/components/raster-buttons";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { content } from "@/lib/data";
import { asset } from "@/lib/paths";
import "./globals.css";
import "@/styles/raster.css";

const plex = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex",
  display: "swap",
});

/**
 * Titel und große Zahlen: Big Shoulders – eine schmale, hohe Grotesk mit geraden Flanken, entworfen für das
 * Stadtbild von Chicago. Die Buchstaben stehen wie Baukörper nebeneinander; mit der optischen Größe (opsz) wird
 * sie in kleinen Graden von selbst breiter und offener.
 */
const display = Big_Shoulders({
  subsets: ["latin"],
  weight: "variable",
  axes: ["opsz"],
  variable: "--font-shoulders",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: content.title, template: `%s · ${content.title}` },
  description:
    "Kindertagesbetreuung in Mainz: Bedarf, Plätze und Versorgung für die Gesamtstadt und alle 15 Stadtteile, 127 Einrichtungen, geplante Maßnahmen, Erreichbarkeit und Szenarien bis 2030.",
  icons: { icon: [{ url: asset("/favicon.svg"), type: "image/svg+xml" }, { url: asset("/favicon.png"), type: "image/png", sizes: "96x96" }] },
};

export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html className={`${plex.variable} ${display.variable}`} lang="de">
      <body>
        <Providers>
          <a className="skip-link" href="#inhalt">Zum Inhalt springen</a>
          <SiteHeader />
          <main id="inhalt">{children}</main>
          <SiteFooter />
          <RasterButtons />
          <Assistant />
        </Providers>
      </body>
    </html>
  );
}
