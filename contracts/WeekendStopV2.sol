// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title WeekendStopV2
 * @notice Weekend stop for stock-backed USDC loans on Aave V4 (Base, "Coinbase Stocks" Spoke).
 *
 * Over the weekend the NAV feeds Aave reads are frozen, so a loan looks healthy until Monday's open prints the
 * gap all at once. The stocks keep trading onchain meanwhile. WeekendStop watches that onchain price for you and,
 * only when the loan is really in danger, sells just enough of your collateral to repay part of the debt before
 * the open. No USDC reserve needed.
 *
 * How stop(user) decides, in one tx:
 *  1. Only while US markets are shut (Friday 20:00 UTC to Monday 01:00 UTC, and NYSE holidays).
 *  2. Projected health: your Aave health with your stop stock re-priced at its 30-minute pool TWAP instead of the
 *     frozen NAV. It fires only when that is under the floor you set. A TWAP is used so one swap can't fake it.
 *  3. Reserve first: if your Loan Guard can still repay from your USDC reserve, the stop waits for it.
 *  4. Steps: the first call of an episode sells at most half of what is needed; the rest needs 30 minutes more,
 *     so a dip that reverses stops early. No call sells more than 2% of the pool's USDC, so big loans unwind in
 *     small steps instead of moving the price against themselves.
 *  5. Sells on the Aerodrome pool with min out = TWAP price minus your slippage cap, repays your USDC debt with
 *     the proceeds, pays the caller a capped bounty (0.5%, max 0.50 USDC), and sends any leftover to you.
 *  6. Reverts unless your debt went down and your Aave health did not.
 *
 * What it can do with your stock: withdraw up to the allowance YOU gave it on Aave's Taker, sell it for USDC and
 * repay YOUR debt. Nothing else. It holds nothing between calls. No owner, no admin keys, no upgrade path.
 *
 * One-time setup for a user (the app batches it): on the Spoke, setUserPositionManager(TAKER, true) and
 * setUserPositionManager(GIVER, true); on Taker, approveWithdraw(SPOKE, stockReserveId, this, cap); then setStop().
 *
 * What changed from the first version: the stock list, reserve ids and price feeds are read from Aave instead of being
 * written here. The projection uses the stop stock's own collateral factor, not the account's average, because Aave now
 * lists stocks from 40% to 65%. setStop() refuses a stock whose pool can't give a 30-minute average price.
 */

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function decimals() external view returns (uint8);
}

interface ISpoke {
    function getUserAccountData(address user)
        external
        view
        returns (
            uint256 riskPremium,
            uint256 avgCollateralFactor,
            uint256 healthFactor,
            uint256 totalCollateralValue,
            uint256 totalDebtValueRay,
            uint256 activeCollateralCount,
            uint256 borrowCount
        );
    struct DynamicReserveConfig {
        uint16 collateralFactor;
        uint32 maxLiquidationBonus;
        uint16 liquidationFee;
    }

    struct UserPosition {
        uint120 drawnShares;
        uint120 premiumShares;
        int200 premiumOffsetRay;
        uint120 suppliedShares;
        uint32 dynamicConfigKey;
    }

    function getReserveCount() external view returns (uint256);
    /// Only the first value (the token) is used.
    function getReserve(uint256 reserveId)
        external
        view
        returns (address underlying, uint256, uint256, uint256, uint256, uint256, uint256);
    function getUserPosition(uint256 reserveId, address user) external view returns (UserPosition memory);
    function getDynamicReserveConfig(uint256 reserveId, uint32 key) external view returns (DynamicReserveConfig memory);
    function getUserTotalDebt(uint256 reserveId, address user) external view returns (uint256);
    function getUserSuppliedAssets(uint256 reserveId, address user) external view returns (uint256);
    function isPositionManager(address user, address manager) external view returns (bool);
}

interface ITaker {
    function withdrawOnBehalfOf(address spoke, uint256 reserveId, uint256 amount, address onBehalfOf) external;
    function withdrawAllowance(address spoke, uint256 reserveId, address owner, address spender)
        external
        view
        returns (uint256);
}

interface IGiverPositionManager {
    function repayOnBehalfOf(address spoke, uint256 reserveId, uint256 amount, address onBehalfOf) external;
}

