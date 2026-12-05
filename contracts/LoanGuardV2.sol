// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title LoanGuardV2
 * @notice Liquidation shield for stock-backed USDC loans on Aave V4 (Base, "Coinbase Stocks" Spoke).
 *
 * Same deal as v1: a user parks a USDC reserve here and picks a trigger health factor. When their Aave
 * health falls below it, anyone can call `protect(user)`, which repays just enough of that user's USDC debt,
 * from that user's reserve only, to bring health back to their target. Same ABI as v1, so apps switch by address.
 *
 * New in v2:
 *
 * 1. Keeper bounty. Whoever calls protect() for someone else earns 0.5% of the amount repaid, capped at
 *    0.50 USDC, paid from the protected user's reserve. Any bot can now race to save a loan in the block the
 *    Monday open price prints, instead of one cron job losing that race to liquidators.
 *
 * 2. Weekend drift trigger. Over the weekend the NAV feeds Aave reads are frozen, but the stocks keep trading
 *    onchain. A user can list the pools of the stocks they borrow against. If, during the weekend window, a
 *    pool's 30-minute average price sits at least `driftBps` under the frozen NAV, protect() may act early:
 *    it treats the loan as if NAV already fell by that drift and repays up to the health that survives it,
 *    before the Monday print. A 30-minute TWAP (not the spot price) is used so one big swap can't fake it.
 *
 * What this contract can do with your money: repay YOUR Aave USDC debt, pay a capped bounty to whoever
 * protects you, or send your reserve back to YOU. Nothing else. No owner, no admin keys, no upgrade path.
 *
 * One-time setup for a user: on the Spoke, call setUserPositionManager(GIVER, true) so the Giver
 * may repay on their behalf (the Giver only ever adds funds to a position).
 */

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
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
    function getUserTotalDebt(uint256 reserveId, address user) external view returns (uint256);
    function isPositionManager(address user, address manager) external view returns (bool);
}

interface IGiverPositionManager {
    function repayOnBehalfOf(address spoke, uint256 reserveId, uint256 amount, address onBehalfOf) external;
}

/// Aerodrome Slipstream (concentrated liquidity) pool: same oracle interface as Uniswap V3.
interface IClPool {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function observe(uint32[] calldata secondsAgos)
        external
        view
        returns (int56[] memory tickCumulatives, uint160[] memory secondsPerLiquidityCumulativeX128s);
}

interface IFeed {
    function decimals() external view returns (uint8);
    function latestRoundData() external view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80);
}

