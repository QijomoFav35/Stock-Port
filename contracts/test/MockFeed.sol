// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Test only: a NAV feed whose answer is storage slot 0, so a simulation can set any price with a state override.
contract MockFeed {
    int256 public answer;

    function decimals() external pure returns (uint8) {
        return 8;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, block.timestamp, block.timestamp, 1);
    }
}
