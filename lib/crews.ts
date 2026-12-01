/**
 * Crew Ports (contracts/CrewPorts.sol): a meme community opens a port, picks the stock basket its
 * members hold, and members join onchain. Client-safe: address, ABI and the slug rules.
 */
import { getAddress, isAddress, keccak256, toBytes, type Address, type Hex } from "viem";

const raw = process.env.NEXT_PUBLIC_CREW_PORTS_ADDRESS ?? "";
export const CREW_PORTS: Address | undefined = isAddress(raw) ? getAddress(raw) : undefined;

export const crewPortsAbi = [
  { type: "function", name: "createCrew", stateMutability: "nonpayable", inputs: [{ type: "string", name: "slug" }, { type: "string", name: "basket" }], outputs: [{ type: "bytes32" }] },
  { type: "function", name: "join", stateMutability: "nonpayable", inputs: [{ type: "bytes32", name: "id" }], outputs: [] },
  { type: "function", name: "leave", stateMutability: "nonpayable", inputs: [], outputs: [] },
  { type: "function", name: "crewCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "crewAt",
    stateMutability: "view",
    inputs: [{ type: "uint256" }],
    outputs: [
      { type: "bytes32", name: "id" },
      { type: "string", name: "slug" },
      { type: "string", name: "basket" },
      { type: "address", name: "creator" },
      { type: "uint32", name: "members" },
      { type: "uint64", name: "createdAt" },
    ],
  },
  {
    type: "function",
    name: "crew",
    stateMutability: "view",
    inputs: [{ type: "bytes32" }],
    outputs: [
      { type: "string", name: "slug" },
      { type: "string", name: "basket" },
      { type: "address", name: "creator" },
      { type: "uint32", name: "members" },
      { type: "uint64", name: "createdAt" },
    ],
  },
  { type: "function", name: "crewOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "bytes32" }] },
  {
    type: "function",
    name: "membersOf",
    stateMutability: "view",
    inputs: [{ type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    outputs: [{ type: "address[]" }],
  },
] as const;

/** Same rules as the contract: 3 to 24 chars, a-z 0-9 and "-", no dash at either end. */
export const isSlug = (s: string) => /^[a-z0-9](?:[a-z0-9-]{1,22})[a-z0-9]$/.test(s);
export const toSlug = (s: string) =>
  s
    .toLowerCase()
    .replace(/^\$/, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
export const crewId = (slug: string): Hex => keccak256(toBytes(slug));
