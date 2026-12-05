// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

interface IFeed {
    function getRoundData(uint80 roundId) external view returns (uint80, int256, uint256, uint256, uint80);
}

/**
 * Gap Pools: call the gap. Before the US market opens, people put USDC on whether a tokenized stock
 * opens ABOVE or BELOW its last close. Prices come from the Coinbase Chainlink NAV feed for that stock.
 * Winners split the whole pool pro rata; the protocol keeps a fee (max 5%, fixed per round when it opens).
 * The app offers "Claim as stock": the winnings buy that tokenized stock in the same wallet bundle.
 *
 * - Parimutuel: the contract never takes a side, so it can't lose money and owes nothing beyond the pool.
 * - Reference price = the last feed round at or before lockTime (the close the market saw).
 *   Result price = the first feed round at or after openTime. Anyone can settle by naming those two
 *   rounds; the contract checks they really are the last-before-lock and first-after-open rounds.
 * - Void (everyone gets their stake back, no fee): the price didn't move, one side is empty, the feed
 *   was stale, or nobody could settle within 2 days of the open.
 * - The owner can list stocks, open rounds and set the fee. The owner can't move, freeze or redirect
 *   anyone's USDC. Not upgradeable.
 */
contract GapPools {
    enum State {
        None,
        Open,
        Settled,
        Void
    }

    struct Round {
        address stock;
        address feed;
        uint64 lockTime; // betting closes (before the open)
        uint64 openTime; // US market open the result is read from
        uint16 feeBps;
        State state;
        bool upWon;
        uint128 upPool;
        uint128 downPool;
        int256 refPrice;
        int256 resultPrice;
    }

    uint256 public constant MIN_BET = 1e6; // 1 USDC
    uint256 public constant MAX_PER_WALLET = 1_000e6; // per round, keeps it a game
    uint16 public constant MAX_FEE_BPS = 500;
    uint256 public constant MAX_GAP = 4 days; // lock to open (covers a long weekend)
    uint256 public constant MAX_REF_AGE = 4 days; // reference price older than this = stale feed
    uint256 public constant MAX_RESULT_DELAY = 12 hours; // first price after the open must come this soon
    uint256 public constant SETTLE_WINDOW = 2 days; // after this, anyone can void

    IERC20 public immutable usdc;
    address public owner;
    address public opener; // may open rounds (the site's keeper); the owner always can
    address public feeRecipient;
    uint16 public feeBps;

    mapping(address => address) public feedOf; // stock => Chainlink NAV feed
    Round[] private rounds;
    mapping(uint256 => mapping(address => uint256)) public upStake;
    mapping(uint256 => mapping(address => uint256)) public downStake;
    mapping(uint256 => mapping(address => bool)) public claimed;

    event Listed(address indexed stock, address feed);
    event RoundOpened(uint256 indexed id, address indexed stock, uint64 lockTime, uint64 openTime, uint16 feeBps);
    event Bet(uint256 indexed id, address indexed user, bool up, uint256 amount);
    event Settled(uint256 indexed id, bool upWon, int256 refPrice, int256 resultPrice, uint256 fee);
    event Voided(uint256 indexed id, string reason);
    event Claimed(uint256 indexed id, address indexed user, uint256 amount);

    error NotOwner();
    error NotOpener();
    error NotListed();
    error BadTimes();
    error BadFee();
    error Closed();
    error TooSmall();
    error OverLimit();
    error NotOpen();
    error TooSoon();
    error BadRounds();
    error NothingToClaim();
    error TransferFailed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    /// Owner is passed in (not msg.sender) because deploys go through the CREATE2 proxy.
    constructor(
        address usdc_,
        address owner_,
        address opener_,
        address feeRecipient_,
        uint16 feeBps_,
        address[] memory stocks,
        address[] memory feeds
    ) {
        if (feeBps_ > MAX_FEE_BPS || feeRecipient_ == address(0) || owner_ == address(0)) revert BadFee();
        if (stocks.length != feeds.length) revert NotListed();
        usdc = IERC20(usdc_);
        owner = owner_;
        opener = opener_;
        feeRecipient = feeRecipient_;
        feeBps = feeBps_;
        for (uint256 i = 0; i < stocks.length; i++) {
            feedOf[stocks[i]] = feeds[i];
            emit Listed(stocks[i], feeds[i]);
        }
    }

    // ---------- admin (no access to user funds) ----------

    function list(address stock, address feed) external onlyOwner {
        feedOf[stock] = feed;
        emit Listed(stock, feed);
    }

    function setFee(uint16 bps, address recipient) external onlyOwner {
        if (bps > MAX_FEE_BPS || recipient == address(0)) revert BadFee();
        feeBps = bps;
        feeRecipient = recipient;
    }

    function setOpener(address a) external onlyOwner {
        opener = a;
    }

    function transferOwnership(address a) external onlyOwner {
        owner = a;
    }

    /// Open a round for `stock`: bets until lockTime, result read at openTime.
    function openRound(address stock, uint64 lockTime, uint64 openTime) external returns (uint256 id) {
        if (msg.sender != opener && msg.sender != owner) revert NotOpener();
        address feed = feedOf[stock];
        if (feed == address(0)) revert NotListed();
        if (lockTime <= block.timestamp || openTime <= lockTime || openTime - lockTime > MAX_GAP) revert BadTimes();
        id = rounds.length;
        rounds.push(
            Round({
                stock: stock,
                feed: feed,
                lockTime: lockTime,
                openTime: openTime,
                feeBps: feeBps,
                state: State.Open,
                upWon: false,
                upPool: 0,
                downPool: 0,
                refPrice: 0,
                resultPrice: 0
            })
        );
        emit RoundOpened(id, stock, lockTime, openTime, feeBps);
    }

    // ---------- play ----------

    function bet(uint256 id, bool up, uint256 amount) external {
        Round storage r = rounds[id];
        if (r.state != State.Open || block.timestamp >= r.lockTime) revert Closed();
        if (amount < MIN_BET) revert TooSmall();
        uint256 mine = upStake[id][msg.sender] + downStake[id][msg.sender] + amount;
        if (mine > MAX_PER_WALLET) revert OverLimit();
        if (up) {
            upStake[id][msg.sender] += amount;
            r.upPool += uint128(amount);
        } else {
            downStake[id][msg.sender] += amount;
            r.downPool += uint128(amount);
        }
        if (!usdc.transferFrom(msg.sender, address(this), amount)) revert TransferFailed();
        emit Bet(id, msg.sender, up, amount);
    }

    /**
     * Settle with the feed rounds around the lock and the open. Anyone can call it.
     * refRound: last round updated at or before lockTime. resultRound: first round updated at or after openTime.
     */
    function settle(uint256 id, uint80 refRound, uint80 resultRound) external {
        Round storage r = rounds[id];
        if (r.state != State.Open) revert NotOpen();
        if (block.timestamp < r.openTime) revert TooSoon();
        if (r.upPool == 0 || r.downPool == 0) {
            _void(id, "one side empty");
            return;
        }

        IFeed f = IFeed(r.feed);
        // Same Chainlink phase (top 16 bits of the proxy round id), result after ref.
        if (refRound >> 64 != resultRound >> 64 || resultRound <= refRound) revert BadRounds();
        (, int256 refP, , uint256 refAt, ) = f.getRoundData(refRound);
        (, , , uint256 afterRefAt, ) = f.getRoundData(refRound + 1);
        (, int256 resP, , uint256 resAt, ) = f.getRoundData(resultRound);
        (, , , uint256 beforeResAt, ) = f.getRoundData(resultRound - 1);
        if (refAt == 0 || refAt > r.lockTime || afterRefAt <= r.lockTime) revert BadRounds();
        if (resAt < r.openTime || beforeResAt >= r.openTime) revert BadRounds();

        if (r.lockTime - refAt > MAX_REF_AGE) {
            _void(id, "stale reference price");
            return;
        }
        if (resAt - r.openTime > MAX_RESULT_DELAY) {
            _void(id, "late result price");
            return;
        }
        if (refP <= 0 || resP <= 0 || refP == resP) {
            _void(id, "no move");
            return;
        }

        bool upWon = resP > refP;
        r.state = State.Settled;
        r.upWon = upWon;
        r.refPrice = refP;
        r.resultPrice = resP;
        uint256 fee = ((uint256(r.upPool) + r.downPool) * r.feeBps) / 10_000;
        if (fee > 0 && !usdc.transfer(feeRecipient, fee)) revert TransferFailed();
        emit Settled(id, upWon, refP, resP, fee);
    }

    /// Anyone can void a round nobody settled in time: everyone gets their stake back.
    function voidLate(uint256 id) external {
        Round storage r = rounds[id];
        if (r.state != State.Open) revert NotOpen();
        if (block.timestamp < uint256(r.openTime) + SETTLE_WINDOW) revert TooSoon();
        _void(id, "not settled in time");
    }

    /// Pays to msg.sender. The app can batch it with a stock buy (claim, approve, swap) in one confirm.
    function claim(uint256 id) external returns (uint256 amount) {
        amount = claimable(id, msg.sender);
        if (amount == 0) revert NothingToClaim();
        claimed[id][msg.sender] = true;
        if (!usdc.transfer(msg.sender, amount)) revert TransferFailed();
        emit Claimed(id, msg.sender, amount);
    }

    // ---------- views ----------

    function claimable(uint256 id, address user) public view returns (uint256) {
        Round storage r = rounds[id];
        if (claimed[id][user]) return 0;
        uint256 up = upStake[id][user];
        uint256 down = downStake[id][user];
        if (r.state == State.Void) return up + down;
        if (r.state != State.Settled) return 0;
        uint256 pool = uint256(r.upPool) + r.downPool;
        uint256 net = pool - (pool * r.feeBps) / 10_000;
        return r.upWon ? (up * net) / r.upPool : (down * net) / r.downPool;
    }

    function roundCount() external view returns (uint256) {
        return rounds.length;
    }

    function getRound(uint256 id) external view returns (Round memory) {
        return rounds[id];
    }

    function _void(uint256 id, string memory reason) private {
        rounds[id].state = State.Void;
        emit Voided(id, reason);
    }
}
