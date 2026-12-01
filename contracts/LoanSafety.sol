// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title LoanSafety
 * @notice Read-only safety score for stock-backed USDC loans on Aave V4 (Base, "Coinbase Stocks" Spoke).
 *
 * Any app, wallet or agent can ask one question: "how far can this person's stocks fall before the loan
 * is liquidated, with and without their Loan Guard reserve?" The answer is a drop buffer in basis points
 * (2500 = stocks can fall 25%), plus whether the US market is closed (prices frozen, so the next open can
 * gap) and a plain grade.
 *
 * It holds no money, has no owner, stores nothing and cannot change anything. It only reads Aave V4 and
 * LoanGuard.
 *
 * Math: Aave health = (collateral value x collateral factor) / debt. Liquidation starts under 1.00, so
 * collateral can lose (1 - 1/health) of its value first.
 *
 * With the guard we are deliberately strict, because a price gap at the open can jump past every trigger:
 * the guard only helps a gap if it acts BEFORE it, i.e. when health is already under the trigger that applies
 * right now (the stricter weekend one while the market is closed). Then it repays up to the user's target,
 * limited by the reserve (and 99% of debt, the most Aave's Giver accepts). Otherwise the buffer is the same
 * as without the guard. A reserve under 1 USDC doesn't count: the keeper list ignores it.
 */

interface ISpokeView {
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
    function isPositionManager(address user, address manager) external view returns (bool);
}

interface ILoanGuardView {
    function guards(address user)
        external
        view
        returns (uint128 reserve, uint64 trigger, uint64 target, uint64 weekendTrigger, uint64 lastProtect);
    function isWeekendWindow(uint256 ts) external pure returns (bool);
    function activeTrigger(address user) external view returns (uint256 trigger, bool weekend);
}

contract LoanSafety {
    ISpokeView public constant SPOKE = ISpokeView(0x17905Db0e4A3514467539956c084180616AE7B8D);
    ILoanGuardView public constant GUARD = ILoanGuardView(0xF04B9E6ec8DF41C9445a658b7b69A08E91F19164);
    address public constant GIVER = 0x9E81c2fDE4E34CAB3AB1667ca3c932dBAED95F08;

    uint256 private constant WAD = 1e18;
    uint256 private constant RAY = 1e27;
    /// Account values are USD scaled by 1e26; USDC has 6 decimals.
    uint256 private constant USDC_TO_VALUE = 1e20;
    /// Same as LoanGuard.MIN_RESERVE: smaller reserves never reach the keeper list.
    uint256 private constant MIN_RESERVE = 1e6;

    /// Grades: NO_LOAN, SAFE (buffer >= 25%), WATCH (>= 12%), AT_RISK (under 12%).
    uint8 public constant NO_LOAN = 0;
    uint8 public constant SAFE = 1;
    uint8 public constant WATCH = 2;
    uint8 public constant AT_RISK = 3;
    uint256 public constant SAFE_BPS = 2500;
    uint256 public constant WATCH_BPS = 1200;

    struct Score {
        uint8 grade; // graded on the buffer with the guard if it is armed, else without
        bool marketClosed; // US market closed: prices are frozen and can gap at the next open
        bool guardArmed; // trigger set, Aave's Giver approved, reserve at least 1 USDC
        uint256 health; // Aave health now, 1e18 = 1.00 (max uint if no debt)
        uint256 healthWithGuard; // health once the guard has done what it would do right now (see Math above)
        uint256 dropBufferBps; // how far collateral can fall before liquidation, no guard
        uint256 dropBufferWithGuardBps; // same, after the guard reserve repays
        uint256 activeTrigger; // the guard trigger that applies right now (0 if off)
        uint256 reserveUsdc; // guard reserve, 6 decimals
        uint256 debtUsdc; // USDC debt, 6 decimals (rounded down)
    }

    function score(address user) public view returns (Score memory s) {
        (, uint256 avgCf, uint256 hf, uint256 collValue, uint256 debtRay,,) = SPOKE.getUserAccountData(user);
        s.marketClosed = GUARD.isWeekendWindow(block.timestamp);
        (uint128 reserve, uint64 trigger, uint64 target,,) = GUARD.guards(user);
        s.reserveUsdc = reserve;
        s.guardArmed = trigger > 0 && reserve >= MIN_RESERVE && SPOKE.isPositionManager(user, GIVER);
        if (trigger > 0) (s.activeTrigger,) = GUARD.activeTrigger(user);

        uint256 debtValue = debtRay / RAY; // USD * 1e26
        s.debtUsdc = debtValue / USDC_TO_VALUE;
        if (debtValue == 0) {
            s.health = type(uint256).max;
            s.healthWithGuard = type(uint256).max;
            s.dropBufferBps = 10_000;
            s.dropBufferWithGuardBps = 10_000;
            s.grade = NO_LOAN;
            return s;
        }
        s.health = hf;
        s.dropBufferBps = _buffer(hf);

        s.healthWithGuard = (s.guardArmed && hf < s.activeTrigger)
            ? _guardHealth(hf, (collValue * avgCf) / WAD, debtValue, reserve, target)
            : hf;
        s.dropBufferWithGuardBps = _buffer(s.healthWithGuard);
        s.grade = _grade(s.guardArmed ? s.dropBufferWithGuardBps : s.dropBufferBps);
    }

    /// Scores for many wallets in one call, for boards and agents.
    function scores(address[] calldata users) external view returns (Score[] memory out) {
        out = new Score[](users.length);
        for (uint256 i; i < users.length; ++i) out[i] = score(users[i]);
    }

    /// Health after the guard repays from `reserve` (USDC, 6 decimals), capped at 99% of debt and at `target`.
    /// `weighted` and `debtValue` are USD scaled by 1e26.
    function _guardHealth(uint256 hf, uint256 weighted, uint256 debtValue, uint256 reserve, uint256 target)
        private
        pure
        returns (uint256 h)
    {
        uint256 repay = reserve * USDC_TO_VALUE;
        if (repay > (debtValue * 99) / 100) repay = (debtValue * 99) / 100;
        h = (weighted * WAD) / (debtValue - repay);
        if (h > target) h = target; // the guard stops at the user's target
        if (h < hf) h = hf;
    }

    function _grade(uint256 bufferBps) private pure returns (uint8) {
        return bufferBps >= SAFE_BPS ? SAFE : bufferBps >= WATCH_BPS ? WATCH : AT_RISK;
    }

    /// Share of collateral value that can be lost before health reaches 1.00, in basis points.
    function _buffer(uint256 health) private pure returns (uint256) {
        if (health <= WAD) return 0;
        return 10_000 - (10_000 * WAD) / health;
    }
}
