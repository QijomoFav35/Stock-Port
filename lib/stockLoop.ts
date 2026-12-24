/**
 * StockLoop (contracts/StockLoopV2.sol, or StockLoop.sol while the V2 address is not set): Loop and Close in one transaction, in any wallet.
 *
 * The app builds the plain plan: the approvals StockLoop needs (Aave position managers, a collateral permission,
 * an exact borrow or withdraw allowance on Aave's Taker, an exact USDC approval), then the loop()/close() call.
 * Wallets that bundle calls send that plan as one confirm. Wallets that don't get it as signatures (gasless) that
 * StockLoop forwards inside the same single transaction: see signLoopPlan.
 */
import {
  encodeFunctionData,
  decodeFunctionData,
  erc20Abi,
  getAddress,
  isAddress,
  isAddressEqual,
  parseSignature,
  type Address,
  type Hex,
  type WalletClient,
} from "viem";
import { base } from "viem/chains";
import { publicClient } from "@/lib/publicClient";
import { AAVE_SPOKE, STOCK_RESERVES, USDC_RESERVE, V1_RESERVES, minHealthNow } from "@/lib/aave";
import { USDC_BASE } from "@/lib/constants";
import { GIVER } from "@/lib/loanGuard";
import type { PlanCall } from "@/lib/permit";

const rawV1 = process.env.NEXT_PUBLIC_STOCK_LOOP_ADDRESS ?? "";
const rawV2 = process.env.NEXT_PUBLIC_STOCK_LOOP_V2_ADDRESS ?? "";
const V2: Address | undefined = isAddress(rawV2) ? getAddress(rawV2) : undefined;
/** The contract the app sends to. Positions sit on Aave, so V2 can close a Loop that V1 opened. */
export const STOCK_LOOP: Address | undefined = V2 ?? (isAddress(rawV1) ? getAddress(rawV1) : undefined);

/** Stocks the Loop contract takes. */
export const LOOP_RESERVES = V2 ? STOCK_RESERVES : V1_RESERVES;
export const canLoop = (symbol: string) => LOOP_RESERVES.some((r) => r.symbol === symbol);

/** Leverage on offer, in basis points. V1 also takes 2x, but at Aave's 65% limit it always fails the health floor. */
export const LOOP_STEPS: readonly number[] = V2 ? [12_000, 15_000, 17_000, 19_000] : [15_000];
/** The steps a stock with this collateral factor can open right now. 0.987 = the 0.3% fee and 1% slippage, worst case. */
export const loopSteps = (cf: number) => LOOP_STEPS.filter((l) => (cf * l * 0.987) / (l - 10_000) >= minHealthNow());

/** Aave V4 position managers on Base (aave-dao/aave-address-book AaveV4Base.sol). */
export const TAKER = getAddress("0x8481204E528735aF2F3391AD98f36E757A56D695");
export const CONFIG_PM = getAddress("0xe90F830bEe4b190B4910e146908437075b0BDaaF");

