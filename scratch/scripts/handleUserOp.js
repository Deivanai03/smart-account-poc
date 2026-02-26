const { ethers } = require("hardhat");

// Set to true for batch mode, false for single op
const BATCH_MODE = true; // Change to true for batch
const DRY_RUN = false; // Set to true to only simulate validation, false to execute

async function main() {
  // --- SETUP ---
  const [eoaSigner] = await ethers.getSigners();
  const backendPrivateKey = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // Trusted backend signer
  const backendSigner = new ethers.Wallet(backendPrivateKey, ethers.provider);

  // Addresses from deployment
  const entryPointAddress = "0x322813Fd9A801c5507c9de605d63CEA4f2CE6c44";
  const smartAccountAddress = "0x763e69d24a03c0c8B256e470D9fE9e0753504D07";
  const paymasterAddress = "0x7a2088a1bFc9d81c55368AE168C2C02570cB814F";
  const recipient = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

  console.log("\n=== Script Start ===");
  console.log(`EOA Signer: ${eoaSigner.address}`);
  console.log(`Backend (Paymaster) Signer: ${backendSigner.address}`);
  console.log(`EntryPoint Contract: ${entryPointAddress}`);
  console.log(`SmartAccount Contract: ${smartAccountAddress}`);
  console.log(`Paymaster Contract: ${paymasterAddress}`);
  console.log(`Recipient: ${recipient}\n`);
  console.log(`Mode: ${BATCH_MODE ? "Batch" : "Single"} | Dry Run: ${DRY_RUN}\n`);

  const EntryPoint = await ethers.getContractAt("EntryPoint", entryPointAddress);
  const SmartAccount = await ethers.getContractAt("SmartAccount", smartAccountAddress);
  // Paymaster contract is not called directly in this script, but its address is used for signature validation

  // --- Ensure Paymaster has deposit in EntryPoint ---
  let paymasterDeposit = await EntryPoint.paymasterDeposits(paymasterAddress);
  console.log(`[EntryPoint] Paymaster deposit before batch: ${ethers.formatEther(paymasterDeposit)} ETH`);
  if (paymasterDeposit === 0n) {
    console.log(`[EntryPoint] Depositing 0.1 ETH for paymaster...`);
    const depositTx = await EntryPoint.depositForPaymaster(paymasterAddress, { value: ethers.parseEther("0.1") });
    await depositTx.wait();
    paymasterDeposit = await EntryPoint.paymasterDeposits(paymasterAddress);
    console.log(`[EntryPoint] Paymaster deposit after deposit: ${ethers.formatEther(paymasterDeposit)} ETH`);
  }

  // --- Helper to build and sign a UserOperation ---
  async function buildUserOp({to, value, data, nonce, withPaymaster}) {
    // Prepare callData for SmartAccount.execute
    const callData = ethers.AbiCoder.defaultAbiCoder().encode([
      "address", "uint256", "bytes"
    ], [to, value, data]);
    console.log(`\n[UserOp] Preparing callData for SmartAccount.execute(to, value, data):`);
    console.log(`  to:      ${to}`);
    console.log(`  value:   ${value.toString()} wei (${ethers.formatEther(value)} ETH)`);
    console.log(`  data:    ${data}`);
    console.log(`  nonce:   ${nonce}`);

    // --- Gas Estimation ---
    let callGasLimit = 0n;
    try {
      // Use contract instance to estimate gas for execute, using eoaSigner as from address
      callGasLimit = await SmartAccount.execute.estimateGas(
        to, value, data, { from: eoaSigner.address }
      );
      console.log(`[Gas] callGasLimit estimated: ${callGasLimit.toString()}`);
    } catch (err) {
      console.log(`[Gas] callGasLimit estimation failed: ${err.message}`);
      callGasLimit = 100000n; // fallback
    }
    // For demo, set preVerificationGas and verificationGasLimit to fixed values
    const preVerificationGas = 21000n;
    const verificationGasLimit = 100000n;
    console.log(`[Gas] preVerificationGas: ${preVerificationGas}`);
    console.log(`[Gas] verificationGasLimit: ${verificationGasLimit}`);

    // User signature (packed)
    const userOpHash = ethers.keccak256(
      ethers.solidityPacked([
        "bytes", "uint256"
      ], [callData, nonce])
    );
    console.log(`[UserOp] EOA signs hash (for SmartAccount.validateUserOp): ${userOpHash}`);
    const userSignature = await eoaSigner.signMessage(ethers.getBytes(userOpHash));
    console.log(`[UserOp] EOA signature: ${userSignature}`);

    let paymasterAndData = "0x";
    let paymasterField = ethers.ZeroAddress;
    if (withPaymaster) {
      const validUntil = Math.floor(Date.now() / 1000) + 300;
      const paymasterHash = ethers.keccak256(
        ethers.solidityPacked([
          "address", "address", "uint256", "bytes", "uint256", "uint256", "address"
        ], [smartAccountAddress, to, value, data, nonce, validUntil, paymasterAddress])
      );
      console.log(`[Paymaster] Backend signs hash (for Paymaster.validatePaymasterUserOp): ${paymasterHash}`);
      const paymasterSignature = await backendSigner.signMessage(ethers.getBytes(paymasterHash));
      console.log(`[Paymaster] Backend signature: ${paymasterSignature}`);
      paymasterAndData = ethers.AbiCoder.defaultAbiCoder().encode([
        "uint256", "bytes"
      ], [validUntil, paymasterSignature]);
      paymasterField = paymasterAddress;
      console.log(`[Paymaster] Encoded paymasterAndData: ${paymasterAndData}`);
    }

    return {
      smartAccount: smartAccountAddress,
      to,
      value,
      data,
      nonce,
      signature: userSignature,
      paymaster: paymasterField,
      paymasterAndData,
      callGasLimit,
      preVerificationGas,
      verificationGasLimit
    };
  }

  // --- MAIN LOGIC ---
  if (BATCH_MODE) {
    // --- BATCH MODE ---
    const batchSize = 3;
    const valuePerOp = ethers.parseEther("0.005");
    const data = "0x";
    let nonce = await SmartAccount.nonce();
    let totalValue = 0n;
    const userOps = [];
    for (let i = 0; i < batchSize; i++) {
      const userOp = await buildUserOp({
        to: recipient,
        value: valuePerOp,
        data,
        nonce,
        withPaymaster: true
      });
      // --- Simulate Validation ---
      if (DRY_RUN) {
        try {
          console.log(`[Simulate] Simulating validation for nonce ${nonce}...`);
          // ethers v6: call view function directly
          const validationResult = await EntryPoint.simulateValidation(userOp);
          console.log(`[Simulate] Validation result for nonce ${nonce}:`, validationResult);
        } catch (err) {
          console.log(`❌ [Simulate] Validation failed for nonce ${nonce}: ${err.message}`);
        }
      }
      userOps.push(userOp);
      totalValue += valuePerOp;
      nonce++;
    }
    // --- FUNDING ---
    const balance = await ethers.provider.getBalance(smartAccountAddress);
    if (balance < totalValue) {
      const needed = totalValue - balance;
      console.log(`💸 [EOA -> SmartAccount] Funding SmartAccount with ${ethers.formatEther(needed)} ETH...`);
      const fundTx = await eoaSigner.sendTransaction({
        to: smartAccountAddress,
        value: needed
      });
      await fundTx.wait();
      const newBalance = await ethers.provider.getBalance(smartAccountAddress);
      console.log(`🤑 [EOA -> SmartAccount] New balance: ${ethers.formatEther(newBalance)} ETH`);
    }
    // --- SUBMIT BATCH ---
    if (!DRY_RUN) {
      const paymasterDepositBefore = await EntryPoint.paymasterDeposits(paymasterAddress);
      console.log(`\n[EntryPoint] Paymaster deposit before batch: ${ethers.formatEther(paymasterDepositBefore)} ETH`);
      for (const op of userOps) {
        console.log(`\n  - [EntryPoint.handleUserOp] Called by EOA, forwarding to SmartAccount and Paymaster`);
        const tx = await EntryPoint.handleUserOp(op);
        await tx.wait();
        console.log(`    ✅ [EntryPoint] Executed tx: ${tx.hash}`);
      }
      const paymasterDepositAfter = await EntryPoint.paymasterDeposits(paymasterAddress);
      const diff = paymasterDepositBefore - paymasterDepositAfter;
      console.log(`[EntryPoint] Paymaster deposit after batch: ${ethers.formatEther(paymasterDepositAfter)} ETH`);
      console.log(`[EntryPoint] Gas paid by paymaster: ${ethers.formatEther(diff)} ETH`);
    } else {
      console.log(`\n[DRY RUN] No transactions sent. Only simulated validation.`);
    }
    console.log("\n🎉 Batch execution complete!");
  } else {
    // --- SINGLE MODE ---
    const value = ethers.parseEther("0.01");
    const data = "0x";
    const nonce = await SmartAccount.nonce();
    const userOp = await buildUserOp({
      to: recipient,
      value,
      data,
      nonce,
      withPaymaster: true
    });
    // --- Simulate Validation ---
    if (DRY_RUN) {
      try {
        console.log(`[Simulate] Simulating validation for nonce ${nonce}...`);
        // ethers v6: call view function directly
        const validationResult = await EntryPoint.simulateValidation(userOp);
        console.log(`[Simulate] Validation result for nonce ${nonce}:`, validationResult);
      } catch (err) {
        console.log(`❌ [Simulate] Validation failed for nonce ${nonce}: ${err.message}`);
      }
    }
    // --- FUNDING ---
    const balance = await ethers.provider.getBalance(smartAccountAddress);
    if (balance < value) {
      console.log("💸 [EOA -> SmartAccount] Funding SmartAccount with 0.02 ETH...");
      const fundTx = await eoaSigner.sendTransaction({
        to: smartAccountAddress,
        value: ethers.parseEther("0.02")
      });
      await fundTx.wait();
      const newBalance = await ethers.provider.getBalance(smartAccountAddress);
      console.log("🤑 [EOA -> SmartAccount] New balance:", ethers.formatEther(newBalance), "ETH");
    }
    // --- SUBMIT ---
    if (!DRY_RUN) {
      const paymasterBalanceBefore = await ethers.provider.getBalance(paymasterAddress);
      console.log(`\n[Paymaster] Balance before: ${ethers.formatEther(paymasterBalanceBefore)} ETH`);
      console.log("\n📦 [EntryPoint] Sending UserOperation to EntryPoint...");
      const tx = await EntryPoint.handleUserOp(userOp);
      const receipt = await tx.wait();
      const paymasterBalanceAfter = await ethers.provider.getBalance(paymasterAddress);
      const diff = paymasterBalanceBefore - paymasterBalanceAfter;
      console.log("✅ [EntryPoint] UserOp executed! TX Hash:", receipt.hash);
      console.log(`[Paymaster] Balance after: ${ethers.formatEther(paymasterBalanceAfter)} ETH`);
      console.log(`[Paymaster] Gas paid by paymaster: ${ethers.formatEther(diff)} ETH`);
    } else {
      console.log(`\n[DRY RUN] No transaction sent. Only simulated validation.`);
    }
  }
  console.log("\n=== Script End ===\n");
}

main().catch(console.error); 