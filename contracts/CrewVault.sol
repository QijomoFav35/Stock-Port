// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title CrewVault
 * @notice A crew's stock vault on Base, open in one tx with no multisig needed. Point your coin's fee rewards
 *         (Clanker, Bankr, Zora, anything that pays USDC or WETH) at this address. Anyone can then press "invest":
 *         the fees first pay down the crew's loan, and the rest buys the crew's stock basket and supplies it on Aave,
 *         where it keeps earning. When the crew needs cash it borrows USDC against the basket instead of selling it.
 *
 * Starter mode, then Safe mode:
 *  - A vault opens controlled by the crew creator's wallet, with tighter limits: health must stay at 2.00 or more
 *    (2.50 while US markets are closed) and the loan can't pass 1,000 USDC.
 *  - The controller can upgrade once, for good, to the crew's Safe multisig. Then the usual limits apply: health at
 *    1.60 or more (2.00 while closed) and no loan cap. There is no way back to a single wallet.
 *
 * Who can do what:
 *  - Anyone: invest() (repay the loan, then buy the basket at a price within 2% of Chainlink), harvestWeth()
 *    (swap WETH fees to USDC within 2% of Chainlink ETH/USD), claimFees() (pull this vault's fees from a launchpad
 *    fee locker, like Clanker's, into the vault), supplyIdle(), repay() with their own USDC, and claimMerkl().
 *  - The controller: borrow USDC to any address, withdraw basket stock, sweep tokens that are not part of the
 *    vault (like the crew's own coin), and upgrade to a Safe.
 *  - Nobody else. No owner, no admin key, no upgrade path for the code. The basket never changes.
 */

interface IFeeLocker {
    function claim(address feeOwner, address token) external;
}

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}

interface IFeed {
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80);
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

interface ISpoke {
    function supply(uint256 reserveId, uint256 amount, address onBehalfOf) external;
    function withdraw(uint256 reserveId, uint256 amount, address onBehalfOf) external;
    function borrow(uint256 reserveId, uint256 amount, address onBehalfOf) external;
    function repay(uint256 reserveId, uint256 amount, address onBehalfOf) external;
    function setUsingAsCollateral(uint256 reserveId, bool usingAsCollateral, address onBehalfOf) external;
    function getUserAccountData(address user)
        external
        view
        returns (uint256, uint256, uint256 healthFactor, uint256, uint256, uint256, uint256);
    function getUserTotalDebt(uint256 reserveId, address user) external view returns (uint256);
    function getUserSuppliedAssets(uint256 reserveId, address user) external view returns (uint256);
}

interface IMerklDistributor {
    function claim(address[] calldata users, address[] calldata tokens, uint256[] calldata amounts, bytes32[][] calldata proofs)
        external;
}

contract CrewVault {
    IERC20 public constant USDC = IERC20(0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913);
    IERC20 public constant WETH = IERC20(0x4200000000000000000000000000000000000006);
    IFeed public constant ETH_USD = IFeed(0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70);
    ISlipstreamRouter public constant ROUTER = ISlipstreamRouter(0x9Ee35Bf1bd69a03c6F0393582030fCe8Bb93D418);
    ISpoke public constant SPOKE = ISpoke(0x17905Db0e4A3514467539956c084180616AE7B8D);
    IMerklDistributor public constant MERKL = IMerklDistributor(0x3Ef3D8bA38EBe18DB133cEc108f4D14CE00Dd9Ae);
    uint256 public constant USDC_RESERVE_ID = 7;
    int24 public constant WETH_TICK_SPACING = 50; // the deepest WETH/USDC pool on the router's factory

    uint256 public constant SLIPPAGE_BPS = 200;
    uint256 public constant MIN_INVEST = 5e6; // 5 USDC, so nobody can grind the basket with dust trades
    uint256 public constant MIN_HEALTH = 1.6e18;
    uint256 public constant CLOSED_MIN_HEALTH = 2e18;
    uint256 public constant STARTER_MIN_HEALTH = 2e18;
    uint256 public constant STARTER_CLOSED_MIN_HEALTH = 2.5e18;
    uint256 public constant STARTER_MAX_DEBT = 1_000e6;
    uint256 public constant MAX_STOCK_FEED_AGE = 4 days; // stock feeds hold over weekends and holidays
    uint256 public constant MAX_ETH_FEED_AGE = 2 hours;

    struct Leg {
        address token;
        address feed;
        uint8 decimals;
        uint8 feedDecimals;
        int24 tickSpacing;
        uint16 weightBps;
        uint32 reserveId;
    }

    bytes32 public immutable crewId;
    /// Who may borrow, withdraw and sweep: the crew creator in starter mode, the crew Safe after upgradeToSafe().
    address public controller;
    bool public isSafe;
    Leg[] private legs;
    mapping(address => bool) public inBasket;
    mapping(uint256 => bool) private collateralOn;
    bool private locked;

    event Repaid(address indexed by, uint256 amount, uint256 debtLeft);
    event Bought(address indexed stock, uint256 usdcIn, uint256 stockOut, uint256 minOut);
    event Supplied(address indexed stock, uint256 amount);
    event Harvested(uint256 wethIn, uint256 usdcOut);
    event Borrowed(address indexed to, uint256 amount, uint256 healthAfter);
    event Withdrawn(address indexed stock, address indexed to, uint256 amount, uint256 healthAfter);
    event Swept(address indexed token, address indexed to, uint256 amount);
    event UpgradedToSafe(address indexed from, address indexed safe);
    event FeesClaimed(address indexed locker, address indexed token, uint256 received);

    error NotController();
    error NotASafe();
    error StarterCap();
    error BadBasket();
    error MarketClosed();
    error StaleFeed();
    error TooSmall();
    error Insufficient();
    error HealthTooLow(uint256 healthAfter, uint256 floor);
    error NotAllowed();
    error TransferFailed();
    error Reentrancy();

    modifier nonReentrant() {
        if (locked) revert Reentrancy();
        locked = true;
        _;
        locked = false;
    }

    modifier onlyController() {
        if (msg.sender != controller) revert NotController();
        _;
    }

    constructor(bytes32 crewId_, address controller_, Leg[] memory legs_) {
        if (controller_ == address(0) || legs_.length == 0 || legs_.length > 8) revert BadBasket();
        uint256 total;
        for (uint256 i; i < legs_.length; i++) {
            Leg memory l = legs_[i];
            if (l.token == address(0) || l.feed == address(0) || l.weightBps == 0 || inBasket[l.token]) revert BadBasket();
            inBasket[l.token] = true;
            total += l.weightBps;
            legs.push(l);
        }
        if (total != 10_000) revert BadBasket();
        crewId = crewId_;
        controller = controller_;
    }

    // ---------------------------------------------------------------- anyone

    /// Fees pay down the loan first. What is left buys the basket by weight and goes to Aave as collateral.
    /// Buying waits for US market hours (stock prices are frozen otherwise); repaying never waits.
    function invest() external nonReentrant {
        uint256 cash = USDC.balanceOf(address(this));
        uint256 debt = SPOKE.getUserTotalDebt(USDC_RESERVE_ID, address(this));
        bool repaid;
        if (debt > 0 && cash > 0) {
            uint256 pay = cash < debt ? cash : debt;
            _repay(pay);
            emit Repaid(msg.sender, pay, debt - pay);
            cash = USDC.balanceOf(address(this));
            repaid = true;
        }
        if (cash < MIN_INVEST) {
            if (repaid) return;
            revert TooSmall();
        }
        if (isMarketClosed(block.timestamp)) {
            if (repaid) return; // the rest waits for market hours
            revert MarketClosed();
        }
        uint256 left = cash;
        for (uint256 i; i < legs.length; i++) {
            Leg memory l = legs[i];
            uint256 amount = i == legs.length - 1 ? left : (cash * l.weightBps) / 10_000;
            left -= amount;
            if (amount == 0) continue;
            uint256 got = _buy(l, amount);
            _supply(l, got);
        }
    }

    /// Swap every WETH fee in the treasury to USDC, priced against Chainlink ETH/USD.
    function harvestWeth() external nonReentrant {
        uint256 amount = WETH.balanceOf(address(this));
        if (amount == 0) revert TooSmall();
        (, int256 answer,, uint256 updatedAt,) = ETH_USD.latestRoundData();
        if (answer <= 0 || block.timestamp - updatedAt > MAX_ETH_FEED_AGE) revert StaleFeed();
        // WETH 18 decimals, feed 8, USDC 6: usdc = weth * price / 1e20.
        uint256 minOut = ((amount * uint256(answer)) / 1e20) * (10_000 - SLIPPAGE_BPS) / 10_000;
        uint256 got = _swap(address(WETH), address(USDC), WETH_TICK_SPACING, amount, minOut);
        emit Harvested(amount, got);
    }

    /// Put any basket stock sitting in the treasury (sent by someone, or a reward) to work on Aave.
    function supplyIdle(address stock) external nonReentrant {
        if (!inBasket[stock]) revert NotAllowed();
        uint256 amount = IERC20(stock).balanceOf(address(this));
        if (amount == 0) revert TooSmall();
        for (uint256 i; i < legs.length; i++) {
            if (legs[i].token == stock) _supply(legs[i], amount);
        }
    }

    /// Anyone can pay down the crew's loan with their own USDC.
    function repay(uint256 amount) external nonReentrant {
        uint256 debt = SPOKE.getUserTotalDebt(USDC_RESERVE_ID, address(this));
        if (amount > debt) amount = debt;
        if (amount == 0) revert TooSmall();
        uint256 before = USDC.balanceOf(address(this));
        if (!USDC.transferFrom(msg.sender, address(this), amount)) revert TransferFailed();
        if (USDC.balanceOf(address(this)) - before != amount) revert TransferFailed();
        _repay(amount);
        emit Repaid(msg.sender, amount, debt - amount);
    }

    /// Claim the treasury's Aave rewards from Merkl. Rewards always land here; USDC ones get invested next time.
    function claimMerkl(address[] calldata tokens, uint256[] calldata amounts, bytes32[][] calldata proofs) external nonReentrant {
        address[] memory users = new address[](tokens.length);
        for (uint256 i; i < tokens.length; i++) users[i] = address(this);
        MERKL.claim(users, tokens, amounts, proofs);
    }

    /// Pull this vault's launchpad fees (for example Clanker's fee locker) into the vault. Anyone can press it.
    /// The vault gives the locker nothing and holds no open approvals, so a wrong locker can't take anything.
    function claimFees(address locker, address token) external nonReentrant {
        uint256 before = IERC20(token).balanceOf(address(this));
        IFeeLocker(locker).claim(address(this), token);
        emit FeesClaimed(locker, token, IERC20(token).balanceOf(address(this)) - before);
    }

    // ---------------------------------------------------------------- controller

    /// One way, for good: hand control to the crew's Safe multisig and lift the starter limits.
    function upgradeToSafe(address safe) external onlyController {
        if (isSafe || safe.code.length == 0) revert NotASafe();
        if (ISafe(safe).getThreshold() == 0 || ISafe(safe).getOwners().length == 0) revert NotASafe();
        emit UpgradedToSafe(controller, safe);
        controller = safe;
        isSafe = true;
    }

    /// Borrow USDC against the basket and send it straight to `to`. Health must stay above the floor.
    function borrow(uint256 amount, address to) external onlyController nonReentrant {
        if (amount == 0 || to == address(0)) revert TooSmall();
        uint256 before = USDC.balanceOf(address(this));
        SPOKE.borrow(USDC_RESERVE_ID, amount, address(this));
        if (USDC.balanceOf(address(this)) - before != amount) revert Insufficient();
        if (!isSafe && SPOKE.getUserTotalDebt(USDC_RESERVE_ID, address(this)) > STARTER_MAX_DEBT) revert StarterCap();
        uint256 health = _checkHealth();
        if (!USDC.transfer(to, amount)) revert TransferFailed();
        emit Borrowed(to, amount, health);
    }

    /// Take basket stock out of Aave and send it to `to`. Health must stay above the floor.
    function withdrawStock(address stock, uint256 amount, address to) external onlyController nonReentrant {
        if (!inBasket[stock] || amount == 0 || to == address(0)) revert NotAllowed();
        uint256 reserveId;
        for (uint256 i; i < legs.length; i++) {
            if (legs[i].token == stock) reserveId = legs[i].reserveId;
        }
        uint256 before = IERC20(stock).balanceOf(address(this));
        SPOKE.withdraw(reserveId, amount, address(this));
        uint256 got = IERC20(stock).balanceOf(address(this)) - before;
        if (got == 0) revert Insufficient();
        uint256 health = _checkHealth();
        if (!IERC20(stock).transfer(to, got)) revert TransferFailed();
        emit Withdrawn(stock, to, got, health);
    }

    /// Send out tokens that are not part of the treasury, like the crew's own coin from fee rewards.
    function sweep(address token, address to) external onlyController nonReentrant {
        if (token == address(USDC) || token == address(WETH) || inBasket[token] || to == address(0)) revert NotAllowed();
        uint256 amount = IERC20(token).balanceOf(address(this));
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(IERC20.transfer.selector, to, amount));
        if (!ok || (data.length > 0 && !abi.decode(data, (bool)))) revert TransferFailed();
        emit Swept(token, to, amount);
    }

    // ---------------------------------------------------------------- views

    function basket() external view returns (Leg[] memory) {
        return legs;
    }

    /// Per leg: stock supplied on Aave. Plus USDC debt, health (1e18 = 1.00) and idle USDC/WETH.
    function position()
        external
        view
        returns (uint256[] memory supplied, uint256 debt, uint256 health, uint256 idleUsdc, uint256 idleWeth)
    {
        supplied = new uint256[](legs.length);
        for (uint256 i; i < legs.length; i++) {
            supplied[i] = SPOKE.getUserSuppliedAssets(legs[i].reserveId, address(this));
        }
        debt = SPOKE.getUserTotalDebt(USDC_RESERVE_ID, address(this));
        (,, health,,,,) = SPOKE.getUserAccountData(address(this));
        idleUsdc = USDC.balanceOf(address(this));
        idleWeth = WETH.balanceOf(address(this));
    }

    /// Lowest health a borrow or withdraw may leave right now.
    function healthFloor() public view returns (uint256) {
        bool closed = isMarketClosed(block.timestamp);
        if (!isSafe) return closed ? STARTER_CLOSED_MIN_HEALTH : STARTER_MIN_HEALTH;
        return closed ? CLOSED_MIN_HEALTH : MIN_HEALTH;
    }

    /// Same window as LoanGuard: Friday 20:00 UTC to Monday 01:00 UTC, plus NYSE holidays through 2027.
    function isMarketClosed(uint256 ts) public pure returns (bool) {
        uint256 dayNum = ts / 1 days;
        uint256 day = (dayNum + 4) % 7;
        uint256 hour = (ts % 1 days) / 1 hours;
        if ((day == 5 && hour >= 20) || day == 6 || day == 0 || (day == 1 && hour < 1)) return true;
        return _holiday(dayNum) || (hour < 1 && _holiday(dayNum - 1));
    }

    // ---------------------------------------------------------------- internals

    function _holiday(uint256 d) private pure returns (bool) {
        return d == 20783 || d == 20812 || d == 20819 || d == 20836 || d == 20864 || d == 20903 || d == 20969
            || d == 20987 || d == 21004 || d == 21067 || d == 21147 || d == 21176;
    }

    function _buy(Leg memory l, uint256 usdcIn) private returns (uint256) {
        (, int256 answer,, uint256 updatedAt,) = IFeed(l.feed).latestRoundData();
        if (answer <= 0 || block.timestamp - updatedAt > MAX_STOCK_FEED_AGE) revert StaleFeed();
        uint256 expected = (usdcIn * 10 ** (uint256(l.decimals) + l.feedDecimals)) / (uint256(answer) * 1e6);
        uint256 minOut = (expected * (10_000 - SLIPPAGE_BPS)) / 10_000;
        uint256 got = _swap(address(USDC), l.token, l.tickSpacing, usdcIn, minOut);
        emit Bought(l.token, usdcIn, got, minOut);
        return got;
    }

    function _swap(address tokenIn, address tokenOut, int24 tickSpacing, uint256 amountIn, uint256 minOut)
        private
        returns (uint256 got)
    {
        if (minOut == 0) revert TooSmall();
        uint256 before = IERC20(tokenOut).balanceOf(address(this));
        if (!IERC20(tokenIn).approve(address(ROUTER), amountIn)) revert TransferFailed();
        ROUTER.exactInputSingle(
            ISlipstreamRouter.ExactInputSingleParams({
                tokenIn: tokenIn,
                tokenOut: tokenOut,
                tickSpacing: tickSpacing,
                recipient: address(this),
                deadline: block.timestamp,
                amountIn: amountIn,
                amountOutMinimum: minOut,
                sqrtPriceLimitX96: 0
            })
        );
        IERC20(tokenIn).approve(address(ROUTER), 0);
        got = IERC20(tokenOut).balanceOf(address(this)) - before;
        if (got < minOut) revert Insufficient();
    }

    function _supply(Leg memory l, uint256 amount) private {
        if (!IERC20(l.token).approve(address(SPOKE), amount)) revert TransferFailed();
        SPOKE.supply(l.reserveId, amount, address(this));
        IERC20(l.token).approve(address(SPOKE), 0);
        if (!collateralOn[l.reserveId]) {
            collateralOn[l.reserveId] = true;
            SPOKE.setUsingAsCollateral(l.reserveId, true, address(this));
        }
        emit Supplied(l.token, amount);
    }

    function _repay(uint256 amount) private {
        if (!USDC.approve(address(SPOKE), amount)) revert TransferFailed();
        SPOKE.repay(USDC_RESERVE_ID, amount, address(this));
        USDC.approve(address(SPOKE), 0);
    }

    function _checkHealth() private view returns (uint256 health) {
        (,, health,,,,) = SPOKE.getUserAccountData(address(this));
        uint256 floor = healthFloor();
        if (health < floor) revert HealthTooLow(health, floor);
    }
}

