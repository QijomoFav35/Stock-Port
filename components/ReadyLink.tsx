"use client";
/** A link to a wallet page from a page that only reads. The page is fetched ahead, so it opens at once (lib/useReadyTabs.ts). */
import Link from "next/link";
import type { ReactNode } from "react";
import { ahead, useReadyTabs } from "@/lib/useReadyTabs";

export default function ReadyLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={className} prefetch={ahead(useReadyTabs(), href)}>
      {children}
    </Link>
  );
}
