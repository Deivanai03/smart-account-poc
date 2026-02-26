// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

contract SmartAccount {
    address public owner;
    uint256 public nonce;
    address public entryPoint;

    event Executed(address indexed to, uint256 value, bytes data);

    constructor(address _owner, address _entryPoint) {
        owner = _owner;
        entryPoint = _entryPoint;
        nonce = 0;
    }

    function validateUserOp(
        bytes calldata userCallData,
        uint256 userNonce,
        bytes calldata signature
    ) external view returns (bool) {
        // Check nonce
        if (userNonce != nonce) return false;

        // Reconstruct the hash
        bytes32 hash = keccak256(abi.encodePacked(userCallData, userNonce));
        bytes32 ethSignedMessageHash = prefixed(hash);

        // Recover signer
        address signer = recoverSigner(ethSignedMessageHash, signature);
        return (signer == owner);
    }

    function execute(
        address to,
        uint256 value,
        bytes calldata data
    ) external {
        require(msg.sender == entryPoint, "Not authorized");
        (bool success, ) = to.call{value: value}(data);
        require(success, "Call failed");
        nonce++;
        emit Executed(to, value, data);
    }

    // --- Signature helpers ---
    function prefixed(bytes32 hash) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", hash));
    }

    function recoverSigner(bytes32 message, bytes memory sig) internal pure returns (address) {
        require(sig.length == 65, "invalid signature length");
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := mload(add(sig, 32))
            s := mload(add(sig, 64))
            v := byte(0, mload(add(sig, 96)))
        }
        return ecrecover(message, v, r, s);
    }

    receive() external payable {}
} 