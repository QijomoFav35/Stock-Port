// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title BasketVault
 * @notice Hold a basket of tokenized stocks under your own address so that selling or rotating it is ONE transaction
 *         on every wallet, with no per-stock approvals or signatures.
 *
 * Why: a wallet that can't batch calls needs one approval per token it spends. Buying a basket spends one token
 * (USDC); selling it spends seven. Here the vault holds the stocks for you, so a sell spends nothing of yours.
 *
 * What each call does:
 *  - buy:      pulls USDC from you (allowance or EIP-2612 permit), buys each stock on Aerodrome Slipstream with your
 *              minimum out per stock, credits the stocks to YOUR balance here.
 *  - sell:     sells stocks from YOUR balance here, sends the USDC to you.
 *  - rotate:   sells stocks from your balance, buys others with the proceeds (split by your weights), credits them to
 *              you; leftover USDC goes to you.
 *  - withdraw: sends stocks from your balance here to your wallet. Any time, any amount.
 *
 * Only msg.sender's own balance is ever touched. No owner, no admin keys, no fee, no pause, no upgrade path.
 * The vault never keeps USDC or router allowances between calls.
 */

interface IERC20 {
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

interface IERC20Permit {
    function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
        external;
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

contract BasketVault {
    ISlipstreamRouter public constant ROUTER = ISlipstreamRouter(0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418);
    address public constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    uint256 public constant MAX_LEGS = 12;

    /// @notice user => stock token => raw amount held for that user.
    mapping(address => mapping(address => uint256)) public balanceOf;

    struct BuyLeg {
        address token;
        int24 tickSpacing;
        uint256 usdcIn; // buy: exact USDC for this stock. rotate: weight in basis points (all weights sum to 10_000)
        uint256 minOut; // minimum stock received
    }

    struct SellLeg {
        address token;
        int24 tickSpacing;
        uint256 amount; // raw stock amount sold from your balance here
        uint256 minUsdc; // minimum USDC received
    }

    struct Permit {
        uint256 value;
        uint256 deadline;
        uint8 v;
        bytes32 r;
        bytes32 s;
    }

    error BadLegs();
    error TooManyLegs();
    error Expired();
    error Locked();
    error NotEnough();
    error CallFailed();

    event Bought(address indexed user, address indexed token, uint256 usdcIn, uint256 amountOut);
    event Sold(address indexed user, address indexed token, uint256 amountIn, uint256 usdcOut);
    event Withdrawn(address indexed user, address indexed token, uint256 amount);

    uint256 private _lock = 1;

    modifier locked() {
        if (_lock != 1) revert Locked();
        _lock = 2;
        _;
        _lock = 1;
    }

    // ------------------------------------------------------------------ buy

    /**
     * @param legs     One entry per stock: exact USDC to spend and minimum stock out.
     * @param deadline Swap deadline (unix seconds).
     * @param permit   Optional USDC EIP-2612 permit (value 0 = use your existing allowance).
     */
    function buy(BuyLeg[] calldata legs, uint256 deadline, Permit calldata permit) external locked returns (uint256 usdcIn) {
        _checkLegs(legs.length, deadline);
        for (uint256 i; i < legs.length; ++i) {
            if (legs[i].usdcIn == 0) revert BadLegs();
            usdcIn += legs[i].usdcIn;
        }
        if (permit.value != 0) {
            // If someone already submitted this permit, the allowance is set and transferFrom below still works.
            try IERC20Permit(USDC).permit(msg.sender, address(this), permit.value, permit.deadline, permit.v, permit.r, permit.s) {} catch {}
        }
        _call(USDC, abi.encodeCall(IERC20.transferFrom, (msg.sender, address(this), usdcIn)));
        _buyLegs(legs, deadline, false, usdcIn);
    }

    // ----------------------------------------------------------------- sell

    /// @notice Sell from your balance here; USDC is sent to you.
    function sell(SellLeg[] calldata legs, uint256 deadline) external locked returns (uint256 usdcOut) {
        _checkLegs(legs.length, deadline);
        usdcOut = _sellLegs(legs, deadline, msg.sender);
    }

    // --------------------------------------------------------------- rotate

    /**
     * @notice Sell some stocks from your balance and buy others with the proceeds, in one tx. For `buys`, usdcIn is a
     *         weight in basis points; weights must sum to 10_000. USDC left over after rounding goes to you.
     */
    function rotate(SellLeg[] calldata sells, BuyLeg[] calldata buys, uint256 deadline)
        external
        locked
        returns (uint256 usdcMid)
    {
        _checkLegs(sells.length, deadline);
        _checkLegs(buys.length, deadline);
        uint256 w;
        for (uint256 i; i < buys.length; ++i) w += buys[i].usdcIn;
        if (w != 10_000) revert BadLegs();
        usdcMid = _sellLegs(sells, deadline, address(this));
        uint256 spent = _buyLegs(buys, deadline, true, usdcMid);
        if (usdcMid > spent) _call(USDC, abi.encodeCall(IERC20.transfer, (msg.sender, usdcMid - spent)));
    }

    // ------------------------------------------------------------- withdraw

    /// @notice Send stocks from your balance here to your wallet.
    function withdraw(address[] calldata tokens, uint256[] calldata amounts) external locked {
        if (tokens.length == 0 || tokens.length != amounts.length || tokens.length > MAX_LEGS) revert BadLegs();
        for (uint256 i; i < tokens.length; ++i) {
            uint256 a = amounts[i];
            if (a == 0) continue;
            if (balanceOf[msg.sender][tokens[i]] < a) revert NotEnough();
            balanceOf[msg.sender][tokens[i]] -= a;
            _call(tokens[i], abi.encodeCall(IERC20.transfer, (msg.sender, a)));
            emit Withdrawn(msg.sender, tokens[i], a);
        }
    }

    // ------------------------------------------------------------- internal

    function _checkLegs(uint256 n, uint256 deadline) private view {
        if (n == 0) revert BadLegs();
        if (n > MAX_LEGS) revert TooManyLegs();
        if (deadline < block.timestamp) revert Expired();
    }

    /// @dev Buys each leg with USDC this contract holds; credits the stock to msg.sender. Returns USDC spent.
    function _buyLegs(BuyLeg[] calldata legs, uint256 deadline, bool weighted, uint256 budget) private returns (uint256 spent) {
        for (uint256 i; i < legs.length; ++i) {
            BuyLeg calldata l = legs[i];
            if (l.token == USDC || l.token == address(0) || l.minOut == 0) revert BadLegs();
            uint256 amt = weighted ? (i == legs.length - 1 ? budget - spent : (budget * l.usdcIn) / 10_000) : l.usdcIn;
            if (amt == 0) continue;
            spent += amt;
            _call(USDC, abi.encodeCall(IERC20.approve, (address(ROUTER), amt)));
            uint256 before = IERC20(l.token).balanceOf(address(this));
            ROUTER.exactInputSingle(
                ISlipstreamRouter.ExactInputSingleParams({
                    tokenIn: USDC,
                    tokenOut: l.token,
                    tickSpacing: l.tickSpacing,
                    recipient: address(this),
                    deadline: deadline,
                    amountIn: amt,
                    amountOutMinimum: l.minOut,
                    sqrtPriceLimitX96: 0
                })
            );
            // Credit what actually arrived, not what the router reported.
            uint256 got = IERC20(l.token).balanceOf(address(this)) - before;
            if (got < l.minOut) revert NotEnough();
            balanceOf[msg.sender][l.token] += got;
            emit Bought(msg.sender, l.token, amt, got);
        }
        _call(USDC, abi.encodeCall(IERC20.approve, (address(ROUTER), 0)));
    }

    /// @dev Sells legs from msg.sender's balance; USDC goes to `to`. Returns USDC received.
    function _sellLegs(SellLeg[] calldata legs, uint256 deadline, address to) private returns (uint256 usdcOut) {
        for (uint256 i; i < legs.length; ++i) {
            SellLeg calldata l = legs[i];
            if (l.token == USDC || l.amount == 0 || l.minUsdc == 0) revert BadLegs();
            if (balanceOf[msg.sender][l.token] < l.amount) revert NotEnough();
            balanceOf[msg.sender][l.token] -= l.amount;
            _call(l.token, abi.encodeCall(IERC20.approve, (address(ROUTER), l.amount)));
            uint256 out = ROUTER.exactInputSingle(
                ISlipstreamRouter.ExactInputSingleParams({
                    tokenIn: l.token,
                    tokenOut: USDC,
                    tickSpacing: l.tickSpacing,
                    recipient: to,
                    deadline: deadline,
                    amountIn: l.amount,
                    amountOutMinimum: l.minUsdc,
                    sqrtPriceLimitX96: 0
                })
            );
            _call(l.token, abi.encodeCall(IERC20.approve, (address(ROUTER), 0)));
            usdcOut += out;
            emit Sold(msg.sender, l.token, l.amount, out);
        }
    }

    function _call(address t, bytes memory data) private {
        (bool ok, bytes memory r) = t.call(data);
        if (!ok || (r.length != 0 && !abi.decode(r, (bool)))) revert CallFailed();
    }
}
