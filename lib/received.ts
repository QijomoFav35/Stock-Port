import { decodeEventLog, erc20Abi, isAddressEqual, type Address, type Hex } from "viem";

type Log = { address: Address; data: Hex; topics: readonly Hex[] };

/** What a wallet really gained in `token` over these transactions (in minus out), read from their Transfer events. */
export function received(logs: readonly Log[], token: Address, account: Address): bigint {
  let net = 0n;
  for (const l of logs) {
    if (!isAddressEqual(l.address, token)) continue;
    try {
      const d = decodeEventLog({ abi: erc20Abi, eventName: "Transfer", data: l.data, topics: l.topics as [Hex, ...Hex[]] });
      if (isAddressEqual(d.args.to, account)) net += d.args.value;
      if (isAddressEqual(d.args.from, account)) net -= d.args.value;
    } catch {
      // another event of the token
    }
  }
  return net;
}
