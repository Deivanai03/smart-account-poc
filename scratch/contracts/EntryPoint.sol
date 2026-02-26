// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

interface ISmartAccount {
    function validateUserOp(
        bytes calldata callData,
        uint256 nonce,
        bytes calldata signature
    ) external view returns (bool);

    function execute(
        address to,
        uint256 value,
        bytes calldata data
    ) external;
}

interface IPaymaster {
    function validatePaymasterUserOp(
        address user,
        address to,
        uint256 value,
        bytes calldata data,
        uint256 nonce,
        uint256 validUntil,
        bytes calldata signature
    ) external view returns (bool);
}

contract EntryPoint {
    struct UserOperation {
        address smartAccount;
        address to;
        uint256 value;
        bytes data;
        uint256 nonce;
        bytes signature;
        address paymaster;
        bytes paymasterAndData; // encoded: abi.encode(validUntil, signature)
    }

    event UserOpExecuted(address indexed smartAccount, address to, uint256 value);
    event UserOpRejected(address indexed smartAccount, string reason);

    mapping(address => uint256) public paymasterDeposits;

    event PaymasterDeposited(address indexed paymaster, uint256 amount);
    event PaymasterWithdrawn(address indexed paymaster, address to, uint256 amount);

    function depositForPaymaster(address paymaster) external payable {
        require(msg.value > 0, "No ETH sent");
        paymasterDeposits[paymaster] += msg.value;
        emit PaymasterDeposited(paymaster, msg.value);
    }

    function withdrawDepositTo(address paymaster, address payable to, uint256 amount) external {
        require(msg.sender == paymaster, "Only paymaster can withdraw");
        require(paymasterDeposits[paymaster] >= amount, "Insufficient deposit");
        paymasterDeposits[paymaster] -= amount;
        (bool sent, ) = to.call{value: amount}("");
        require(sent, "Withdraw failed");
        emit PaymasterWithdrawn(paymaster, to, amount);
    }

    function handleUserOp(UserOperation calldata userOp) external {
        uint256 startGas = gasleft();
        // Optional: Paymaster validation if specified
        if (userOp.paymaster != address(0)) {
            (uint256 validUntil, bytes memory paymasterSig) = abi.decode(userOp.paymasterAndData, (uint256, bytes));

            bool isPaymasterValid = IPaymaster(userOp.paymaster).validatePaymasterUserOp(
                userOp.smartAccount,
                userOp.to,
                userOp.value,
                userOp.data,
                userOp.nonce,
                validUntil,
                paymasterSig
            );

            require(isPaymasterValid, "Paymaster validation failed");
        }

        // Validate UserOp from the smart account
        bool isUserOpValid = ISmartAccount(userOp.smartAccount).validateUserOp(
            abi.encode(userOp.to, userOp.value, userOp.data),
            userOp.nonce,
            userOp.signature
        );

        require(isUserOpValid, "UserOperation validation failed");

        // Execute the call
        ISmartAccount(userOp.smartAccount).execute(
            userOp.to,
            userOp.value,
            userOp.data
        );

        // --- Paymaster gas sponsorship ---
        if (userOp.paymaster != address(0)) {
            uint256 gasUsed = startGas - gasleft();
            // Add intrinsic gas cost for transaction (21000) and some buffer
            uint256 totalGas = gasUsed + 21000 + 10000;
            uint256 gasCost = totalGas * tx.gasprice;
            require(paymasterDeposits[userOp.paymaster] >= gasCost, "Paymaster deposit too low");
            paymasterDeposits[userOp.paymaster] -= gasCost;
        }

        emit UserOpExecuted(userOp.smartAccount, userOp.to, userOp.value);
    }

    // --- Added for simulation (bundler dry-run) ---
    function simulateValidation(UserOperation calldata userOp) external view returns (bool) {
        // Optional: Paymaster validation if specified
        if (userOp.paymaster != address(0)) {
            (uint256 validUntil, bytes memory paymasterSig) = abi.decode(userOp.paymasterAndData, (uint256, bytes));
            bool isPaymasterValid = IPaymaster(userOp.paymaster).validatePaymasterUserOp(
                userOp.smartAccount,
                userOp.to,
                userOp.value,
                userOp.data,
                userOp.nonce,
                validUntil,
                paymasterSig
            );
            require(isPaymasterValid, "Paymaster validation failed");
        }
        // Validate UserOp from the smart account
        bool isUserOpValid = ISmartAccount(userOp.smartAccount).validateUserOp(
            abi.encode(userOp.to, userOp.value, userOp.data),
            userOp.nonce,
            userOp.signature
        );
        require(isUserOpValid, "UserOperation validation failed");
        return true;
    }
} 