"use client";
/**
 * Fetches the sign-in code when a pointer reaches Connect, so the tap opens faster. It only downloads: nothing connects
 * and no button is swapped, which would lose a tap that is already on its way.
 */
let started = false;
export function warmSignIn() {
  if (started) return;
  started = true;
  const again = () => (started = false);
  void import("@/components/ConnectIsland").catch(again);
  void import("@/components/WalletRuntime").catch(again);
  void import("@/components/PrivyLayer").catch(again);
}