export const stockLoopAbi = [
  {
    type: "function",
    name: "loop",
    stateMutability: "nonpayable",
    inputs: [
      { type: "address", name: "stock" },
      { type: "uint256", name: "margin" },
      { type: "uint256", name: "levBps" },
      { type: "uint256", name: "slippageBps" },
      { type: "bytes[]", name: "auths" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "close",
    stateMutability: "nonpayable",
    inputs: [
      { type: "address", name: "stock" },
      { type: "uint256", name: "slippageBps" },
      { type: "bytes[]", name: "auths" },
    ],
    outputs: [{ type: "uint256" }],
  },
] as const;

const permitTuple = [
  { type: "address", name: "spoke" },
  { type: "uint256", name: "reserveId" },
  { type: "address", name: "owner" },
  { type: "address", name: "spender" },
  { type: "uint256", name: "amount" },
  { type: "uint256", name: "nonce" },
  { type: "uint256", name: "deadline" },
] as const;

export const takerAbi = [
  { type: "function", name: "approveBorrow", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }], outputs: [] },
  { type: "function", name: "approveWithdraw", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }], outputs: [] },
  { type: "function", name: "borrowAllowance", stateMutability: "view", inputs: [{ type: "address" }, { type: "uint256" }, { type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "withdrawAllowance", stateMutability: "view", inputs: [{ type: "address" }, { type: "uint256" }, { type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "approveBorrowWithSig", stateMutability: "nonpayable", inputs: [{ type: "tuple", components: permitTuple }, { type: "bytes" }], outputs: [] },
  { type: "function", name: "approveWithdrawWithSig", stateMutability: "nonpayable", inputs: [{ type: "tuple", components: permitTuple }, { type: "bytes" }], outputs: [] },
] as const;

export const configPmAbi = [
  { type: "function", name: "setCanSetUsingAsCollateralPermission", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "address" }, { type: "bool" }], outputs: [] },
  {
    type: "function",
    name: "setCanSetUsingAsCollateralPermissionWithSig",
    stateMutability: "nonpayable",
    inputs: [
      {
        type: "tuple",
        components: [
          { type: "address", name: "spoke" },
          { type: "address", name: "delegator" },
          { type: "address", name: "delegatee" },
          { type: "bool", name: "status" },
          { type: "uint256", name: "nonce" },
          { type: "uint256", name: "deadline" },
        ],
      },
      { type: "bytes" },
    ],
    outputs: [],
  },
] as const;

const spokePmAbi = [
  { type: "function", name: "setUserPositionManager", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "bool" }], outputs: [] },
  { type: "function", name: "isPositionManager", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "bool" }] },
  {
    type: "function",
    name: "setUserPositionManagersWithSig",
    stateMutability: "nonpayable",
    inputs: [
      {
        type: "tuple",
        components: [
          { type: "address", name: "onBehalfOf" },
          { type: "tuple[]", name: "updates", components: [{ type: "address", name: "positionManager" }, { type: "bool", name: "approve" }] },
          { type: "uint256", name: "nonce" },
          { type: "uint256", name: "deadline" },
        ],
      },
      { type: "bytes" },
    ],
    outputs: [],
  },
] as const;

const keyedNoncesAbi = [
  { type: "function", name: "nonces", stateMutability: "view", inputs: [{ type: "address" }, { type: "uint192" }], outputs: [{ type: "uint256" }] },
] as const;
const usdcPermitAbi = [
  { type: "function", name: "nonces", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "permit",
    stateMutability: "nonpayable",
    inputs: [{ type: "address" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint8" }, { type: "bytes32" }, { type: "bytes32" }],
    outputs: [],
  },
] as const;

/** The approvals StockLoop needs before loop()/close(), as plain calls. Only what is missing onchain. */
async function setupCalls(
  account: Address,
  need: { pms: Address[]; collateral: boolean; borrow?: bigint; withdraw?: { reserveId: bigint; amount: bigint }; usdc?: bigint },
): Promise<PlanCall[]> {
  if (!STOCK_LOOP) throw new Error("Loop is switching on soon.");
  const loop = STOCK_LOOP;
  const calls: PlanCall[] = [];
  const pmOk = await Promise.all(
    need.pms.map((pm) => publicClient.readContract({ address: AAVE_SPOKE, abi: spokePmAbi, functionName: "isPositionManager", args: [account, pm] })),
  );
  need.pms.forEach((pm, i) => {
    if (!pmOk[i]) calls.push({ to: AAVE_SPOKE, data: encodeFunctionData({ abi: spokePmAbi, functionName: "setUserPositionManager", args: [pm, true] }), label: "Allow Aave's position manager", checked: true });
  });
  if (need.collateral) {
    calls.push({ to: CONFIG_PM, data: encodeFunctionData({ abi: configPmAbi, functionName: "setCanSetUsingAsCollateralPermission", args: [AAVE_SPOKE, loop, true] }), label: "Allow collateral on", checked: true });
  }
  if (need.borrow) {
    const have = await publicClient.readContract({ address: TAKER, abi: takerAbi, functionName: "borrowAllowance", args: [AAVE_SPOKE, USDC_RESERVE.reserveId, account, loop] });
    if (have !== need.borrow) {
      calls.push({ to: TAKER, data: encodeFunctionData({ abi: takerAbi, functionName: "approveBorrow", args: [AAVE_SPOKE, USDC_RESERVE.reserveId, loop, need.borrow] }), label: "Allow the exact borrow", checked: true });
    }
  }
  if (need.withdraw) {
    const have = await publicClient.readContract({ address: TAKER, abi: takerAbi, functionName: "withdrawAllowance", args: [AAVE_SPOKE, need.withdraw.reserveId, account, loop] });
    if (have < need.withdraw.amount) {
      calls.push({ to: TAKER, data: encodeFunctionData({ abi: takerAbi, functionName: "approveWithdraw", args: [AAVE_SPOKE, need.withdraw.reserveId, loop, need.withdraw.amount] }), label: "Allow the exact withdraw", checked: true });
    }
  }
  if (need.usdc) {
    const have = await publicClient.readContract({ address: USDC_BASE, abi: erc20Abi, functionName: "allowance", args: [account, loop] });
    if (have < need.usdc) calls.push({ to: USDC_BASE, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [loop, need.usdc] }), label: "Approve USDC", checked: true });
  }
  return calls;
}

