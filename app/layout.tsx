import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import localFont from "next/font/local";
import "./globals.css";
import ExactSpot from "@/components/ExactSpot";
import NavProgress from "@/components/NavProgress";
import EdgeStrips from "@/components/EdgeStrips";
import Navbar from "@/components/Navbar";
import TerminalSlot from "@/components/TerminalSlot";
import WalletHost from "@/components/WalletHost";
import Footer from "@/components/Footer";
import Analytics from "@/components/Analytics";
import { LangProvider } from "@/components/LangProvider";
import { getLang, getTheme, phrasesOf } from "@/lib/i18nServer";
import { PAGE_COLOR } from "@/lib/theme";
import { htmlLang } from "@/lib/i18n";
import { getTr } from "@/lib/i18nServer";
import PhoneKeyboard from "@/components/PhoneKeyboard";
import Touch from "@/components/Touch";
import UndoToast from "@/components/UndoToast";
import BridgeWatch from "@/components/BridgeWatch";
import EnglishNote from "@/components/EnglishNote";

/* Fonts ship as files in app/fonts (latin subset), so builds never download from Google. */
const montserrat = localFont({
  variable: "--montserrat-latin",
  src: [
    { path: "./fonts/montserrat-latin-wght-normal.woff2", weight: "400 700", style: "normal" },
  ],
  display: "swap",
});

/** Body and small UI text: tighter and easier to read than Montserrat at 13–15px. */
const inter = localFont({
  variable: "--inter-latin",
  src: [{ path: "./fonts/inter-latin-wght-normal.woff2", weight: "100 900", style: "normal" }],
  display: "swap",
});

const plexMono = localFont({
  variable: "--plex-latin",
  src: [
    { path: "./fonts/ibm-plex-mono-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-mono-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ibm-plex-mono-latin-600-normal.woff2", weight: "600", style: "normal" },
  ],
  display: "swap",
});

/* The Turkish letters Ğ ğ İ Ş ş, downloaded only on a page that shows one. globals.css puts each before its main font. */
const montserratTr = localFont({
  variable: "--montserrat-tr",
  src: [{ path: "./fonts/montserrat-turkish-wght-normal.woff2", weight: "400 700", style: "normal" }],
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+11E-11F, U+130, U+15E-15F" }],
});
const interTr = localFont({
  variable: "--inter-tr",
  src: [{ path: "./fonts/inter-turkish-wght-normal.woff2", weight: "100 900", style: "normal" }],
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+11E-11F, U+130, U+15E-15F" }],
});
const plexMonoTr = localFont({
  variable: "--plex-tr",
  src: [
    { path: "./fonts/ibm-plex-mono-turkish-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-mono-turkish-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ibm-plex-mono-turkish-600-normal.woff2", weight: "600", style: "normal" },
  ],
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+11E-11F, U+130, U+15E-15F" }],
});

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://www.stockport.pro";
const TITLE = "Stock Port · Your port of entry to Tokenized Stocks";
const DESCRIPTION = "Your port of entry to Tokenized Stocks on Base. Buy your first stock from $1, earn on what you hold, borrow USDC without selling, and put your agents and your community to work.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  alternates: { canonical: "./", types: { "text/markdown": [{ url: "/AGENTS.md", title: "Guide for AI agents" }] } },
  title: TITLE,
  description: DESCRIPTION,
  applicationName: "Stock Port",
  keywords: ["tokenized stocks", "Base", "onchain stocks", "borrow against stocks", "Aave V4", "RWA", "NVDAc", "TSLAc"],
  openGraph: {
    type: "website",
    siteName: "Stock Port",
    images: [{ url: "/share/image?v=2", width: 1200, height: 630, alt: "Stock Port" }],
  },
  twitter: { card: "summary_large_image", site: "@0xStockport", images: ["/share/image?v=2"] },
  robots: { index: true, follow: true },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const tr = await getTr();
  const lang = await getLang();
  const theme = await getTheme();
  return (
    <html lang={htmlLang(lang)} data-theme={theme}>
      <head>
        {/* Here and not in the page details: those are kept from before a switch, and would turn a phone's bar white again. */}
        <meta name="theme-color" content={PAGE_COLOR[theme]} />
      </head>
      <body className={`${montserrat.variable} ${inter.variable} ${plexMono.variable} ${montserratTr.variable} ${interTr.variable} ${plexMonoTr.variable}`}>
        <LangProvider lang={lang} phrases={phrasesOf(lang)}>
          <a href="#content" className="skip">{tr("Skip to main content")}</a>
          <Navbar />
          <EdgeStrips />
          <NavProgress />
          <ExactSpot />
          <JsonLd
            data={{
              "@context": "https://schema.org",
              "@graph": [
                { "@type": "Organization", "@id": `${SITE}/#org`, name: "Stock Port", url: SITE, logo: `${SITE}/icon.svg`, email: "support@stockport.pro" },
                { "@type": "WebSite", "@id": `${SITE}/#site`, name: "Stock Port", url: SITE, description: DESCRIPTION, publisher: { "@id": `${SITE}/#org` } },
              ],
            }}
          />
          <span id="content" tabIndex={-1} />
          <EnglishNote />
          {children}
          <Footer />
          <UndoToast />
          <BridgeWatch />
          <Touch />
          <PhoneKeyboard />
          <TerminalSlot />
          <WalletHost />
        </LangProvider>
        <Analytics />
      </body>
    </html>
  );
}
