// SPDX-License-Identifier: MIT

pragma solidity ^0.8.24;

import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";

/**
 * Test-only wearer contract for test/HatsFractionTokenModule.ts (#639): when it
 * receives a share, its ERC-1155 hook sends everything it received on to
 * `target`, re-entering the module from inside the mint. Never deployed by the
 * deploy scripts.
 */
contract ReentrantShareReceiver {
    address public target;

    constructor(address _target) {
        target = _target;
    }

    function onERC1155Received(
        address,
        address,
        uint256 id,
        uint256 value,
        bytes calldata
    ) external returns (bytes4) {
        IERC1155(msg.sender).safeTransferFrom(
            address(this),
            target,
            id,
            value,
            ""
        );
        return this.onERC1155Received.selector;
    }
}
