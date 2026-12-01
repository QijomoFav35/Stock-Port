// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * Crews: a memecoin community starts a crew on Base, picks the stock basket its members hold,
 * and members join onchain. One crew per wallet at a time. No owner, no admin key, no fees, not upgradeable.
 *
 * The contract only records who is in which crew. It never holds or moves tokens.
 * The Stock Port crew leaderboard reads it and ranks crews by members who hold the basket with Loan Guard on.
 */
contract Crews {
    struct Crew {
        string slug; // 3 to 24 chars, a-z 0-9 and "-", also the crew's URL: stockport.pro/crews/<slug>
        string basket; // 1 to 24 chars, a-z 0-9 and "-", a Stock Port basket id
        address creator;
        uint32 members;
        uint64 createdAt;
    }

    uint256 public constant MAX_CREWS = 10_000;

    bytes32[] private crewIds;
    mapping(bytes32 => Crew) private crews;
    mapping(bytes32 => address[]) private memberList;
    mapping(address => bytes32) public crewOf;
    mapping(address => uint256) private memberIndex; // position in memberList + 1, 0 = not a member

    event CrewCreated(bytes32 indexed id, string slug, string basket, address indexed creator);
    event Joined(address indexed wallet, bytes32 indexed crew);
    event Left(address indexed wallet, bytes32 indexed crew);

    error BadSlug();
    error BadBasket();
    error CrewExists();
    error NoSuchCrew();
    error AlreadyInCrew();
    error NotInCrew();
    error TooManyCrews();

    function idOf(string calldata slug) public pure returns (bytes32) {
        return keccak256(bytes(slug));
    }

    /// Opens a new crew and joins it (leaving your current crew, if any).
    function createCrew(string calldata slug, string calldata basket) external returns (bytes32 id) {
        if (!_valid(bytes(slug), 3)) revert BadSlug();
        if (!_valid(bytes(basket), 1)) revert BadBasket();
        if (crewIds.length >= MAX_CREWS) revert TooManyCrews();
        id = keccak256(bytes(slug));
        if (crews[id].createdAt != 0) revert CrewExists();
        crews[id] = Crew({slug: slug, basket: basket, creator: msg.sender, members: 0, createdAt: uint64(block.timestamp)});
        crewIds.push(id);
        emit CrewCreated(id, slug, basket, msg.sender);
        _join(id);
    }

    /// Joins a crew. If you are in another crew you move over.
    function join(bytes32 id) external {
        if (crews[id].createdAt == 0) revert NoSuchCrew();
        if (crewOf[msg.sender] == id) revert AlreadyInCrew();
        _join(id);
    }

    function leave() external {
        if (crewOf[msg.sender] == bytes32(0)) revert NotInCrew();
        _leave();
    }

    // ---- views ----

    function crewCount() external view returns (uint256) {
        return crewIds.length;
    }

    function crewAt(uint256 i)
        external
        view
        returns (bytes32 id, string memory slug, string memory basket, address creator, uint32 members, uint64 createdAt)
    {
        id = crewIds[i];
        Crew storage c = crews[id];
        return (id, c.slug, c.basket, c.creator, c.members, c.createdAt);
    }

    function crew(bytes32 id)
        external
        view
        returns (string memory slug, string memory basket, address creator, uint32 members, uint64 createdAt)
    {
        Crew storage c = crews[id];
        return (c.slug, c.basket, c.creator, c.members, c.createdAt);
    }

    /// Members of a crew, `count` from `start` (clipped to the list).
    function membersOf(bytes32 id, uint256 start, uint256 count) external view returns (address[] memory out) {
        address[] storage list = memberList[id];
        if (start >= list.length) return new address[](0);
        uint256 end = start + count > list.length ? list.length : start + count;
        out = new address[](end - start);
        for (uint256 i = start; i < end; i++) out[i - start] = list[i];
    }

    // ---- internal ----

    function _join(bytes32 id) private {
        if (crewOf[msg.sender] != bytes32(0)) _leave();
        crewOf[msg.sender] = id;
        memberList[id].push(msg.sender);
        memberIndex[msg.sender] = memberList[id].length;
        crews[id].members += 1;
        emit Joined(msg.sender, id);
    }

    function _leave() private {
        bytes32 id = crewOf[msg.sender];
        address[] storage list = memberList[id];
        uint256 idx = memberIndex[msg.sender] - 1;
        address last = list[list.length - 1];
        list[idx] = last;
        memberIndex[last] = idx + 1;
        list.pop();
        delete memberIndex[msg.sender];
        delete crewOf[msg.sender];
        crews[id].members -= 1;
        emit Left(msg.sender, id);
    }

    function _valid(bytes memory s, uint256 minLen) private pure returns (bool) {
        if (s.length < minLen || s.length > 24) return false;
        if (s[0] == "-" || s[s.length - 1] == "-") return false;
        for (uint256 i = 0; i < s.length; i++) {
            bytes1 ch = s[i];
            bool ok = (ch >= "a" && ch <= "z") || (ch >= "0" && ch <= "9") || ch == "-";
            if (!ok) return false;
        }
        return true;
    }
}
