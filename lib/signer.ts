"use client";
import { createWalletClient, custom, type EIP1193Provider, type WalletClient } from "viem";
import { base } from "wagmi/chains";
import { getAccount, getWalletClient, switchChain } from "wagmi/actions";
import { config } from "@/lib/wagmi";

/**
 * The wallet client to sign with. useWalletClient() can be empty while the top bar shows an
 * address, most often in mobile wallet browsers that sit on another network (the hook only
 * answers for Base). Here we move the wallet to Base, ask wagmi again, and as a last resort
 * build the client straight from the connected wallet's provider.
 */
export async function resolveSigner(fromHook?: WalletClient): Promise<WalletClient> {
  if (fromHook) return fromHook;
  const acct = getAccount(config);
  if (!acct.address || !acct.connector) throw new Error("Connect your wallet to continue.");
  if (acct.chainId !== base.id) {
    try {
      await switchChain(config, { chainId: base.id });
    } catch {
      throw new Error("Switch your wallet to Base, then try again.");
    }
  }
  try {
    return (await getWalletClient(config, { chainId: base.id })) as unknown as WalletClient;
  } catch {
    const provider = (await acct.connector.getProvider()) as EIP1193Provider | undefined;
    if (!provider) throw new Error("Wallet not ready. Reopen it and try again.");
    return createWalletClient({ account: acct.address, chain: base, transport: custom(provider) });
  }
}
