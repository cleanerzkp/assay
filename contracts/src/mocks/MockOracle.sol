// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {AggregatorV3Interface, IAggregatorBounds} from "../interfaces/ExternalInterfaces.sol";

/// @title MockOracle
/// @notice Controllable Chainlink-compatible oracle mock for unit/fuzz testing and Hedera testnet GapTooWide demo.
contract MockOracle is AggregatorV3Interface, IAggregatorBounds {
    address public immutable owner;
    uint8 private immutable _decimals;

    uint80 private _roundId;
    int256 private _answer;
    uint256 private _updatedAt;
    int192 private _minAnswer;
    int192 private _maxAnswer;
    bool public shouldRevert;
    bool public exposeAggregator;

    error NotOwner();
    error MockOracleReverted();

    event PriceUpdated(uint80 indexed roundId, int256 answer, uint256 updatedAt);
    event BoundsUpdated(int192 minAnswer, int192 maxAnswer);

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(uint8 decimals_, int256 initialAnswer, int192 minAns, int192 maxAns) {
        owner = msg.sender;
        _decimals = decimals_;
        _roundId = 1;
        _answer = initialAnswer;
        _updatedAt = block.timestamp;
        _minAnswer = minAns;
        _maxAnswer = maxAns;
        exposeAggregator = true;
    }

    function setPrice(int256 answer, uint256 updatedAt) external onlyOwner {
        _roundId += 1;
        _answer = answer;
        _updatedAt = updatedAt;
        emit PriceUpdated(_roundId, answer, updatedAt);
    }

    function setPriceNow(int256 answer) external onlyOwner {
        _roundId += 1;
        _answer = answer;
        _updatedAt = block.timestamp;
        emit PriceUpdated(_roundId, answer, block.timestamp);
    }

    function setBounds(int192 minAns, int192 maxAns) external onlyOwner {
        _minAnswer = minAns;
        _maxAnswer = maxAns;
        emit BoundsUpdated(minAns, maxAns);
    }

    function setShouldRevert(bool flag) external onlyOwner {
        shouldRevert = flag;
    }

    function setExposeAggregator(bool flag) external onlyOwner {
        exposeAggregator = flag;
    }

    function decimals() external view override returns (uint8) {
        return _decimals;
    }

    function latestRoundData()
        external
        view
        override
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        if (shouldRevert) revert MockOracleReverted();
        return (_roundId, _answer, _updatedAt, _updatedAt, _roundId);
    }

    function aggregator() external view override returns (address) {
        return exposeAggregator ? address(this) : address(0);
    }

    function minAnswer() external view override returns (int192) {
        return _minAnswer;
    }

    function maxAnswer() external view override returns (int192) {
        return _maxAnswer;
    }
}