interface IClPool {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function observe(uint32[] calldata secondsAgos)
        external
        view
        returns (int56[] memory tickCumulatives, uint160[] memory secondsPerLiquidityCumulativeX128s);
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

/// Loan Guard v2: reserve-first check.
interface ILoanGuard {
    function check(address user) external view returns (bool needed, uint256 health, uint256 trigger, uint256 amount);
}

/// The Spoke's own price oracle: which feed Aave prices a reserve with.
interface IAaveOracle {
    function getReserveSource(uint256 reserveId) external view returns (address);
}

contract WeekendStopV2 {
    // --- Base mainnet ---
    IERC20 public constant USDC = IERC20(0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913);
    ISpoke public constant SPOKE = ISpoke(0x17905Db0e4A3514467539956c084180616AE7B8D);
    ITaker public constant TAKER = ITaker(0x8481204E528735aF2F3391AD98f36E757A56D695);
    IGiverPositionManager public constant GIVER = IGiverPositionManager(0x9E81c2fDE4E34CAB3AB1667ca3c932dBAED95F08);
    ISlipstreamRouter public constant ROUTER = ISlipstreamRouter(0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418);
    IClFactory public constant CL_FACTORY = IClFactory(0x9CB220581b91b0C83223012FE69688b92aD07a76);
    ICorporateActions public constant CORP_ACTIONS = ICorporateActions(0xC455472cd39029F8309F0D762Ee587D65A596Fe2);
    ILoanGuard public constant LOAN_GUARD = ILoanGuard(0x571269748e9D20295710d018F42467bD826E8e22);
    IAaveOracle public constant ORACLE = IAaveOracle(0xaBaf048fD7675Ea34a84332371ffd5D55E322A47);
    uint256 public constant USDC_RESERVE_ID = 7;

    uint256 private constant WAD = 1e18;
    uint256 private constant RAY = 1e27;
    /// Account values are USD scaled by 1e26.
    uint256 private constant VALUE_TO_USD8 = 1e18;

    uint256 public constant MIN_FLOOR = 1.1e18;
    uint256 public constant MAX_TARGET = 3e18;
    uint256 public constant MAX_SLIPPAGE_BPS = 300;
    uint256 public constant BOUNTY_BPS = 50;
    uint256 public constant BOUNTY_CAP = 0.5e6;
    uint32 public constant TWAP_WINDOW = 30 minutes;
    uint256 public constant STEP_GAP = 30 minutes;
    /// A call more than this long after the last one starts a new episode (and sells at most half again).
    uint256 public constant EPISODE = 6 hours;
    /// Sells smaller than this go in one step (no point splitting a few dollars).
    uint256 public constant MIN_SPLIT_USD8 = 5e8;
    uint256 public constant MAX_FEED_AGE = 4 days;
    uint256 public constant MIN_POOL_USDC = 1_000e6;
    uint256 public constant CORP_WINDOW = 1 days;
    /// One call sells at most this share of the pool's USDC, so a big position is sold in several small steps
    /// instead of crashing the pool (and failing its own slippage check).
    uint256 public constant MAX_POOL_SHARE_BPS = 200;

    struct Stop {
        address stock;
        address pool;
        address feed;
        uint32 reserveId;
        int24 tickSpacing;
        uint64 floor; // projected health (1e18) under which the stop fires
        uint64 target; // projected health (1e18) the stop restores
        uint16 slippageBps;
        uint64 lastStep;
    }

    mapping(address => Stop) public stops;
    address[] public users;
    mapping(address => bool) private known;
    uint256 public totalRepaid;
    uint256 public stopCount;
    bool private locked;

    event StopSet(address indexed user, address indexed stock, uint256 floor, uint256 target, uint256 slippageBps);
    event StopCleared(address indexed user);
    event Stopped(
        address indexed user,
        address indexed caller,
        address indexed stock,
        uint256 stockSold,
        uint256 repaid,
        uint256 projectedBefore,
        uint256 healthBefore,
        uint256 healthAfter
    );
    event BountyPaid(address indexed user, address indexed keeper, uint256 amount);

    error BadConfig();
    error NotSet();
    error MarketOpen();
    error Safe(uint256 projected, uint256 floor);
    error GuardFirst();
    error TooSoon();
    error CorporateAction();
    error StaleFeed();
    error NoPrice();
    error NothingToSell();
    error ManagerNotApproved();
    error NoPool();
    error NotImproved();
    error TransferFailed();
    error Reentrancy();

    modifier nonReentrant() {
        if (locked) revert Reentrancy();
        locked = true;
        _;
        locked = false;
    }

    // ---------------------------------------------------------------- user actions

    /// Set your stop on one stock you borrow against. Health values use 1e18 = 1.00.
    function setStop(address stock, uint256 floor, uint256 target, uint256 slippageBps) external {
        if (floor < MIN_FLOOR || target <= floor || target > MAX_TARGET || slippageBps == 0 || slippageBps > MAX_SLIPPAGE_BPS) {
            revert BadConfig();
        }
        (uint32 reserveId, address feed) = stockInfo(stock);
        int24 spacing = deepestSpacing(stock);
        address pool = CL_FACTORY.getPool(stock, address(USDC), spacing);
        (bool priced,) = _twapPrice8(pool);
        if (!priced) revert NoPrice();
        stops[msg.sender] = Stop({
            stock: stock,
            pool: pool,
            feed: feed,
            reserveId: reserveId,
            tickSpacing: spacing,
            floor: uint64(floor),
            target: uint64(target),
            slippageBps: uint16(slippageBps),
            lastStep: 0
        });
        if (!known[msg.sender]) {
            known[msg.sender] = true;
            users.push(msg.sender);
        }
        emit StopSet(msg.sender, stock, floor, target, slippageBps);
    }

    /// Turn your stop off. (To also cancel Aave's allowance, set it to 0 on Taker.)
    function clearStop() external {
        delete stops[msg.sender];
        emit StopCleared(msg.sender);
    }

    function userCount() external view returns (uint256) {
        return users.length;
    }

    // ---------------------------------------------------------------- market clock (same as Loan Guard v2)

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

    // ---------------------------------------------------------------- views

    /// Everything stop(user) would look at, for the app and keepers.
    /// projected: health with the stop stock at its pool TWAP. sellUsd8: USD (8 decimals) it would sell now.
    function preview(address user)
        public
        view
        returns (bool ready, uint256 projected, uint256 health, uint256 sellUsd8, uint256 twap8, uint256 nav8)
    {
        Stop memory s = stops[user];
        if (s.stock == address(0)) return (false, 0, 0, 0, 0, 0);
        nav8 = _nav8(s.feed);
        bool ok;
        (ok, twap8) = _twapPrice8(s.pool);
        if (!ok || nav8 == 0) return (false, 0, 0, 0, twap8, nav8);
        uint256 need;
        (projected, health, need) = _plan(user, s, twap8, nav8);
        sellUsd8 = _stepSize(s, need);
        uint256 poolCap8 = (USDC.balanceOf(s.pool) * 100 * MAX_POOL_SHARE_BPS) / 10_000;
        if (sellUsd8 > poolCap8) sellUsd8 = poolCap8;
        ready = isWeekendWindow(block.timestamp) && projected < s.floor && sellUsd8 > 0
            && (s.lastStep == 0 || block.timestamp >= s.lastStep + STEP_GAP);
    }

    struct Acct {
        uint256 avgCf;
        uint256 cf; // the stop stock's own collateral factor (1e18)
        uint256 health;
        uint256 coll8;
        uint256 debt8;
        uint256 units;
        uint256 dec;
    }

    function _acct(address user, Stop memory s) private view returns (Acct memory a) {
        (, uint256 avgCf, uint256 hf, uint256 collValue, uint256 debtRay,,) = SPOKE.getUserAccountData(user);
        a.avgCf = avgCf;
        a.cf = _collateralFactor(s.reserveId, user);
        a.health = hf;
        a.coll8 = collValue / VALUE_TO_USD8;
        a.debt8 = debtRay / RAY / VALUE_TO_USD8;
        a.units = SPOKE.getUserSuppliedAssets(s.reserveId, user);
        a.dec = 10 ** uint256(IERC20(s.stock).decimals());
    }

    /// Aave keeps the factor a position was opened with, so read it from the user's own position.
    function _collateralFactor(uint256 reserveId, address user) private view returns (uint256) {
        uint32 key = SPOKE.getUserPosition(reserveId, user).dynamicConfigKey;
        return uint256(SPOKE.getDynamicReserveConfig(reserveId, key).collateralFactor) * 1e14;
    }

    /// Projected health, Aave health, and USD (8 decimals) of stock to sell to reach the target.
    function _plan(address user, Stop memory s, uint256 twap8, uint256 nav8)
        private
        view
        returns (uint256 projected, uint256 health, uint256 needUsd8)
    {
        Acct memory a = _acct(user, s);
        health = a.health;
        if (a.debt8 == 0) return (type(uint256).max, health, 0);
        uint256 wp = _projectedWeighted(a, twap8, nav8);
        projected = (wp * WAD) / a.debt8;
        if (projected >= s.target) return (projected, health, 0);
        needUsd8 = _need(a, s, wp, twap8);
    }

    /// Weighted collateral (USD 8 dec x cf) with the stop stock re-priced from NAV to the pool TWAP (only marked down).
    function _projectedWeighted(Acct memory a, uint256 twap8, uint256 nav8) private pure returns (uint256) {
        uint256 stockNav8 = (a.units * nav8) / a.dec;
        if (stockNav8 > a.coll8) stockNav8 = a.coll8;
        uint256 markdown = twap8 < nav8 ? (((stockNav8 * (nav8 - twap8)) / nav8) * a.cf) / WAD : 0;
        uint256 weighted = (a.coll8 * a.avgCf) / WAD;
        return weighted > markdown ? weighted - markdown : 0;
    }

    /// Selling x USD of stock (valued at TWAP) removes x*cf of weighted collateral and repays x*(1-slip) of debt:
    /// (wp - x*cf) / (debt - x*k) = target  =>  x = (target*debt - wp) / (target*k - cf). Capped at what is supplied.
    function _need(Acct memory a, Stop memory s, uint256 wp, uint256 twap8) private pure returns (uint256 x) {
        uint256 tk = (uint256(s.target) * (10_000 - uint256(s.slippageBps))) / 10_000;
        if (tk <= a.cf) return 0; // selling can't help (never at allowed settings)
        uint256 owedAtTarget = (uint256(s.target) * a.debt8) / WAD;
        if (owedAtTarget <= wp) return 0;
        x = ((owedAtTarget - wp) * WAD) / (tk - a.cf);
        uint256 cap = (a.units * twap8) / a.dec;
        if (x > cap) x = cap;
    }

    /// First call of an episode sells at most half (unless small); later calls finish the job.
    function _stepSize(Stop memory s, uint256 needUsd8) private view returns (uint256) {
        bool newEpisode = s.lastStep == 0 || block.timestamp > s.lastStep + EPISODE;
        if (newEpisode && needUsd8 > MIN_SPLIT_USD8) return needUsd8 / 2;
        return needUsd8;
    }

    // ---------------------------------------------------------------- the stop

    /// Anyone may call this. It only acts when the rules above say so, and only ever repays `user`'s own debt.
    function stop(address user) external nonReentrant returns (uint256 repaid) {
        Stop memory s = stops[user];
        _preflight(user, s);
        Ctx memory c;
        (c.units, c.twap8, c.projected, c.healthBefore) = _size(user, s);
        c.debtBefore = SPOKE.getUserTotalDebt(USDC_RESERVE_ID, user);
        repaid = _sellAndRepay(user, s, c.units, c.twap8, c.debtBefore);

        stops[user].lastStep = uint64(block.timestamp);
        totalRepaid += repaid;
        stopCount += 1;
        _checkImproved(user, c.debtBefore, c.healthBefore);
        emit Stopped(user, msg.sender, s.stock, c.units, repaid, c.projected, c.healthBefore, _health(user));
    }

    struct Ctx {
        uint256 units;
        uint256 twap8;
        uint256 projected;
        uint256 healthBefore;
        uint256 debtBefore;
    }

    function _preflight(address user, Stop memory s) private view {
        if (s.stock == address(0)) revert NotSet();
        if (!isWeekendWindow(block.timestamp)) revert MarketOpen();
        if (s.lastStep != 0 && block.timestamp < s.lastStep + STEP_GAP) revert TooSoon();
        try CORP_ACTIONS.assertStable(s.stock, CORP_WINDOW) {} catch { revert CorporateAction(); }
        if (!SPOKE.isPositionManager(user, address(TAKER)) || !SPOKE.isPositionManager(user, address(GIVER))) {
            revert ManagerNotApproved();
        }
        // Reserve first: if Loan Guard can still act from the user's USDC reserve, let it.
        try LOAN_GUARD.check(user) returns (bool needed, uint256, uint256, uint256) {
            if (needed) revert GuardFirst();
        } catch {}
    }

    /// Stock units to sell now (capped by the user's allowance), the TWAP used, projected and Aave health.
    function _size(address user, Stop memory s)
        private
        view
        returns (uint256 units, uint256 twap8, uint256 projected, uint256 healthBefore)
    {
        uint256 nav8 = _nav8(s.feed);
        if (nav8 == 0) revert StaleFeed();
        bool ok;
        (ok, twap8) = _twapPrice8(s.pool);
        if (!ok || twap8 == 0) revert NoPrice();
        uint256 need;
        (projected, healthBefore, need) = _plan(user, s, twap8, nav8);
        if (projected >= s.floor) revert Safe(projected, s.floor);
        uint256 sellUsd8 = _stepSize(s, need);
        uint256 poolCap8 = (USDC.balanceOf(s.pool) * 100 * MAX_POOL_SHARE_BPS) / 10_000; // USDC 6 -> 8 decimals
        if (sellUsd8 > poolCap8) sellUsd8 = poolCap8;
        units = (sellUsd8 * 10 ** IERC20(s.stock).decimals()) / twap8;
        uint256 allowance = TAKER.withdrawAllowance(address(SPOKE), s.reserveId, user, address(this));
        if (units > allowance) units = allowance;
        if (units == 0) revert NothingToSell();
    }

    function _health(address user) private view returns (uint256 h) {
        (,, h,,,,) = SPOKE.getUserAccountData(user);
    }

    function _checkImproved(address user, uint256 debtBefore, uint256 healthBefore) private view {
        if (SPOKE.getUserTotalDebt(USDC_RESERVE_ID, user) >= debtBefore || _health(user) < healthBefore) revert NotImproved();
    }

    function _sellAndRepay(address user, Stop memory s, uint256 units, uint256 twap8, uint256 debtBefore)
        private
        returns (uint256 repaid)
    {
        uint256 proceeds = _withdrawAndSell(user, s, units, twap8);
        repaid = _repayAndPay(user, proceeds, debtBefore);
    }

    /// Withdraw `units` of the user's stock from Aave (Taker enforces the user's allowance) and sell it for USDC,
    /// with min out = TWAP value minus the user's slippage cap.
    function _withdrawAndSell(address user, Stop memory s, uint256 units, uint256 twap8) private returns (uint256 proceeds) {
        IERC20 stock = IERC20(s.stock);
        uint256 stockBefore = stock.balanceOf(address(this));
        TAKER.withdrawOnBehalfOf(address(SPOKE), s.reserveId, units, user);
        uint256 got = stock.balanceOf(address(this)) - stockBefore;
        if (got == 0) revert NothingToSell();
        // TWAP value in USDC (8 -> 6 decimals), minus slippage.
        uint256 minOut = ((((got * twap8) / 10 ** stock.decimals()) / 100) * (10_000 - s.slippageBps)) / 10_000;
        if (minOut == 0) revert NothingToSell();
        uint256 usdcBefore = USDC.balanceOf(address(this));
        if (!stock.approve(address(ROUTER), got)) revert TransferFailed();
        ROUTER.exactInputSingle(
            ISlipstreamRouter.ExactInputSingleParams({
                tokenIn: s.stock,
                tokenOut: address(USDC),
                tickSpacing: s.tickSpacing,
                recipient: address(this),
                deadline: block.timestamp,
                amountIn: got,
                amountOutMinimum: minOut,
                sqrtPriceLimitX96: 0
            })
        );
        stock.approve(address(ROUTER), 0);
        proceeds = USDC.balanceOf(address(this)) - usdcBefore;
        if (proceeds < minOut) revert NoPrice();
    }

    /// Bounty to the caller (never on a self-call), repay the user's debt with the rest, leftover to the user.
    function _repayAndPay(address user, uint256 proceeds, uint256 debtBefore) private returns (uint256 repaid) {
        uint256 bounty;
        if (msg.sender != user) {
            bounty = (proceeds * BOUNTY_BPS) / 10_000;
            if (bounty > BOUNTY_CAP) bounty = BOUNTY_CAP;
        }
        // The Giver can't take the premium part of the debt: stay at 99% of the total.
        uint256 toRepay = proceeds - bounty;
        uint256 maxRepay = (debtBefore * 99) / 100;
        if (toRepay > maxRepay) toRepay = maxRepay;
        if (toRepay > 0) {
            uint256 bal = USDC.balanceOf(address(this));
            if (!USDC.approve(address(GIVER), toRepay)) revert TransferFailed();
            GIVER.repayOnBehalfOf(address(SPOKE), USDC_RESERVE_ID, toRepay, user);
            USDC.approve(address(GIVER), 0);
            repaid = bal - USDC.balanceOf(address(this));
        }
        if (bounty > 0) {
            if (!USDC.transfer(msg.sender, bounty)) revert TransferFailed();
            emit BountyPaid(user, msg.sender, bounty);
        }
        uint256 left = proceeds - bounty - repaid;
        if (left > 0 && !USDC.transfer(user, left)) revert TransferFailed();
    }

    // ---------------------------------------------------------------- prices

    function _nav8(address feed) private view returns (uint256) {
        try IFeed(feed).latestRoundData() returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80) {
            if (answer <= 0 || block.timestamp - updatedAt > MAX_FEED_AGE) return 0;
            uint8 fd = IFeed(feed).decimals();
            return fd >= 8 ? uint256(answer) / 10 ** (fd - 8) : uint256(answer) * 10 ** (8 - fd);
        } catch {
            return 0;
        }
    }

