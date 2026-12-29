import Link from "next/link";
import { getTr } from "@/lib/i18nServer";

export const metadata = { title: "Page not found · Stock Port" };

export default async function NotFound() {
  const tr = await getTr();
  return (
    <main className="glowbg">
      <section className="wrap sec-page" style={{ minHeight: "60vh", display: "grid", placeContent: "center", justifyItems: "center", textAlign: "center", gap: 14 }}>
        <h1 className="page-title" style={{ margin: 0 }}>{tr("Page not found")}</h1>
        <p className="muted" style={{ margin: 0 }}>{tr("This address doesn't exist, or the page has moved.")}</p>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 6 }}>
          <Link href="/markets" className="btn btn-blue">{tr("See all stocks")}</Link>
          <Link href="/" className="btn btn-ghost">{tr("Go to the home page")}</Link>
        </div>
      </section>
    </main>
  );
}
