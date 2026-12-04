"use client";
/**
 * Inside a Farcaster Mini App: hide the host's splash screen and connect the host's wallet, so a visitor from a
 * post can buy a basket or join a crew in two taps. Does nothing on the normal website.
 */
import { useEffect } from "react";
import { useAccount, useConnect } from "wagmi";

export default function MiniAppBoot() {
  const { isConnected } = useAccount();
  const { connectors, connect } = useConnect();
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        // Normal website: not framed and not in the app's webview, so skip the SDK entirely.
        if (window.parent === window && !("ReactNativeWebView" in window)) return;
        const { sdk } = await import("@farcaster/miniapp-sdk");
        if (!(await sdk.isInMiniApp())) return;
        await sdk.actions.ready();
        const fc = connectors.find((c) => c.id === "farcaster" || /farcaster/i.test(c.name));
        if (live && fc && !isConnected) connect({ connector: fc });
      } catch {
        // Not in a Mini App host, or the host refused: the site works as usual.
      }
    })();
    return () => {
      live = false;
    };
    // Run once per load; reconnects are handled by wagmi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