    /// The pool's 30-minute average price of one whole stock in USD, 8 decimals (same math as Loan Guard v2).
    function _twapPrice8(address poolAddr) private view returns (bool ok, uint256 price8) {
        IClPool pool = IClPool(poolAddr);
        uint32[] memory ago = new uint32[](2);
        ago[0] = TWAP_WINDOW;
        int56[] memory cum;
        try pool.observe(ago) returns (int56[] memory c, uint160[] memory) {
            cum = c;
        } catch {
            return (false, 0);
        }
        int56 delta = cum[1] - cum[0];
        int24 tick = int24(delta / int56(uint56(TWAP_WINDOW)));
        if (delta < 0 && (delta % int56(uint56(TWAP_WINDOW)) != 0)) tick--;

        bool stockIs0 = pool.token1() == address(USDC);
        address stock = stockIs0 ? pool.token0() : pool.token1();
        uint256 scale = 10 ** uint256(IERC20(stock).decimals()) * 100; // whole stock, and 6 -> 8 decimals for USDC

        uint256 sqrtP = TickMath.getSqrtRatioAtTick(tick);
        uint256 priceX128 = FullMath.mulDiv(sqrtP, sqrtP, 1 << 64);
        if (priceX128 == 0) return (false, 0);
        price8 = stockIs0 ? FullMath.mulDiv(priceX128, scale, 1 << 128) : FullMath.mulDiv(1 << 128, scale, priceX128);
        ok = true;
    }

