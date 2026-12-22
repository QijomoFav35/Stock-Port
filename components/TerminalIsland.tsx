"use client";
import TerminalDrawer from "@/components/TerminalDrawer";
import WalletContext from "@/components/WalletContext";

export default function TerminalIsland({ first }: { first?: string }) {
  return (
    <WalletContext>
      <TerminalDrawer openWith={first} />
    </WalletContext>
  );
}
