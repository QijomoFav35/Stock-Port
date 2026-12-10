import { createPublicClient, fallback, http } from "viem";
import { base } from "viem/chains";
import { PUBLIC_RPCS, rpcUrl } from "@/lib/rpc";

/**
 * Server: BASE_RPC_URL first, then the public Base RPC if the key is refused, rate-limited or down.
 * Browser: our /api/rpc proxy (which has the same fallback).
 */
const primary = rpcUrl();
export const publicClient = createPublicClient({
  chain: base,
  // Many reads per quote (feeds, pools, balances): pack them into Multicall3 so the RPC sees a few requests, not dozens.
  batch: { multicall: { wait: 16 } },
  transport:
    typeof window === "undefined"
      ? primary
        ? fallback([http(primary), ...PUBLIC_RPCS.map((u) => http(u))])
        : fallback(PUBLIC_RPCS.map((u) => http(u)))
      : fallback([http(primary, { batch: { wait: 16 } }), http(PUBLIC_RPCS[0])]),
});
