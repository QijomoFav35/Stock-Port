import { getAddress, isAddress, type Address } from "viem";

/**
 * An address someone typed or pasted, or why it can't be used. Mixed capitals are a checksum: when they don't fit, a
 * character is wrong, and money sent there is lost. All small or all capital letters carry no checksum.
 */
export function readAddress(typed: string): { address: Address } | { error: string } {
  const t = typed.trim();
  if (!isAddress(t, { strict: false })) return { error: "That isn't a valid Base address. It starts with 0x and has 42 characters." };
  const body = t.slice(2);
  const mixed = body !== body.toLowerCase() && body !== body.toUpperCase();
  if (mixed && !isAddress(t)) return { error: "That address has a typo. Copy it again from where you got it." };
  return { address: getAddress(`0x${body.toLowerCase()}`) };
}
