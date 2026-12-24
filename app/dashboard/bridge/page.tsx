import { redirect } from "next/navigation";

/** Bridging is part of the Swap card. Kept so typed or saved links still land in the right place. */
export default function BridgePage() {
  redirect("/dashboard/swap");
}
