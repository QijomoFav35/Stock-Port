/** Resolve a Basename (name.base.eth) to its address on Base: ask the Basenames registry for the name's resolver, then its addr. */
import { concat, keccak256, parseAbi, stringToBytes, zeroAddress, type Address, type Hex } from "viem";
import { publicClient } from "@/lib/publicClient";

/** Basenames L2Resolver on Base mainnet (basescan-verified). Used if the registry lookup returns nothing. */
export const BASENAME_RESOLVER: Address = "0xC6d566A56A1aFf6508b41f6c90ff131615583BCD";
/** Basenames registry on Base mainnet: maps a name to its resolver (names can move to newer resolvers). */
const BASENAME_REGISTRY: Address = "0xb94704422c2a1e396835a571837aa5ae53285a95";
const registryAbi = parseAbi(["function resolver(bytes32 node) view returns (address)"]);
const resolverAbi = parseAbi(["function addr(bytes32 node) view returns (address)"]);

export const isBasename = (s: string) => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.base\.eth$/i.test(s.trim());

/**
 * ENS namehash, computed here instead of viem/ens: in the browser bundle viem's normalize() returned an empty
 * name, so every lookup hashed to 0x0 and "didn't point to an address". isBasename only lets a-z, 0-9 and "-"
 * through, so lowercasing is all the normalising these names need.
 */
export function basenameNode(name: string): Hex {
  let node: Hex = `0x${"00".repeat(32)}`;
  const labels = name.trim().toLowerCase().split(".").reverse();
  for (const label of labels) node = keccak256(concat([node, keccak256(stringToBytes(label))]));
  return node;
}

/** The address the name points to, or undefined when it has none. */
export async function resolveBasename(name: string): Promise<Address | undefined> {
  const node = basenameNode(name);
  const resolver = await publicClient
    .readContract({ address: BASENAME_REGISTRY, abi: registryAbi, functionName: "resolver", args: [node] })
    .catch(() => zeroAddress);
  const a = await publicClient.readContract({
    address: resolver === zeroAddress ? BASENAME_RESOLVER : resolver,
    abi: resolverAbi,
    functionName: "addr",
    args: [node],
  });
  return a === zeroAddress ? undefined : a;
}
