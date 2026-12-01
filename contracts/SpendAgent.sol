// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title SpendAgent
 * @notice Pay with your stocks without selling them. When your agent needs USDC (an x402 call, a fee, a bill),
 *         it borrows the exact amount against your tokenized stocks on Aave V4 and pays it straight to a payee
 *         you approved. Your stocks stay where they are.
 *
 * Two locks, both set by you:
 *  1. Aave's own lock. You give this contract a USDC borrow allowance on Aave's Taker position manager.
 *     It can never borrow more than that in total, whatever happens here. Set it to 0 on Aave to stop everything.
 *  2. Your rules here, readable by anyone:
 *     - agent: the one address that may spend for you (0 = nobody)
 *     - minHealth: Aave health must stay at or above this after every payment (never below 1.30,
 *       or 1.50 while the US market is closed and prices can gap at the open, and always at least
 *       0.05 above your Loan Guard trigger, so a payment can never be what makes the guard spend your reserve)
 *     - maxPerPay and dailyCap: USDC limits per payment and per UTC day (the day resets at 00:00 UTC)
 *     - payees: who may be paid. Your own wallet is always allowed.
 *
 * What the agent can do: call spend(user, payee, amount, memo). That borrows `amount` USDC for that user and
 * sends it to the payee in the same transaction. Nothing is held here between calls.
 * What it can't do: sell or move your stocks (there is no such function), withdraw collateral, touch your Loan
 * Guard reserve, pay anyone you didn't approve, go over your limits, or push your health under your floor.
 * Loan Guard keeps watching the loan as usual and repays from your own reserve if prices drop.
 * No owner, no admin key, no upgrade path. USDC sent to this contract directly (not through spend) can't be
 * recovered by anyone. The weekend and holiday window comes from LoanGuard, whose holiday list runs to the end
 * of 2027; after that, set minHealth to 1.50 or more to keep the stricter floor on holidays.
 */

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

interface ISpoke {
    function getUserAccountData(address user)
        external
        view
        returns (uint256, uint256, uint256 healthFactor, uint256, uint256, uint256, uint256);
    function isPositionManager(address user, address manager) external view returns (bool);
    function isPositionManagerActive(address manager) external view returns (bool);
}

interface ITaker {
    function borrowOnBehalfOf(address spoke, uint256 reserveId, uint256 amount, address onBehalfOf)
        external
        returns (uint256, uint256);
    function borrowAllowance(address spoke, uint256 reserveId, address owner, address spender)
        external
        view
        returns (uint256);
    function isSpokeRegistered(address spoke) external view returns (bool);
}

interface ILoanGuard {
    function isWeekendWindow(uint256 ts) external pure returns (bool);
    function activeTrigger(address user) external view returns (uint256 trigger, bool weekend);
}