    // ---------------------------------------------------------------- stock registry (same as CrewVaultFactory)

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
    function stockInfo(address stock) public view returns (uint32 reserveId, address feed) {
        uint256 n = SPOKE.getReserveCount();
        for (uint256 i; i < n; i++) {
            if (i == USDC_RESERVE_ID) continue;
            (address token,,,,,,) = SPOKE.getReserve(i);
            if (token == stock) return (uint32(i), ORACLE.getReserveSource(i));
        }
        revert BadConfig();
    }
}

/// Uniswap V3 TickMath.getSqrtRatioAtTick (GPL-2.0-or-later logic, ported to 0.8 with unchecked math).
library TickMath {
    int24 internal constant MAX_TICK = 887272;

    function getSqrtRatioAtTick(int24 tick) internal pure returns (uint160 sqrtPriceX96) {
        unchecked {
            uint256 absTick = tick < 0 ? uint256(-int256(tick)) : uint256(int256(tick));
            require(absTick <= uint256(int256(MAX_TICK)), "T");
            uint256 ratio = absTick & 0x1 != 0 ? 0xfffcb933bd6fad37aa2d162d1a594001 : 0x100000000000000000000000000000000;
            if (absTick & 0x2 != 0) ratio = (ratio * 0xfff97272373d413259a46990580e213a) >> 128;
            if (absTick & 0x4 != 0) ratio = (ratio * 0xfff2e50f5f656932ef12357cf3c7fdcc) >> 128;
            if (absTick & 0x8 != 0) ratio = (ratio * 0xffe5caca7e10e4e61c3624eaa0941cd0) >> 128;
            if (absTick & 0x10 != 0) ratio = (ratio * 0xffcb9843d60f6159c9db58835c926644) >> 128;
            if (absTick & 0x20 != 0) ratio = (ratio * 0xff973b41fa98c081472e6896dfb254c0) >> 128;
            if (absTick & 0x40 != 0) ratio = (ratio * 0xff2ea16466c96a3843ec78b326b52861) >> 128;
            if (absTick & 0x80 != 0) ratio = (ratio * 0xfe5dee046a99a2a811c461f1969c3053) >> 128;
            if (absTick & 0x100 != 0) ratio = (ratio * 0xfcbe86c7900a88aedcffc83b479aa3a4) >> 128;
            if (absTick & 0x200 != 0) ratio = (ratio * 0xf987a7253ac413176f2b074cf7815e54) >> 128;
            if (absTick & 0x400 != 0) ratio = (ratio * 0xf3392b0822b70005940c7a398e4b70f3) >> 128;
            if (absTick & 0x800 != 0) ratio = (ratio * 0xe7159475a2c29b7443b29c7fa6e889d9) >> 128;
            if (absTick & 0x1000 != 0) ratio = (ratio * 0xd097f3bdfd2022b8845ad8f792aa5825) >> 128;
            if (absTick & 0x2000 != 0) ratio = (ratio * 0xa9f746462d870fdf8a65dc1f90e061e5) >> 128;
            if (absTick & 0x4000 != 0) ratio = (ratio * 0x70d869a156d2a1b890bb3df62baf32f7) >> 128;
            if (absTick & 0x8000 != 0) ratio = (ratio * 0x31be135f97d08fd981231505542fcfa6) >> 128;
            if (absTick & 0x10000 != 0) ratio = (ratio * 0x9aa508b5b7a84e1c677de54f3e99bc9) >> 128;
            if (absTick & 0x20000 != 0) ratio = (ratio * 0x5d6af8dedb81196699c329225ee604) >> 128;
            if (absTick & 0x40000 != 0) ratio = (ratio * 0x2216e584f5fa1ea926041bedfe98) >> 128;
            if (absTick & 0x80000 != 0) ratio = (ratio * 0x48a170391f7dc42444e8fa2) >> 128;
            if (tick > 0) ratio = type(uint256).max / ratio;
            sqrtPriceX96 = uint160((ratio >> 32) + (ratio % (1 << 32) == 0 ? 0 : 1));
        }
    }
}