interface ICrews {
    function crew(bytes32 id)
        external
        view
        returns (string memory slug, string memory basket, address creator, uint32 members, uint64 createdAt);
}

interface ISafe {
    function getThreshold() external view returns (uint256);
    function getOwners() external view returns (address[] memory);
}

interface IClFactory {
    function getPool(address tokenA, address tokenB, int24 tickSpacing) external view returns (address);
}

interface IDecimals {
    function decimals() external view returns (uint8);
}

/**
 * @title CrewVaultFactory
 * @notice Opens one vault per crew, in one tx, controlled by the crew creator (from the Crews registry) until they
 *         upgrade it to a Safe. NAV feeds and Aave reserve ids are pinned here; each stock trades through the deepest
 *         USDC pool of the router's own factory, picked onchain at creation.
 */
contract CrewVaultFactory {
    ICrews public constant CREWS = ICrews(0xD321f682c743dEC488361866273f3e42f37Cd80c);
    IClFactory public constant CL_FACTORY = IClFactory(0x9CB220581b91b0C83223012FE69688b92aD07a76);
    address public constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    uint256 public constant MIN_POOL_USDC = 1_000e6;

    mapping(bytes32 => address) public vaultOf;
    address[] public vaults;

    event VaultCreated(bytes32 indexed crewId, address indexed vault, address indexed controller, address[] stocks, uint16[] weightsBps);

    error NotCreator();
    error AlreadyOpen();
    error BadBasket();
    error NoPool();

    function create(bytes32 crewId, address[] calldata stocks, uint16[] calldata weightsBps) external returns (address vault) {
        (,, address creator,,) = CREWS.crew(crewId);
        if (creator == address(0) || creator != msg.sender) revert NotCreator();
        if (vaultOf[crewId] != address(0)) revert AlreadyOpen();
        if (stocks.length == 0 || stocks.length != weightsBps.length) revert BadBasket();

        CrewVault.Leg[] memory legs = new CrewVault.Leg[](stocks.length);
        for (uint256 i; i < stocks.length; i++) {
            (uint32 reserveId, address feed) = stockInfo(stocks[i]);
            if (feed == address(0)) revert BadBasket();
            legs[i] = CrewVault.Leg(
                stocks[i],
                feed,
                IDecimals(stocks[i]).decimals(),
                IDecimals(feed).decimals(),
                deepestSpacing(stocks[i]),
                weightsBps[i],
                reserveId
            );
        }
        vault = address(new CrewVault(crewId, msg.sender, legs));
        vaultOf[crewId] = vault;
        vaults.push(vault);
        emit VaultCreated(crewId, vault, msg.sender, stocks, weightsBps);
    }

    function vaultCount() external view returns (uint256) {
        return vaults.length;
    }

    /// Tick spacing of the stock's USDC pool holding the most USDC (at least 1,000) on the router's factory.
    function deepestSpacing(address stock) public view returns (int24 best) {
        int24[6] memory spacings = [int24(1), 10, 50, 100, 200, 2000];
        uint256 most;
        for (uint256 i; i < spacings.length; i++) {
            address pool = CL_FACTORY.getPool(stock, USDC, spacings[i]);
            if (pool == address(0)) continue;
            uint256 bal = IERC20(USDC).balanceOf(pool);
            if (bal > most) (most, best) = (bal, spacings[i]);
        }
        if (most < MIN_POOL_USDC) revert NoPool();
    }

    /// Aave V4 reserve id on the Equities spoke and Chainlink NAV feed for each stock that can back a loan.
    function stockInfo(address stock) public pure returns (uint32 reserveId, address feed) {
        if (stock == 0xb200000000000000000000C2e324d24d7eEcd1fb) return (0, 0x787f13dEa48Db0897CbCDD985de77809D837F988); // AAPLc
        if (stock == 0xb200000000000000000000d9192b6B456483C2E8) return (1, 0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295); // AMZNc
        if (stock == 0xb2000000000000000000002D0BA3164cc74f58B7) return (2, 0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2); // GOOGLc
        if (stock == 0xb2000000000000000000008bC8786B856E61707C) return (3, 0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D); // METAc
        if (stock == 0xB200000000000000000000Ab99cFa739E253872B) return (4, 0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c); // MSFTc
        if (stock == 0xb20000000000000000000078ee7ce2fE4908108C) return (5, 0x04689a41629776563E6822F76f2e57D148d28513); // NVDAc
        if (stock == 0xb2000000000000000000001e800a7f5189430cD0) return (6, 0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4); // TSLAc
        if (stock == 0xb2000000000000000000007b9fcbd005511aCBd5) return (8, 0x6A634B235903C4ad6376892180d6fF8612e3Fa68); // SPCXc
        return (type(uint32).max, address(0));
    }
}