contract SpendAgent {
    IERC20 public constant USDC = IERC20(0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913);
    ISpoke public constant SPOKE = ISpoke(0x17905Db0e4A3514467539956c084180616AE7B8D);
    ITaker public constant TAKER = ITaker(0x8481204E528735aF2F3391AD98f36E757A56D695);
    ILoanGuard public constant GUARD = ILoanGuard(0xF04B9E6ec8DF41C9445a658b7b69A08E91F19164);
    uint256 public constant USDC_RESERVE_ID = 7;

    uint256 public constant MIN_HEALTH = 1.3e18;
    uint256 public constant WEEKEND_MIN_HEALTH = 1.5e18;
    uint256 public constant MAX_PAYEES = 20;
    /// A payment must leave health at least this far above the user's active Loan Guard trigger.
    uint256 public constant GUARD_MARGIN = 0.05e18;

    struct Rules {
        address agent;
        bool on;
        uint64 minHealth; // 1e18 = 1.00
        uint64 maxPerPay; // USDC, 6 decimals
        uint64 dailyCap; // USDC, 6 decimals
        uint64 spentToday; // USDC, 6 decimals
        uint32 day; // UTC day of spentToday
    }

    mapping(address => Rules) public rules;
    mapping(address => mapping(address => bool)) public isPayee; // user => payee => allowed
    mapping(address => address[]) private payeeList;
    uint256 public payCount;
    bool private locked;

    event RulesSet(address indexed user, address indexed agent, bool on, uint256 minHealth, uint256 maxPerPay, uint256 dailyCap);
    event PayeeSet(address indexed user, address indexed payee, bool allowed);
    event Spent(
        address indexed user,
        address indexed agent,
        address indexed payee,
        uint256 amount,
        uint256 healthBefore,
        uint256 healthAfter,
        bytes32 memo
    );

    error BadRules();
    error Off();
    error NotAgent();
    error NotPayee();
    error OverLimit();
    error HealthTooLow(uint256 healthAfter, uint256 floor);
    error TooManyPayees();
    error TransferFailed();
    error Reentrancy();

    modifier nonReentrant() {
        if (locked) revert Reentrancy();
        locked = true;
        _;
        locked = false;
    }

    // ---------------------------------------------------------------- user actions

    /// Write your rules and pick your agent. on = false stops the agent at once.
    function setRules(address agent, bool on, uint64 minHealth, uint64 maxPerPay, uint64 dailyCap) external {
        if (minHealth < MIN_HEALTH || minHealth > 10e18 || maxPerPay == 0 || dailyCap < maxPerPay) revert BadRules();
        Rules storage r = rules[msg.sender];
        r.agent = agent;
        r.on = on;
        r.minHealth = minHealth;
        r.maxPerPay = maxPerPay;
        r.dailyCap = dailyCap;
        emit RulesSet(msg.sender, agent, on, minHealth, maxPerPay, dailyCap);
    }

    /// Stop the agent in one call. (To also cancel Aave's allowance, set it to 0 on Aave's Taker.)
    function stop() external {
        rules[msg.sender].on = false;
        emit RulesSet(msg.sender, rules[msg.sender].agent, false, rules[msg.sender].minHealth, rules[msg.sender].maxPerPay, rules[msg.sender].dailyCap);
    }

    /// Allow or remove a payee.
    function setPayee(address payee, bool allowed) external {
        if (payee == address(0) || payee == address(this)) revert BadRules();
        if (allowed == isPayee[msg.sender][payee]) return;
        isPayee[msg.sender][payee] = allowed;
        address[] storage list = payeeList[msg.sender];
        if (allowed) {
            if (list.length >= MAX_PAYEES) revert TooManyPayees();
            list.push(payee);
        } else {
            for (uint256 i; i < list.length; ++i) {
                if (list[i] == payee) {
                    list[i] = list[list.length - 1];
                    list.pop();
                    break;
                }
            }
        }
        emit PayeeSet(msg.sender, payee, allowed);
    }

    // ---------------------------------------------------------------- agent action

    /// Borrow exactly `amount` USDC against `user`'s stocks and pay it to `payee`, inside the user's rules.
    function spend(address user, address payee, uint256 amount, bytes32 memo) external nonReentrant returns (uint256 healthAfter) {
        Rules storage r = rules[user];
        if (!r.on) revert Off();
        if (msg.sender != r.agent) revert NotAgent();
        if (payee != user && !isPayee[user][payee]) revert NotPayee();
        if (amount == 0 || amount > r.maxPerPay) revert OverLimit();

        uint32 today = uint32(block.timestamp / 1 days);
        uint256 spent = r.day == today ? r.spentToday : 0;
        if (spent + amount > r.dailyCap) revert OverLimit();
        r.day = today;
        r.spentToday = uint64(spent + amount);

        (,, uint256 healthBefore,,,,) = SPOKE.getUserAccountData(user);
        uint256 balBefore = USDC.balanceOf(address(this));
        TAKER.borrowOnBehalfOf(address(SPOKE), USDC_RESERVE_ID, amount, user);
        uint256 got = USDC.balanceOf(address(this)) - balBefore;

        (,, healthAfter,,,,) = SPOKE.getUserAccountData(user);
        uint256 floor = minHealthNow(user);
        if (healthAfter < floor) revert HealthTooLow(healthAfter, floor);

        if (!USDC.transfer(payee, got)) revert TransferFailed();
        unchecked {
            ++payCount;
        }
        emit Spent(user, msg.sender, payee, got, healthBefore, healthAfter, memo);
    }

    // ---------------------------------------------------------------- views

    /// The health floor that applies right now: the user's own, but never under 1.30 (1.50 while the market is
    /// closed), and never within GUARD_MARGIN of the user's active Loan Guard trigger, so spending can't make the
    /// guard repay from its reserve.
    function minHealthNow(address user) public view returns (uint256 floor) {
        floor = GUARD.isWeekendWindow(block.timestamp) ? WEEKEND_MIN_HEALTH : MIN_HEALTH;
        uint256 own = rules[user].minHealth;
        if (own > floor) floor = own;
        try GUARD.activeTrigger(user) returns (uint256 trigger, bool) {
            if (trigger > 0 && trigger + GUARD_MARGIN > floor) floor = trigger + GUARD_MARGIN;
        } catch {
            // Loan Guard unreadable: keep the floor above the highest trigger LoanGuard allows.
            if (floor < 3e18 + GUARD_MARGIN) floor = 3e18 + GUARD_MARGIN;
        }
    }

    /// USDC the agent could still spend today under the rules and Aave's allowance (ignores the health check).
    function roomToday(address user) external view returns (uint256) {
        Rules storage r = rules[user];
        if (!r.on) return 0;
        uint256 spent = r.day == uint32(block.timestamp / 1 days) ? r.spentToday : 0;
        uint256 room = r.dailyCap > spent ? r.dailyCap - spent : 0;
        uint256 allowance = TAKER.borrowAllowance(address(SPOKE), USDC_RESERVE_ID, user, address(this));
        return room < allowance ? room : allowance;
    }

    /// Whether Aave lets this work for `user`: Taker active on the Spoke and registered for it, and the user
    /// allowed Taker as a position manager.
    function ready(address user) external view returns (bool takerActive, bool takerRegistered, bool userApproved, uint256 allowance) {
        takerActive = SPOKE.isPositionManagerActive(address(TAKER));
        takerRegistered = TAKER.isSpokeRegistered(address(SPOKE));
        userApproved = SPOKE.isPositionManager(user, address(TAKER));
        allowance = TAKER.borrowAllowance(address(SPOKE), USDC_RESERVE_ID, user, address(this));
    }

    function payees(address user) external view returns (address[] memory) {
        return payeeList[user];
    }
}
