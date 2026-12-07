import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans, Source_Serif_4 } from "next/font/google";
import { Assistant } from "@/components/assistant";
import { Providers } from "@/components/providers";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { content } from "@/lib/data";
import { asset } from "@/lib/paths";
import "./globals.css";

const plex = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex",
  display: "swap",
});

const serif = Source_Serif_4({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-source-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: content.title, template: `%s · ${content.title}` },
  description:
    "Kindertagesbetreuung in Mainz: Bedarf, Plätze und Versorgung für die Gesamtstadt und alle 15 Stadtteile, 127 Einrichtungen, geplante Maßnahmen, Erreichbarkeit und Szenarien bis 2030.",
  icons: { icon: asset("/favicon.png") },
};

export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html className={`${plex.variable} ${serif.variable}`} lang="de">
      <body>
        <Providers>
          <a className="skip-link" href="#inhalt">Zum Inhalt springen</a>
          <SiteHeader />
          <main id="inhalt">{children}</main>
          <SiteFooter />
          <Assistant />
        </Providers>
      </body>
    </html>
  );
}
