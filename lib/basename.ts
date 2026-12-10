/** Resolve a Basename (name.base.eth) to its address on Base, through the Basenames L2Resolver. */
import { namehash, normalize } from "viem/ens";
import { parseAbi, zeroAddress, type Address } from "viem";
import { publicClient } from "@/lib/publicClient";

/** Basenames L2Resolver on Base mainnet (basescan-verified). */
export const BASENAME_RESOLVER: Address = "0xC6d566A56A1aFf6508b41f6c90ff131615583BCD";
const abi = parseAbi(["function addr(bytes32 node) view returns (address)"]);

export const isBasename = (s: string) => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.base\.eth$/i.test(s.trim());

/** The address the name points to, or undefined when it has none. */
export async function resolveBasename(name: string): Promise<Address | undefined> {
  const a = await publicClient.readContract({ address: BASENAME_RESOLVER, abi, functionName: "addr", args: [namehash(normalize(name.trim()))] });
  return a === zeroAddress ? undefined : a;
}
