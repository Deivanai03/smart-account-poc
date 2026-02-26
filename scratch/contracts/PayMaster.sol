// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

contract PayMaster {
    address public trustedSigner;

    constructor(address _trustedSigner) {
        trustedSigner = _trustedSigner;
    }

    function validatePaymasterUserOp(
        address user,
        address to,
        uint256 value,
        bytes calldata data,
        uint256 nonce,
        uint256 validUntil,
        bytes calldata signature
    ) external view returns (bool) {
        // Reconstruct the hash
        bytes32 hash = keccak256(abi.encodePacked(user, to, value, data, nonce, validUntil, address(this)));
        bytes32 ethSignedMessageHash = prefixed(hash);
        address signer = recoverSigner(ethSignedMessageHash, signature);
        return (signer == trustedSigner && block.timestamp <= validUntil);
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