import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter, Montserrat } from "next/font/google";
import "./globals.css";
import Providers from "./providers";
import NavProgress from "@/components/NavProgress";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import Analytics from "@/components/Analytics";
import { LangProvider } from "@/components/LangProvider";
import { getLang } from "@/lib/i18nServer";
import { miniAppMeta } from "@/lib/miniapp";
import MiniAppBoot from "@/components/MiniAppBoot";
import { htmlLang } from "@/lib/i18n";

const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
});

/** Body and small UI text: tighter and easier to read than Montserrat at 13–15px. */
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const TITLE = "Stock Port · Your port of entry to Tokenized Stocks";
const DESCRIPTION = "Your terminal for Tokenized Stocks on Base. Buy your first stock from $1, earn on what you hold, borrow USDC without selling, and put your agents and your crew to work.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "Stock Port",
  keywords: ["tokenized stocks", "Base", "onchain stocks", "borrow against stocks", "Aave V4", "RWA", "NVDAc", "TSLAc"],
  openGraph: {
    type: "website",
    siteName: "Stock Port",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: "/share/image", width: 1200, height: 630, alt: "Stock Port" }],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/share/image"] },
  robots: { index: true, follow: true },
  // Farcaster Mini App card: a post linking any Stock Port page opens that page inside the feed.
  other: miniAppMeta(),
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const lang = await getLang();
  return (
    <html lang={htmlLang(lang)}>
      <body className={`${montserrat.variable} ${inter.variable} ${plexMono.variable}`}>
        <LangProvider lang={lang}>
          <Providers>
            <MiniAppBoot />
            <Navbar />
            <NavProgress />
            {children}
            <Footer />
          </Providers>
        </LangProvider>
        <Analytics />
      </body>
    </html>
  );
}
