/** Shown while a page's data loads: the Stock Port fin pulsing in and out. */
import { LogoMark } from "@/components/Navbar";

export default function Loading() {
  return (
    <div className="page-loader page-loader-inline" role="status" aria-label="Loading">
      <span className="page-loader-mark">
        <LogoMark size={56} />
      </span>
    </div>
  );
}