contract LoanGuardV2 {
    // --- Base mainnet, Aave V4 Equities Hub (verified onchain 2026-11-25) ---
    IERC20 public constant USDC = IERC20(0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913);
    ISpoke public constant SPOKE = ISpoke(0x17905Db0e4A3514467539956c084180616AE7B8D);
    IGiverPositionManager public constant GIVER = IGiverPositionManager(0x9E81c2fDE4E34CAB3AB1667ca3c932dBAED95F08);
    uint256 public constant USDC_RESERVE_ID = 7;

    uint256 private constant WAD = 1e18;
    uint256 private constant RAY = 1e27;
    /// Account values are USD scaled by 1e26; USDC has 6 decimals.
    uint256 private constant VALUE_TO_USDC = 1e20;
    /// Repay 1% extra so a USDC price a hair under $1 or a little interest doesn't leave us short of target.
    uint256 private constant REPAY_BUFFER_BPS = 100;

    uint256 public constant MIN_TRIGGER = 1.02e18;
    uint256 public constant MAX_TARGET = 3e18;
    /// A guard joins the keeper list only once it holds at least 1 USDC, so empty sign-ups can't bloat it.
    uint256 public constant MIN_RESERVE = 1e6;

    /// Keeper bounty: 0.5% of the amount repaid, at most 0.50 USDC, never paid when users protect themselves.
    uint256 public constant BOUNTY_BPS = 50;
    uint256 public constant BOUNTY_CAP = 0.5e6;

    /// Weekend drift trigger settings.
    uint32 public constant TWAP_WINDOW = 30 minutes;
    uint256 public constant MAX_WATCHES = 4;
    uint256 public constant MIN_DRIFT_BPS = 300; // 3%: smaller gaps are normal weekend noise
    uint256 public constant MAX_DRIFT_BPS = 3000; // a 30%+ gap is treated as 30% (bounds what a bad pool can do)

    struct Guard {
        uint128 reserve; // USDC (6 decimals) parked for this user
        uint64 trigger; // health factor (1e18) below which protect() may act
        uint64 target; // health factor (1e18) protect() restores
        uint64 weekendTrigger; // trigger used over the weekend window (0 = same as trigger)
        uint64 lastProtect; // timestamp of the last top-up
    }

    /// A stock the user borrows against: its USDC pool and its NAV feed (the price Aave reads).
    struct Watch {
        address pool;
        address feed;
    }

    mapping(address => Guard) public guards;
    mapping(address => Watch[]) private watches;
    /// Drift (bps) that arms the weekend pre-emptive repay; 0 = off.
    mapping(address => uint256) public driftBps;
    /// Everyone who ever funded a guard with at least MIN_RESERVE, so keepers can find positions without an indexer.
    address[] public users;
    mapping(address => bool) private known;
    uint256 public totalRepaid;
    uint256 public protectCount;
    uint256 public totalBounties;
    bool private locked;

    event Funded(address indexed user, uint256 amount, uint256 reserve);
    event Withdrawn(address indexed user, uint256 amount, uint256 reserve);
    event Configured(address indexed user, uint256 trigger, uint256 target, uint256 weekendTrigger);
    event Protected(address indexed user, address indexed caller, uint256 repaid, uint256 healthBefore, uint256 healthAfter, bool weekend);
    event WatchesSet(address indexed user, uint256 count, uint256 driftBps);
    event DriftProtect(address indexed user, address indexed pool, uint256 driftBps, uint256 effectiveTarget);
    event BountyPaid(address indexed user, address indexed keeper, uint256 amount);

    error BadConfig();
    error NotArmed();
    error Healthy(uint256 health, uint256 trigger);
    error NoReserve();
    error ManagerNotApproved();
    error TransferFailed();
    error Reentrancy();

    modifier nonReentrant() {
        if (locked) revert Reentrancy();
        locked = true;
        _;
        locked = false;
    }

    // ---------------------------------------------------------------- user actions

    /// Set (or change) your trigger, target and weekend trigger. Health factors use 1e18 = 1.00.
    function configure(uint256 trigger, uint256 target, uint256 weekendTrigger) public {
        if (trigger < MIN_TRIGGER || target <= trigger || target > MAX_TARGET) revert BadConfig();
        if (weekendTrigger != 0 && (weekendTrigger < trigger || weekendTrigger >= target)) revert BadConfig();
        Guard storage g = guards[msg.sender];
        g.trigger = uint64(trigger);
        g.target = uint64(target);
        g.weekendTrigger = uint64(weekendTrigger);
        emit Configured(msg.sender, trigger, target, weekendTrigger);
    }

    /// List the stocks you borrow against (pool + NAV feed each) and the drift that arms an early weekend repay.
    /// Pass an empty list or drift 0 to turn it off. Only ever changes when YOUR own reserve may be used.
    function setWatches(Watch[] calldata list, uint256 drift) public {
        if (list.length > MAX_WATCHES) revert BadConfig();
        if (list.length > 0 && (drift < MIN_DRIFT_BPS || drift > MAX_DRIFT_BPS)) revert BadConfig();
        delete watches[msg.sender];
        for (uint256 i; i < list.length; ++i) {
            IClPool p = IClPool(list[i].pool);
            address t0 = p.token0();
            address t1 = p.token1();
            if (t0 != address(USDC) && t1 != address(USDC)) revert BadConfig();
            if (IFeed(list[i].feed).decimals() > 18) revert BadConfig();
            watches[msg.sender].push(list[i]);
        }
        driftBps[msg.sender] = list.length == 0 ? 0 : drift;
        emit WatchesSet(msg.sender, list.length, driftBps[msg.sender]);
    }

    /// Configure everything in one tx.
    function configureFull(uint256 trigger, uint256 target, uint256 weekendTrigger, Watch[] calldata list, uint256 drift)
        external
    {
        configure(trigger, target, weekendTrigger);
        setWatches(list, drift);
    }

    /// Add USDC to your reserve. Approve this contract for `amount` first.
    function fund(uint256 amount) external nonReentrant {
        if (!USDC.transferFrom(msg.sender, address(this), amount)) revert TransferFailed();
        Guard storage g = guards[msg.sender];
        g.reserve = uint128(uint256(g.reserve) + amount);
        if (!known[msg.sender] && g.reserve >= MIN_RESERVE) {
            known[msg.sender] = true;
            users.push(msg.sender);
        }
        emit Funded(msg.sender, amount, g.reserve);
    }

    /// Take USDC back out of your reserve, any time. It only ever goes to you.
    function withdraw(uint256 amount) external nonReentrant {
        Guard storage g = guards[msg.sender];
        if (amount > g.reserve) amount = g.reserve;
        g.reserve = uint128(uint256(g.reserve) - amount);
        if (!USDC.transfer(msg.sender, amount)) revert TransferFailed();
        emit Withdrawn(msg.sender, amount, g.reserve);
    }

    function userCount() external view returns (uint256) {
        return users.length;
    }

    function getWatches(address user) external view returns (Watch[] memory) {
        return watches[user];
    }

    // ---------------------------------------------------------------- market clock

    /// True while US stock markets are shut and NAV feeds can gap at the next open:
    /// Friday 20:00 UTC to Monday 01:00 UTC, and US market holidays (00:00 UTC to 01:00 UTC the next day).
    function isWeekendWindow(uint256 ts) public pure returns (bool) {
        uint256 dayNum = ts / 1 days;
        uint256 day = (dayNum + 4) % 7; // 0 = Sunday, 1 = Monday, 5 = Friday, 6 = Saturday
        uint256 hour = (ts % 1 days) / 1 hours;
        if ((day == 5 && hour >= 20) || day == 6 || day == 0 || (day == 1 && hour < 1)) return true;
        return isMarketHoliday(dayNum) || (hour < 1 && isMarketHoliday(dayNum - 1));
    }

    /// NYSE full-day closures on weekdays, as days since 1970-01-01 (UTC). Covers Dec 2026 to Dec 2027.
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

    // ---------------------------------------------------------------- weekend drift

    /// Largest gap (bps) between a watched stock's 30-minute pool price and its frozen NAV, and that pool.
    /// Pools without enough price history, or with a broken feed, are skipped (never block protect()).
    function weekendDrift(address user) public view returns (uint256 drift, address pool) {
        Watch[] storage list = watches[user];
        for (uint256 i; i < list.length; ++i) {
            uint256 d = _drift(list[i]);
            if (d > drift) (drift, pool) = (d, list[i].pool);
        }
        if (drift > MAX_DRIFT_BPS) drift = MAX_DRIFT_BPS;
    }

    function _drift(Watch memory w) private view returns (uint256) {
        (bool ok, uint256 pool8) = _twapPrice8(w.pool);
        if (!ok || pool8 == 0) return 0;
        uint256 nav8;
        try IFeed(w.feed).latestRoundData() returns (uint80, int256 answer, uint256, uint256, uint80) {
            if (answer <= 0) return 0;
            uint8 fd = IFeed(w.feed).decimals();
            nav8 = fd >= 8 ? uint256(answer) / 10 ** (fd - 8) : uint256(answer) * 10 ** (8 - fd);
        } catch {
            return 0;
        }
        if (nav8 == 0 || pool8 >= nav8) return 0;
        return ((nav8 - pool8) * 10_000) / nav8;
    }

    /// The pool's 30-minute average price of one whole stock in USD, 8 decimals.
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
        uint256 priceX128 = FullMath.mulDiv(sqrtP, sqrtP, 1 << 64); // token1 per token0 (raw units) * 2^128
        if (priceX128 == 0) return (false, 0);
        price8 = stockIs0 ? FullMath.mulDiv(priceX128, scale, 1 << 128) : FullMath.mulDiv(1 << 128, scale, priceX128);
        ok = true;
    }

    // ---------------------------------------------------------------- the guard

    /// The trigger and target that apply right now for `user`, and whether the weekend drift armed them.
    function activeTrigger(address user) public view returns (uint256 trigger, bool weekend) {
        (trigger,, weekend,) = _active(user);
    }

    function _active(address user) private view returns (uint256 trigger, uint256 target, bool weekend, uint256 drift) {
        Guard memory g = guards[user];
        bool closed = isWeekendWindow(block.timestamp);
        weekend = closed && g.weekendTrigger != 0;
        trigger = weekend ? g.weekendTrigger : g.trigger;
        target = g.target;
        if (closed && driftBps[user] != 0 && g.target != 0) {
            (uint256 d,) = weekendDrift(user);
            if (d >= driftBps[user]) {
                // Act as if NAV already fell by the drift: a loan at health h then sits at h * (1 - d).
                // So repay up to target / (1 - d), and fire whenever health is under that.
                uint256 t = (uint256(g.target) * 10_000) / (10_000 - d);
                target = t > MAX_TARGET ? MAX_TARGET : t;
                trigger = target;
                weekend = true;
                drift = d;
            }
        }
    }

    /// USDC (6 decimals) needed to bring `user` back to the active target, capped by debt and reserve.
    function repayNeeded(address user) public view returns (uint256 amount, uint256 health) {
        (,uint256 target,,) = _active(user);
        return _repayNeeded(user, target);
    }

    function _repayNeeded(address user, uint256 target) private view returns (uint256 amount, uint256 health) {
        (amount, health) = _excessDebt(user, target);
        if (amount == 0) return (0, health);
        // The Giver can repay the drawn debt but not the premium part, so stay a little under the total
        // (simulated on Base 2026-11-25: max accepted was ~99.98% of getUserTotalDebt).
        uint256 debt = (SPOKE.getUserTotalDebt(USDC_RESERVE_ID, user) * 99) / 100;
        if (amount > debt) amount = debt;
        uint256 reserve = guards[user].reserve;
        if (amount > reserve) amount = reserve;
    }

    /// USDC over what the user may owe at `target` health (with the 1% buffer), and their health now.
    function _excessDebt(address user, uint256 target) private view returns (uint256 amount, uint256 health) {
        (, uint256 avgCf, uint256 hf, uint256 collValue, uint256 debtRay,,) = SPOKE.getUserAccountData(user);
        health = hf;
        uint256 debtValue = debtRay / RAY; // USD * 1e26
        if (debtValue == 0 || target == 0) return (0, health);
        uint256 maxDebtAtTarget = (((collValue * avgCf) / WAD) * WAD) / target;
        if (debtValue <= maxDebtAtTarget) return (0, health);
        amount = ((debtValue - maxDebtAtTarget) / VALUE_TO_USDC) * (10_000 + REPAY_BUFFER_BPS) / 10_000;
    }

    /// Anyone may call this. It only acts when the user's health is under the active trigger, and only
    /// spends that user's reserve to repay that user's debt (plus a capped bounty to the caller).
    function protect(address user) external nonReentrant returns (uint256 repaid) {
        Guard storage g = guards[user];
        if (g.trigger == 0) revert NotArmed();
        (uint256 trigger, uint256 target, bool weekend, uint256 drift) = _active(user);
        (uint256 amount, uint256 healthBefore) = _repayNeeded(user, target);
        if (healthBefore >= trigger) revert Healthy(healthBefore, trigger);
        if (amount == 0) revert NoReserve();
        if (!SPOKE.isPositionManager(user, address(GIVER))) revert ManagerNotApproved();

        uint256 balBefore = USDC.balanceOf(address(this));
        if (!USDC.approve(address(GIVER), amount)) revert TransferFailed();
        GIVER.repayOnBehalfOf(address(SPOKE), USDC_RESERVE_ID, amount, user);
        USDC.approve(address(GIVER), 0);
        // Charge the reserve only for what Aave actually took.
        repaid = balBefore - USDC.balanceOf(address(this));
        if (repaid > amount) revert TransferFailed();
        g.reserve = uint128(uint256(g.reserve) - repaid);
        g.lastProtect = uint64(block.timestamp);
        totalRepaid += repaid;
        protectCount += 1;

        if (drift != 0) {
            (, address pool) = weekendDrift(user);
            emit DriftProtect(user, pool, drift, target);
        }

        (,, uint256 healthAfter,,,,) = SPOKE.getUserAccountData(user);
        emit Protected(user, msg.sender, repaid, healthBefore, healthAfter, weekend);

        // Bounty last, from what is left of this user's reserve only.
        if (msg.sender != user) {
            uint256 bounty = (repaid * BOUNTY_BPS) / 10_000;
            if (bounty > BOUNTY_CAP) bounty = BOUNTY_CAP;
            if (bounty > g.reserve) bounty = g.reserve;
            if (bounty > 0) {
                g.reserve = uint128(uint256(g.reserve) - bounty);
                totalBounties += bounty;
                if (!USDC.transfer(msg.sender, bounty)) revert TransferFailed();
                emit BountyPaid(user, msg.sender, bounty);
            }
        }
    }

    /// Keeper helper: should protect(user) run right now, and what would the caller earn?
    function check(address user) external view returns (bool needed, uint256 health, uint256 trigger, uint256 amount) {
        if (guards[user].trigger == 0) return (false, 0, 0, 0);
        uint256 target;
        (trigger, target,,) = _active(user);
        (amount, health) = _repayNeeded(user, target);
        needed = health < trigger && amount > 0 && SPOKE.isPositionManager(user, address(GIVER));
    }

    function bountyFor(uint256 repaid) external pure returns (uint256 bounty) {
        bounty = (repaid * BOUNTY_BPS) / 10_000;
        if (bounty > BOUNTY_CAP) bounty = BOUNTY_CAP;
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