const BORROW_ROUNDING = 10n; // $0.00001

/** Plain plan for a Loop: missing approvals, then loop(). */
export async function loopPlan(
  account: Address,
  p: { stock: Address; reserveId: bigint; collateralOn: boolean; margin: bigint; levBps: bigint; slippageBps: number },
): Promise<PlanCall[]> {
  const debt = (p.margin * (p.levBps - 10_000n)) / 10_000n;
  const calls = await setupCalls(account, {
    pms: p.collateralOn ? [GIVER, TAKER] : [GIVER, TAKER, CONFIG_PM],
    collateral: !p.collateralOn,
    // Aave takes one extra unit of allowance per borrow round (rounding), and a Loop borrows in up to 8 rounds.
    borrow: debt + BORROW_ROUNDING,
    usdc: p.margin,
  });
  calls.push({
    to: STOCK_LOOP!,
    data: encodeFunctionData({ abi: stockLoopAbi, functionName: "loop", args: [p.stock, p.margin, p.levBps, BigInt(p.slippageBps), []] }),
    label: "Loop",
    checked: true,
  });
  return calls;
}

/** Plain plan for a Close: missing approvals, then close(). Allows withdrawing all of this stock (the rest comes back). */
export async function closePlan(account: Address, p: { stock: Address; reserveId: bigint; supplied: bigint; slippageBps: number }): Promise<PlanCall[]> {
  // Supplied assets grow a little with interest: allow 1% more so the last withdraw isn't cut short.
  const calls = await setupCalls(account, { pms: [GIVER, TAKER], collateral: false, withdraw: { reserveId: p.reserveId, amount: (p.supplied * 101n) / 100n } });
  calls.push({
    to: STOCK_LOOP!,
    data: encodeFunctionData({ abi: stockLoopAbi, functionName: "close", args: [p.stock, BigInt(p.slippageBps), []] }),
    label: "Close position",
    checked: true,
  });
  return calls;
}

export const isStockLoopCall = (c: PlanCall) => !!STOCK_LOOP && isAddressEqual(c.to, STOCK_LOOP);

/**
 * For wallets that confirm one by one: every approval in a StockLoop plan becomes a gasless signature, and the
 * signatures ride inside the single loop()/close() transaction. Returns that one call.
 * Throws on a rejected signature (nothing sent). Returns undefined if the plan has anything else in it.
 */
