import { redirect } from "next/navigation";

/** Swap is part of Trade. Kept so saved links still land in the right place. */
export default function OldSwapPage() {
  redirect("/swap");
}
