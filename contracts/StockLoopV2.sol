// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title StockLoopV2
 * @notice One-transaction Loop and Close for stock-backed USDC loans on Aave V4 (Base, "Coinbase Stocks" Spoke).
 *
 * loop(): buy a stock with your USDC, deposit it, borrow USDC against it, buy more, deposit that too, in rounds,
 * all in one transaction, so it works the same in every wallet. close(): withdraw just enough stock, sell it,
 * repay, repeat until the loan is gone, then send the rest of the stock back to you.
 *
 * It only ever acts for msg.sender, through Aave's own position managers:
 *  - Giver supplies stock and repays USDC on your behalf (it can only add to your position).
 *  - Taker borrows USDC / withdraws stock on your behalf, never more than the allowance YOU signed for this contract.
 *  - Config turns a stock on as collateral, only if you signed that permission for this contract.
 * Every buy and sell has min out = Chainlink NAV minus your slippage cap (max 3%), and loop() reverts unless your
 * final health is above the floor (1.30, or 1.50 while US markets are closed). It holds nothing between calls.
 * No owner, no admin key, no upgrade path.
 *
 * What changed from the first version: the stock list, reserve ids and price feeds are read from Aave (the Spoke and its
 * oracle) instead of being written here, so a stock Aave adds later works without a new deployment. Leverage can be
 * anything from 1.1x to 2x. The health floors, slippage cap and fee are the same.
 *
 * Signatures: `auths` are calls this contract forwards for you before acting: Aave's
 * setUserPositionManagersWithSig, Taker approveBorrowWithSig / approveWithdrawWithSig, Config
 * setCanSetUsingAsCollateralPermissionWithSig, and USDC permit. Each is checked against its signer by the target
 * contract, and each is tried and skipped if it fails (for example because someone submitted it first), so a copied
 * signature can't block your transaction. Wallets that bundle calls can send the plain approvals instead.
 */

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function decimals() external view returns (uint8);
}

interface ISpoke {
    struct UserAccountData {
        uint256 riskPremium;
        uint256 avgCollateralFactor;
        uint256 healthFactor;
        uint256 totalCollateralValue;
        uint256 totalDebtValueRay;
        uint256 activeCollateralCount;
        uint256 borrowCount;
    }

    struct UserPosition {
        uint120 drawnShares;
        uint120 premiumShares;
        int200 premiumOffsetRay;
        uint120 suppliedShares;
        uint32 dynamicConfigKey;
    }

    struct DynamicReserveConfig {
        uint16 collateralFactor;
        uint32 maxLiquidationBonus;
        uint16 liquidationFee;
    }

    function getUserAccountData(address user) external view returns (UserAccountData memory);
    function getReserveCount() external view returns (uint256);
    /// Only the first value (the token) is used.
    function getReserve(uint256 reserveId)
        external
        view
        returns (address underlying, uint256, uint256, uint256, uint256, uint256, uint256);
    function getUserTotalDebt(uint256 reserveId, address user) external view returns (uint256);
    function getUserSuppliedAssets(uint256 reserveId, address user) external view returns (uint256);
    function getUserReserveStatus(uint256 reserveId, address user) external view returns (bool, bool);
    function getUserPosition(uint256 reserveId, address user) external view returns (UserPosition memory);
    function getDynamicReserveConfig(uint256 reserveId, uint32 key) external view returns (DynamicReserveConfig memory);
}

interface IGiver {
    function supplyOnBehalfOf(address spoke, uint256 reserveId, uint256 amount, address onBehalfOf)
        external
        returns (uint256, uint256);
    function repayOnBehalfOf(address spoke, uint256 reserveId, uint256 amount, address onBehalfOf)
        external
        returns (uint256, uint256);
}

interface ITaker {
    function borrowOnBehalfOf(address spoke, uint256 reserveId, uint256 amount, address onBehalfOf)
        external
        returns (uint256, uint256);
    function withdrawOnBehalfOf(address spoke, uint256 reserveId, uint256 amount, address onBehalfOf)
        external
        returns (uint256, uint256);
    function withdrawAllowance(address spoke, uint256 reserveId, address owner, address spender)
        external
        view
        returns (uint256);
}