export async function signLoopPlan(
  wc: WalletClient,
  account: Address,
  calls: PlanCall[],
  onSign?: (text: string) => void,
): Promise<PlanCall | undefined> {
  const last = calls[calls.length - 1];
  if (!STOCK_LOOP || !last || !isStockLoopCall(last)) return undefined;
  const loop = STOCK_LOOP;
  const setup = calls.slice(0, -1);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800);
  const auths: Hex[] = [];
  const pms: Address[] = [];
  type Step = { text: string; run: () => Promise<Hex> };
  const steps: Step[] = [];
  let takerUsed = 0n;

  for (const c of setup) {
    if (isAddressEqual(c.to, AAVE_SPOKE)) {
      const d = decodeFunctionData({ abi: spokePmAbi, data: c.data });
      if (d.functionName !== "setUserPositionManager") return undefined;
      pms.push(d.args[0] as Address);
      continue;
    }
    if (isAddressEqual(c.to, CONFIG_PM)) {
      steps.push({
        text: "turn this stock on as collateral for your Loop",
        run: async () => {
          const nonce = await publicClient.readContract({ address: CONFIG_PM, abi: keyedNoncesAbi, functionName: "nonces", args: [account, 0n] });
          const message = { spoke: AAVE_SPOKE, delegator: account, delegatee: loop, status: true, nonce, deadline };
          const sig = await wc.signTypedData({
            account,
            domain: { name: "ConfigPositionManager", version: "1", chainId: base.id, verifyingContract: CONFIG_PM },
            types: {
              SetCanSetUsingAsCollateralPermissionPermit: [
                { name: "spoke", type: "address" },
                { name: "delegator", type: "address" },
                { name: "delegatee", type: "address" },
                { name: "status", type: "bool" },
                { name: "nonce", type: "uint256" },
                { name: "deadline", type: "uint256" },
              ],
            },
            primaryType: "SetCanSetUsingAsCollateralPermissionPermit",
            message,
          });
          return encodeFunctionData({ abi: configPmAbi, functionName: "setCanSetUsingAsCollateralPermissionWithSig", args: [message, sig] });
        },
      });
      continue;
    }
    if (isAddressEqual(c.to, TAKER)) {
      const d = decodeFunctionData({ abi: takerAbi, data: c.data });
      if (d.functionName !== "approveBorrow" && d.functionName !== "approveWithdraw") return undefined;
      const [, reserveId, , amount] = d.args as readonly [Address, bigint, Address, bigint];
      const borrow = d.functionName === "approveBorrow";
      const used = takerUsed++;
      steps.push({
        text: borrow ? "allow exactly this borrow" : "allow withdrawing this stock to repay",
        run: async () => {
          const nonce = (await publicClient.readContract({ address: TAKER, abi: keyedNoncesAbi, functionName: "nonces", args: [account, 0n] })) + used;
          const message = { spoke: AAVE_SPOKE, reserveId, owner: account, spender: loop, amount, nonce, deadline };
          const primaryType = borrow ? "BorrowPermit" : "WithdrawPermit";
          const fields = [
            { name: "spoke", type: "address" },
            { name: "reserveId", type: "uint256" },
            { name: "owner", type: "address" },
            { name: "spender", type: "address" },
            { name: "amount", type: "uint256" },
            { name: "nonce", type: "uint256" },
            { name: "deadline", type: "uint256" },
          ];
          const typed = {
            account,
            domain: { name: "TakerPositionManager", version: "1", chainId: base.id, verifyingContract: TAKER },
            types: { [primaryType]: fields },
            primaryType,
            message,
          } as unknown as Parameters<WalletClient["signTypedData"]>[0];
          const sig = await wc.signTypedData(typed);
          return borrow
            ? encodeFunctionData({ abi: takerAbi, functionName: "approveBorrowWithSig", args: [message, sig] })
            : encodeFunctionData({ abi: takerAbi, functionName: "approveWithdrawWithSig", args: [message, sig] });
        },
      });
      continue;
    }
    if (isAddressEqual(c.to, USDC_BASE)) {
      const d = decodeFunctionData({ abi: erc20Abi, data: c.data });
      if (d.functionName !== "approve") return undefined;
      const [spender, value] = d.args as readonly [Address, bigint];
      if (!isAddressEqual(spender, loop)) return undefined;
      steps.push({
        text: "allow the Loop to use your USDC",
        run: async () => {
          const nonce = await publicClient.readContract({ address: USDC_BASE, abi: usdcPermitAbi, functionName: "nonces", args: [account] });
          const sig = await wc.signTypedData({
            account,
            domain: { name: "USD Coin", version: "2", chainId: base.id, verifyingContract: USDC_BASE },
            types: {
              Permit: [
                { name: "owner", type: "address" },
                { name: "spender", type: "address" },
                { name: "value", type: "uint256" },
                { name: "nonce", type: "uint256" },
                { name: "deadline", type: "uint256" },
              ],
            },
            primaryType: "Permit",
            message: { owner: account, spender: loop, value, nonce, deadline },
          });
          const { r, s, v, yParity } = parseSignature(sig);
          return encodeFunctionData({ abi: usdcPermitAbi, functionName: "permit", args: [account, loop, value, deadline, Number(v ?? BigInt(27 + (yParity ?? 0))), r, s] });
        },
      });
      continue;
    }
    return undefined;
  }

  if (pms.length) {
    steps.unshift({
      text: "let Aave's own position managers act for your Loop",
      run: async () => {
        const nonce = await publicClient.readContract({ address: AAVE_SPOKE, abi: keyedNoncesAbi, functionName: "nonces", args: [account, 0n] });
        const updates = pms.map((positionManager) => ({ positionManager, approve: true }));
        const message = { onBehalfOf: account, updates, nonce, deadline };
        const domain = await publicClient.getEip712Domain({ address: AAVE_SPOKE });
        const sig = await wc.signTypedData({
          account,
          domain: { name: domain.domain.name, version: domain.domain.version, chainId: base.id, verifyingContract: AAVE_SPOKE },
          types: {
            SetUserPositionManagers: [
              { name: "onBehalfOf", type: "address" },
              { name: "updates", type: "PositionManagerUpdate[]" },
              { name: "nonce", type: "uint256" },
              { name: "deadline", type: "uint256" },
            ],
            PositionManagerUpdate: [
              { name: "positionManager", type: "address" },
              { name: "approve", type: "bool" },
            ],
          },
          primaryType: "SetUserPositionManagers",
          message,
        });
        return encodeFunctionData({ abi: spokePmAbi, functionName: "setUserPositionManagersWithSig", args: [message, sig] });
      },
    });
  }

  for (const [i, s] of steps.entries()) {
    onSign?.(`Sign ${i + 1} of ${steps.length} in your wallet: ${s.text}. No gas`);
    const data = await s.run();
    const target = i === 0 && pms.length ? AAVE_SPOKE : targetOf(data);
    auths.push(`${target}${data.slice(2)}` as Hex);
  }

  const d = decodeFunctionData({ abi: stockLoopAbi, data: last.data });
  const args = [...(d.args as readonly unknown[])];
  args[args.length - 1] = auths;
  const data =
    d.functionName === "loop"
      ? encodeFunctionData({ abi: stockLoopAbi, functionName: "loop", args: args as [Address, bigint, bigint, bigint, Hex[]] })
      : encodeFunctionData({ abi: stockLoopAbi, functionName: "close", args: args as [Address, bigint, Hex[]] });
  return { to: loop, data, label: last.label, checked: true };
}

/** The contract an encoded WithSig/permit call goes to, from its selector. */
function targetOf(data: Hex): Address {
  const s = data.slice(0, 10).toLowerCase();
  if (s === "0xd505accf") return USDC_BASE;
  if (s === "0x92335e24") return CONFIG_PM;
  return TAKER; // approveBorrowWithSig / approveWithdrawWithSig
}
