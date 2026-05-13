// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract WaveBadge is ERC1155, Ownable {
    // waveId => contributor => points
    mapping(uint256 => mapping(address => uint256)) public points;

    event BadgeMinted(address indexed contributor, uint256 indexed waveId, uint256 pts);

    constructor() ERC1155("https://badges.drips.network/wave/{id}.json") Ownable(msg.sender) {}

    /// @notice Mint a badge for a contributor. waveId is the token ID.
    function mintBadge(address contributor, uint256 waveId, uint256 pts) external onlyOwner {
        points[waveId][contributor] = pts;
        _mint(contributor, waveId, 1, "");
        emit BadgeMinted(contributor, waveId, pts);
    }
}