interface IConfig {
    function setUsingAsCollateralOnBehalfOf(address spoke, uint256 reserveId, bool usingAsCollateral, address onBehalfOf)
        external;
}

interface IClFactory {
    function getPool(address tokenA, address tokenB, int24 tickSpacing) external view returns (address);
}

interface IFeed {
    function decimals() external view returns (uint8);
    function latestRoundData() external view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80);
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

/// Ownerless corporate-actions registry for B20 stocks: reverts if a multiplier change is due or transfers are paused.
interface ICorporateActions {
    function assertStable(address token, uint256 window) external view;
}

/// The Spoke's own price oracle: which feed Aave prices a reserve with.
interface IAaveOracle {
    function getReserveSource(uint256 reserveId) external view returns (address);
}

contract StockLoopV2 {
    // --- Base mainnet ---
    IERC20 public constant USDC = IERC20(0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913);
    address public constant SPOKE = 0x17905Db0e4A3514467539956c084180616AE7B8D;
    IGiver public constant GIVER = IGiver(0x9E81c2fDE4E34CAB3AB1667ca3c932dBAED95F08);
    ITaker public constant TAKER = ITaker(0x8481204E528735aF2F3391AD98f36E757A56D695);
    IConfig public constant CONFIG = IConfig(0xe90F830bEe4b190B4910e146908437075b0BDaaF);
    ISlipstreamRouter public constant ROUTER = ISlipstreamRouter(0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418);
    IClFactory public constant CL_FACTORY = IClFactory(0x9CB220581b91b0C83223012FE69688b92aD07a76);
    ICorporateActions public constant CORP_ACTIONS = ICorporateActions(0xC455472cd39029F8309F0D762Ee587D65A596Fe2);
    IAaveOracle public constant ORACLE = IAaveOracle(0xaBaf048fD7675Ea34a84332371ffd5D55E322A47);
    uint256 public constant USDC_RESERVE_ID = 7;

    uint256 private constant WAD = 1e18;
    uint256 private constant RAY = 1e27;
    /// Account values are USD scaled by 1e26; dividing by this gives USD with 8 decimals.
    uint256 private constant VALUE_TO_USD8 = 1e18;

    uint256 public constant FEE_BPS = 30; // 0.3% of the position (margin x leverage)
    uint256 public constant MAX_SLIPPAGE_BPS = 300;
    uint256 public constant MIN_HEALTH = 1.3e18;
    uint256 public constant CLOSED_MIN_HEALTH = 1.5e18;
    /// Each borrow round stays inside this share of what the collateral allows.
    uint256 public constant ROOM_BPS = 9_000;
    /// close() withdraws only while health stays at or above this.
    uint256 public constant CLOSE_HEALTH = 1.05e18;
    uint256 public constant MAX_ROUNDS = 8;
    uint256 public constant MIN_MARGIN = 3e6;
    uint256 public constant MIN_LEV_BPS = 11_000;
    uint256 public constant MAX_LEV_BPS = 20_000;
    uint256 public constant MAX_FEED_AGE = 4 days;
    uint256 public constant MIN_POOL_USDC = 1_000e6;
    uint256 public constant CORP_WINDOW = 1 days;

    /// Receives the 0.3% Loop fee. address(0) = no fee.
    address public immutable FEE_WALLET;

    uint256 public loopCount;
    uint256 public closeCount;
    bool private locked;

    event Looped(address indexed user, address indexed stock, uint256 margin, uint256 borrowed, uint256 fee, uint256 health);
    event Closed(address indexed user, address indexed stock, uint256 stockSold, uint256 repaid, uint256 stockReturned);

    error BadInput();
    error UnknownStock();
    error NoPool();
    error StaleFeed();
    error CorporateAction();
    error TooMuchLeverage();
    error HealthTooLow(uint256 health, uint256 floor);
    error NoLoan();
    error NotClosed(uint256 debtLeft);
    error SwapShort();
    error TransferFailed();
    error Reentrancy();

    modifier nonReentrant() {
        if (locked) revert Reentrancy();
        locked = true;
        _;
        locked = false;
    }

    constructor(address feeWallet) {
        FEE_WALLET = feeWallet;
    }

    // ---------------------------------------------------------------- loop

    /// Go `levBps`/10000 x long `stock` (1.1x to 2x) with `margin` USDC from your wallet, in one transaction.
    function loop(address stock, uint256 margin, uint256 levBps, uint256 slippageBps, bytes[] calldata auths)
        external
        nonReentrant
        returns (uint256 borrowed)
    {
        if (levBps < MIN_LEV_BPS || levBps > MAX_LEV_BPS || margin < MIN_MARGIN || slippageBps == 0 || slippageBps > MAX_SLIPPAGE_BPS) {
            revert BadInput();
        }
        _authorize(auths);
        Leg memory g = _leg(stock, slippageBps);
        address user = msg.sender;

        if (!USDC.transferFrom(user, address(this), margin)) revert TransferFailed();
        uint256 debt = (margin * (levBps - 10_000)) / 10_000;
        uint256 fee;
        if (FEE_WALLET != address(0)) {
            fee = ((margin + debt) * FEE_BPS) / 10_000;
            if (!USDC.transfer(FEE_WALLET, fee)) revert TransferFailed();
        }

        _buyAndSupply(g, margin - fee, user);
        (bool collateralOn,) = ISpoke(SPOKE).getUserReserveStatus(g.reserveId, user);
        if (!collateralOn) CONFIG.setUsingAsCollateralOnBehalfOf(SPOKE, g.reserveId, true, user);
        borrowed = _borrowRounds(g, user, debt);

        uint256 h = _checkHealth(user);
        _sweep(user);
        loopCount += 1;
        emit Looped(user, stock, margin, borrowed, fee, h);
    }

    // ---------------------------------------------------------------- close

    /// Pay off your whole USDC loan with `stock` you deposited, then get the rest of that stock back. One transaction.
    function close(address stock, uint256 slippageBps, bytes[] calldata auths)
        external
        nonReentrant
        returns (uint256 repaid)
    {
        if (slippageBps == 0 || slippageBps > MAX_SLIPPAGE_BPS) revert BadInput();
        _authorize(auths);
        Leg memory g = _leg(stock, slippageBps);
        address user = msg.sender;
        uint256 debt = ISpoke(SPOKE).getUserTotalDebt(USDC_RESERVE_ID, user);
        if (debt == 0) revert NoLoan();

        uint256 sold;
        for (uint256 i; i < MAX_ROUNDS && debt > 0; i++) {
            uint256 units = _closeUnits(g, user, debt);
            if (units == 0) break;
            uint256 got = _withdraw(g, units, user);
            sold += got;
            uint256 usdcIn = _swap(g.stock, address(USDC), g.spacing, got, _usdcFor(g, got));
            uint256 pay = usdcIn < debt ? usdcIn : debt;
            uint256 bal = USDC.balanceOf(address(this));
            if (!USDC.approve(address(GIVER), pay)) revert TransferFailed();
            GIVER.repayOnBehalfOf(SPOKE, USDC_RESERVE_ID, pay, user);
            USDC.approve(address(GIVER), 0);
            repaid += bal - USDC.balanceOf(address(this));
            debt = ISpoke(SPOKE).getUserTotalDebt(USDC_RESERVE_ID, user);
        }
        if (debt > 0) revert NotClosed(debt);

        // Loan gone: the rest of this stock (up to what you allowed) comes back to your wallet.
        uint256 rest = ISpoke(SPOKE).getUserSuppliedAssets(g.reserveId, user);
        uint256 allowed = TAKER.withdrawAllowance(SPOKE, g.reserveId, user, address(this));
        if (rest > allowed) rest = allowed;
        uint256 returned;
        if (rest > 0) {
            returned = _withdraw(g, rest, user);
            if (!IERC20(g.stock).transfer(user, returned)) revert TransferFailed();
        }
        _sweep(user);
        closeCount += 1;
        emit Closed(user, stock, sold, repaid, returned);
    }

    // ---------------------------------------------------------------- views

    /// Health floor for loop(): 1.50 while US markets are closed, 1.30 otherwise.
    function minHealthNow() public view returns (uint256) {
        return isWeekendWindow(block.timestamp) ? CLOSED_MIN_HEALTH : MIN_HEALTH;
    }

    /// Same market clock as Loan Guard v2 and WeekendStop.
    function isWeekendWindow(uint256 ts) public pure returns (bool) {
        uint256 dayNum = ts / 1 days;
        uint256 day = (dayNum + 4) % 7; // 0 = Sunday, 1 = Monday, 5 = Friday, 6 = Saturday
        uint256 hour = (ts % 1 days) / 1 hours;
        if ((day == 5 && hour >= 20) || day == 6 || day == 0 || (day == 1 && hour < 1)) return true;
        return isMarketHoliday(dayNum) || (hour < 1 && isMarketHoliday(dayNum - 1));
    }

    function isMarketHoliday(uint256 dayNum) public pure returns (bool) {
        return dayNum == 20812 // 2026-12-25 Christmas
            || dayNum == 20819 // 2027-01-01 New Year's Day
            || dayNum == 20836 // 2027-01-18 Martin Luther King Jr. Day
            || dayNum == 20864 // 2027-02-15 Washington's Birthday
            || dayNum == 20903 // 2027-03-26 Good Friday
            || dayNum == 20969 // 2027-05-31 Memorial Day
            || dayNum == 20987 // 2027-06-18 Juneteenth (observed)
            || dayNum == 21004 // 2027-07-05 Independence Day (observed)
            || dayNum == 21067 // 2027-09-06 Labor Day
            || dayNum == 21147 // 2027-11-25 Thanksgiving
            || dayNum == 21176; // 2027-12-24 Christmas (observed)
    }

    /// Deepest USDC pool for a stock on Aerodrome Slipstream (by USDC held).
    function deepestSpacing(address stock) public view returns (int24 best) {
        int24[6] memory spacings = [int24(1), 10, 50, 100, 200, 2000];
        uint256 most;
        for (uint256 i; i < spacings.length; i++) {
            address pool = CL_FACTORY.getPool(stock, address(USDC), spacings[i]);
            if (pool == address(0)) continue;
            uint256 bal = USDC.balanceOf(pool);
            if (bal > most) (most, best) = (bal, spacings[i]);
        }
        if (most < MIN_POOL_USDC) revert NoPool();
    }

    /// Aave V4 reserve id on the Equities spoke and the feed Aave prices it with. Reverts for USDC and unlisted tokens.
    function stockInfo(address stock) public view returns (uint256 reserveId, address feed) {
        uint256 n = ISpoke(SPOKE).getReserveCount();
        for (uint256 i; i < n; i++) {
            if (i == USDC_RESERVE_ID) continue;
            (address token,,,,,,) = ISpoke(SPOKE).getReserve(i);
            if (token == stock) return (i, ORACLE.getReserveSource(i));
        }
        revert UnknownStock();
    }

    // ---------------------------------------------------------------- internals

    /// Aave checks health on every borrow, so the loan is taken in rounds: each borrow stays inside 90% of what the
    /// collateral allows, buys more, deposits it, and frees room for the next round.
    function _borrowRounds(Leg memory g, address user, uint256 debt) private returns (uint256 borrowed) {
        uint256 left = debt;
        for (uint256 i; i < MAX_ROUNDS && left > 0; i++) {
            uint256 amount = _borrowRoom(user);
            if (amount > left) amount = left;
            if (amount == 0) revert TooMuchLeverage();
            uint256 before = USDC.balanceOf(address(this));
            TAKER.borrowOnBehalfOf(SPOKE, USDC_RESERVE_ID, amount, user);
            uint256 got = USDC.balanceOf(address(this)) - before;
            _buyAndSupply(g, got, user);
            left -= amount;
            borrowed += got;
        }
        if (left > 0) revert TooMuchLeverage();
    }

    function _checkHealth(address user) private view returns (uint256 h) {
        h = _health(user);
        uint256 floor = minHealthNow();
        if (h < floor) revert HealthTooLow(h, floor);
    }

    struct Leg {
        address stock;
        uint256 reserveId;
        int24 spacing;
        uint256 nav8;
        uint256 unit; // 10 ** stock decimals
        uint256 slippageBps;
    }

    function _leg(address stock, uint256 slippageBps) private view returns (Leg memory g) {
        address feed;
        (g.reserveId, feed) = stockInfo(stock);
        try CORP_ACTIONS.assertStable(stock, CORP_WINDOW) {} catch { revert CorporateAction(); }
        g.stock = stock;
        g.spacing = deepestSpacing(stock);
        g.nav8 = _nav8(feed);
        if (g.nav8 == 0) revert StaleFeed();
        g.unit = 10 ** uint256(IERC20(stock).decimals());
        g.slippageBps = slippageBps;
    }

    /// Forward the user's signed approvals. Only these five functions, each verifies its own signer; failures are
    /// skipped (already used or submitted by someone else) and any missing permission makes the action revert later.
    function _authorize(bytes[] calldata auths) private {
        for (uint256 i; i < auths.length; i++) {
            bytes calldata a = auths[i];
            if (a.length < 24) revert BadInput();
            address target = address(bytes20(a[:20]));
            bytes4 sel = bytes4(a[20:24]);
            bool ok = (target == SPOKE && sel == 0x03ed05c1) // setUserPositionManagersWithSig
                || (target == address(TAKER) && (sel == 0x65c143f2 || sel == 0xa6484847)) // approveBorrowWithSig, approveWithdrawWithSig
                || (target == address(CONFIG) && sel == 0x92335e24) // setCanSetUsingAsCollateralPermissionWithSig
                || (target == address(USDC) && sel == 0xd505accf); // permit
            if (!ok) revert BadInput();
            (bool success,) = target.call(a[20:]);
            success; // skipped on failure on purpose, see above
        }
    }

    function _buyAndSupply(Leg memory g, uint256 usdcIn, address user) private {
        uint256 minOut = (((usdcIn * 100 * g.unit) / g.nav8) * (10_000 - g.slippageBps)) / 10_000;
        if (minOut == 0) revert BadInput();
        uint256 got = _swap(address(USDC), g.stock, g.spacing, usdcIn, minOut);
        if (!IERC20(g.stock).approve(address(GIVER), got)) revert TransferFailed();
        GIVER.supplyOnBehalfOf(SPOKE, g.reserveId, got, user);
    }

    function _swap(address tokenIn, address tokenOut, int24 spacing, uint256 amountIn, uint256 minOut)
        private
        returns (uint256 got)
    {
        uint256 before = IERC20(tokenOut).balanceOf(address(this));
        if (!IERC20(tokenIn).approve(address(ROUTER), amountIn)) revert TransferFailed();
        ROUTER.exactInputSingle(
            ISlipstreamRouter.ExactInputSingleParams({
                tokenIn: tokenIn,
                tokenOut: tokenOut,
                tickSpacing: spacing,
                recipient: address(this),
                deadline: block.timestamp,
                amountIn: amountIn,
                amountOutMinimum: minOut,
                sqrtPriceLimitX96: 0
            })
        );
        IERC20(tokenIn).approve(address(ROUTER), 0);
        got = IERC20(tokenOut).balanceOf(address(this)) - before;
        if (got < minOut) revert SwapShort();
    }

    function _withdraw(Leg memory g, uint256 units, address user) private returns (uint256 got) {
        IERC20 stock = IERC20(g.stock);
        uint256 before = stock.balanceOf(address(this));
        TAKER.withdrawOnBehalfOf(SPOKE, g.reserveId, units, user);
        got = stock.balanceOf(address(this)) - before;
    }

    /// USDC (6 decimals) worth of `units` of stock at NAV, minus slippage: the min out of a sell.
    function _usdcFor(Leg memory g, uint256 units) private pure returns (uint256) {
        return ((((units * g.nav8) / g.unit) / 100) * (10_000 - g.slippageBps)) / 10_000;
    }

    /// USDC (6 decimals) the user can borrow now while staying inside ROOM_BPS of what their collateral allows.
    function _borrowRoom(address user) private view returns (uint256) {
        ISpoke.UserAccountData memory a = ISpoke(SPOKE).getUserAccountData(user);
        uint256 weighted8 = (((a.totalCollateralValue / VALUE_TO_USD8) * a.avgCollateralFactor) / WAD * ROOM_BPS) / 10_000;
        uint256 debt8 = a.totalDebtValueRay / RAY / VALUE_TO_USD8;
        return weighted8 > debt8 ? (weighted8 - debt8) / 100 : 0;
    }

    /// Stock units to withdraw this round: enough to repay `debt` (with slippage), but only as much as keeps health
    /// at CLOSE_HEALTH or above, and never more than supplied or allowed.
    function _closeUnits(Leg memory g, address user, uint256 debt) private view returns (uint256 units) {
        uint256 room8 = _closeRoom8(g.reserveId, user);
        // USD (8 dec) to sell to cover the debt after slippage, plus 0.5% for rounding and interest.
        uint256 need8 = (((debt * 100 * 10_000) / (10_000 - g.slippageBps)) * 1005) / 1000;
        units = ((need8 < room8 ? need8 : room8) * g.unit) / g.nav8;
        uint256 cap = ISpoke(SPOKE).getUserSuppliedAssets(g.reserveId, user);
        if (units > cap) units = cap;
        cap = TAKER.withdrawAllowance(SPOKE, g.reserveId, user, address(this));
        if (units > cap) units = cap;
    }

    /// USD (8 dec) of this stock that can leave the position while health stays at CLOSE_HEALTH or above.
    function _closeRoom8(uint256 reserveId, address user) private view returns (uint256) {
        ISpoke.UserAccountData memory a = ISpoke(SPOKE).getUserAccountData(user);
        uint256 weighted8 = ((a.totalCollateralValue / VALUE_TO_USD8) * a.avgCollateralFactor) / WAD;
        uint256 keep8 = ((a.totalDebtValueRay / RAY / VALUE_TO_USD8) * CLOSE_HEALTH) / WAD;
        uint256 cfBps = _collateralFactor(reserveId, user);
        return weighted8 > keep8 && cfBps > 0 ? ((weighted8 - keep8) * 10_000) / cfBps : 0;
    }

    function _collateralFactor(uint256 reserveId, address user) private view returns (uint256) {
        uint32 key = ISpoke(SPOKE).getUserPosition(reserveId, user).dynamicConfigKey;
        return ISpoke(SPOKE).getDynamicReserveConfig(reserveId, key).collateralFactor;
    }

    function _health(address user) private view returns (uint256) {
        return ISpoke(SPOKE).getUserAccountData(user).healthFactor;
    }

    /// Nothing stays here: any USDC left from rounding goes back to the user.
    function _sweep(address user) private {
        uint256 bal = USDC.balanceOf(address(this));
        if (bal > 0 && !USDC.transfer(user, bal)) revert TransferFailed();
    }

    function _nav8(address feed) private view returns (uint256) {
        try IFeed(feed).latestRoundData() returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80) {
            if (answer <= 0 || block.timestamp - updatedAt > MAX_FEED_AGE) return 0;
            uint8 fd = IFeed(feed).decimals();
            return fd >= 8 ? uint256(answer) / 10 ** (fd - 8) : uint256(answer) * 10 ** (8 - fd);
        } catch {
            return 0;
        }
    }
}
