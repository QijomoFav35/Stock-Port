import Link from "next/link";

/** One eligibility line for every trade box, matching /terms ("Who can use it"). */
export default function EligibilityText() {
  return (
    <span>
      I&apos;m 18 or older, not a US person, not in the US, the UK or a restricted or sanctioned region, and I accept the{" "}
      <Link href="/terms" target="_blank" onClick={(e) => e.stopPropagation()}>
        terms
      </Link>
      .
    </span>
  );
}
