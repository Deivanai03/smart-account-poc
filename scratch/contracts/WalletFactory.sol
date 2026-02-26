// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "./SmartAccount.sol";

contract WalletFactory {
    event SmartAccountCreated(address indexed owner, address smartAccount);

    function createAccount(address owner, address entryPoint) external returns (address) {
        SmartAccount account = new SmartAccount(owner, entryPoint);
        emit SmartAccountCreated(owner, address(account));
        return address(account);
    }
} 