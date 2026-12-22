"use client";
import ConnectButton from "@/components/ConnectButton";
import WalletContext from "@/components/WalletContext";

export default function ConnectIsland() {
  return (
    <WalletContext>
      <ConnectButton />
    </WalletContext>
  );
}
