/** The ETH price in dollars from Chainlink's ETH / USD feed on Base, independent of the pools a swap goes through. Server-side. */
import { parseAbi } from "viem";
import { publicClient } from "@/lib/publicClient";

const FEED = "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70";
const abi = parseAbi(["function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)"]);

/** Undefined when it can't be read or is over an hour old. Never holds a quote up for more than 3 seconds. */
export async function ethUsd(): Promise<number | undefined> {
  const read = publicClient
    .readContract({ address: FEED, abi, functionName: "latestRoundData" })
    .then(([, answer, , at]) => (answer > 0n && Date.now() / 1000 - Number(at) < 3600 ? Number(answer) / 1e8 : undefined))
    .catch(() => undefined);
  return Promise.race([read, new Promise<undefined>((r) => setTimeout(r, 3_000))]);
}