/// 512-bit mulDiv (Remco Bloemen, MIT), as used by Uniswap V3 FullMath.
library FullMath {
    function mulDiv(uint256 a, uint256 b, uint256 denominator) internal pure returns (uint256 result) {
        unchecked {
            uint256 prod0;
            uint256 prod1;
            assembly {
                let mm := mulmod(a, b, not(0))
                prod0 := mul(a, b)
                prod1 := sub(sub(mm, prod0), lt(mm, prod0))
            }
            if (prod1 == 0) {
                require(denominator > 0);
                assembly {
                    result := div(prod0, denominator)
                }
                return result;
            }
            require(denominator > prod1);
            uint256 remainder;
            assembly {
                remainder := mulmod(a, b, denominator)
                prod1 := sub(prod1, gt(remainder, prod0))
                prod0 := sub(prod0, remainder)
            }
            uint256 twos = denominator & (~denominator + 1);
            assembly {
                denominator := div(denominator, twos)
                prod0 := div(prod0, twos)
                twos := add(div(sub(0, twos), twos), 1)
            }
            prod0 |= prod1 * twos;
            uint256 inv = (3 * denominator) ^ 2;
            inv *= 2 - denominator * inv;
            inv *= 2 - denominator * inv;
            inv *= 2 - denominator * inv;
            inv *= 2 - denominator * inv;
            inv *= 2 - denominator * inv;
            inv *= 2 - denominator * inv;
            result = prod0 * inv;
        }
    }
}
