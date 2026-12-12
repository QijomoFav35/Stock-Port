// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title BasketSell
 * @notice Sell several tokenized stocks for USDC with one Permit2 signature and one transaction.
 *
 * Wallets that can't batch calls (no EIP-5792) used to see one permit per stock plus a swap: 8 prompts for Big 7.
 * Here the user signs one Permit2 PermitBatchTransferFrom naming this contract as spender, then calls sell().
 *
 * What sell() does, in one tx:
 *  1. Pulls exactly the signed amounts of each stock from msg.sender through Permit2. The owner passed to Permit2
 *     is always msg.sender, so a signature can only ever be used by the wallet that signed it.
 *  2. Sells each stock on Aerodrome Slipstream (exactInputSingle) for USDC with the caller's minimum out per stock.
 *     USDC goes straight to msg.sender. Nothing else can be named as recipient.
 *  3. Sets the router allowance back to zero and returns any unsold stock to msg.sender.
 *
 * No owner, no admin keys, no upgrade path, no fee. It holds nothing between calls.
 *
 * Setup per stock: approve(PERMIT2, amount) on the stock token. The app approves your balance, never unlimited.
 */

interface IERC20 {
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

interface ISignatureTransfer {
    struct TokenPermissions {
        address token;
        uint256 amount;
    }
    struct PermitBatchTransferFrom {
        TokenPermissions[] permitted;
        uint256 nonce;
        uint256 deadline;
    }
    struct SignatureTransferDetails {
        address to;
        uint256 requestedAmount;
    }

    function permitTransferFrom(
        PermitBatchTransferFrom memory permit,
        SignatureTransferDetails[] calldata transferDetails,
        address owner,
        bytes calldata signature
    ) external;
}

interface ISlipstreamRouter {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        int24 tickSpacing;
        address recipient;
        uint256 deadline;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}

contract BasketSell {
    ISignatureTransfer public constant PERMIT2 = ISignatureTransfer(0x000000000022D473030F116dDEE9F6B43aC78BA3);
    ISlipstreamRouter public constant ROUTER = ISlipstreamRouter(0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418);
    address public constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    uint256 public constant MAX_LEGS = 10;

    struct Leg {
        int24 tickSpacing;
        uint256 minUsdc;
    }

    error BadLegs();
    error TooManyLegs();
    error Expired();
    error Locked();
    error ApproveFailed();
    error TransferFailed();

    event Sold(address indexed user, uint256 legs, uint256 usdcOut);

    uint256 private _lock = 1;

    /**
     * @param permit   Signed Permit2 batch: one entry per stock, amount = exact amount to sell. Spender = this.
     * @param sig      The user's EIP-712 signature over `permit`.
     * @param legs     Pool tick spacing and minimum USDC out for each stock, same order as permit.permitted.
     * @param deadline Swap deadline (unix seconds).
     * @return usdcOut Total USDC sent to msg.sender.
     */
    function sell(
        ISignatureTransfer.PermitBatchTransferFrom calldata permit,
        bytes calldata sig,
        Leg[] calldata legs,
        uint256 deadline
    ) external returns (uint256 usdcOut) {
        if (_lock != 1) revert Locked();
        _lock = 2;

        uint256 n = legs.length;
        if (n == 0 || n != permit.permitted.length) revert BadLegs();
        if (n > MAX_LEGS) revert TooManyLegs();
        if (deadline < block.timestamp) revert Expired();

        ISignatureTransfer.SignatureTransferDetails[] memory details = new ISignatureTransfer.SignatureTransferDetails[](n);
        for (uint256 i; i < n; ++i) {
            address t = permit.permitted[i].token;
            if (t == USDC || t == address(0) || permit.permitted[i].amount == 0) revert BadLegs();
            for (uint256 j; j < i; ++j) if (permit.permitted[j].token == t) revert BadLegs();
            details[i] = ISignatureTransfer.SignatureTransferDetails({to: address(this), requestedAmount: permit.permitted[i].amount});
        }

        // Owner is always msg.sender: nobody else can spend this signature.
        PERMIT2.permitTransferFrom(permit, details, msg.sender, sig);

        for (uint256 i; i < n; ++i) {
            address t = permit.permitted[i].token;
            uint256 amt = permit.permitted[i].amount;
            _approve(t, amt);
            usdcOut += ROUTER.exactInputSingle(
                ISlipstreamRouter.ExactInputSingleParams({
                    tokenIn: t,
                    tokenOut: USDC,
                    tickSpacing: legs[i].tickSpacing,
                    recipient: msg.sender,
                    deadline: deadline,
                    amountIn: amt,
                    amountOutMinimum: legs[i].minUsdc,
                    sqrtPriceLimitX96: 0
                })
            );
            _approve(t, 0);
            uint256 left = IERC20(t).balanceOf(address(this));
            if (left != 0) _transfer(t, msg.sender, left);
        }

        emit Sold(msg.sender, n, usdcOut);
        _lock = 1;
    }

    function _approve(address t, uint256 amt) private {
        (bool ok, bytes memory r) = t.call(abi.encodeCall(IERC20.approve, (address(ROUTER), amt)));
        if (!ok || (r.length != 0 && !abi.decode(r, (bool)))) revert ApproveFailed();
    }

    function _transfer(address t, address to, uint256 amt) private {
        (bool ok, bytes memory r) = t.call(abi.encodeCall(IERC20.transfer, (to, amt)));
        if (!ok || (r.length != 0 && !abi.decode(r, (bool)))) revert TransferFailed();
    }
}
