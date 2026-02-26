const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("🔑 Deployer/Signer:", deployer.address);

  // Deploy EntryPoint
  console.log("🚀 Deploying EntryPoint...");
  const EntryPoint = await ethers.getContractFactory("EntryPoint");
  const entryPoint = await EntryPoint.deploy();
  await entryPoint.waitForDeployment();
  console.log("✅ EntryPoint deployed at:", entryPoint.target);

  // Deploy WalletFactory
  console.log("🚀 Deploying WalletFactory...");
  const WalletFactory = await ethers.getContractFactory("WalletFactory");
  const walletFactory = await WalletFactory.deploy();
  await walletFactory.waitForDeployment();
  console.log("✅ WalletFactory deployed at:", walletFactory.target);

  // Deploy SmartAccount via factory (now needs entryPoint address)
  console.log("🚀 Creating new SmartAccount...");
  const predictedAddress = await walletFactory.createAccount.staticCall(deployer.address, entryPoint.target);
  console.log("🔮 Predicted SmartAccount address:", predictedAddress);
  const tx = await walletFactory.createAccount(deployer.address, entryPoint.target);
  const receipt = await tx.wait();
  const smartAccountAddress = receipt.logs && receipt.logs.length > 0
    ? receipt.logs[0].args[1]
    : predictedAddress;
  console.log("✅ SmartAccount deployed at:", smartAccountAddress);

  // Deploy PayMaster
  console.log("🚀 Deploying AdvancedPaymaster...");
  const PayMaster = await ethers.getContractFactory("PayMaster");
  const paymaster = await PayMaster.deploy(deployer.address);
  await paymaster.waitForDeployment();
  console.log("✅ AdvancedPaymaster deployed at:", paymaster.target);

  // Deposit ETH for Paymaster in EntryPoint
  const entryPointInstance = await ethers.getContractAt("EntryPoint", entryPoint.target);
  const paymasterDepositBefore = await entryPointInstance.paymasterDeposits(paymaster.target);
  console.log(`💰 [EntryPoint] Paymaster deposit before: ${ethers.formatEther(paymasterDepositBefore)} ETH`);
  const depositTx = await entryPointInstance.depositForPaymaster(paymaster.target, { value: ethers.parseEther("0.1") });
  await depositTx.wait();
  const paymasterDepositAfter = await entryPointInstance.paymasterDeposits(paymaster.target);
  console.log(`💰 [EntryPoint] Paymaster deposit after: ${ethers.formatEther(paymasterDepositAfter)} ETH`);

  console.log("🎉 Full deployment complete!");
  console.log("---------------------------------");
  console.log("EntryPoint Address:    ", entryPoint.target);
  console.log("WalletFactory Address: ", walletFactory.target);
  console.log("SmartAccount Address:  ", smartAccountAddress);
  console.log("Paymaster Address:     ", paymaster.target);
  console.log("Trusted Signer:        ", deployer.address);
  console.log("---------------------------------");
}

main().catch(console.error); 