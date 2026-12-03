// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {MythsealCardsV1} from "../src/MythsealCardsV1.sol";

interface VmScript {
    function envAddress(string calldata name) external view returns (address);
    function envUint(string calldata name) external view returns (uint256);
    function startBroadcast() external;
    function stopBroadcast() external;
}

/// @title DeployMythsealCardsV1
/// @notice Deterministic Base Sepolia (chainId 84532) testnet pilot deployment script.
/// @dev Refuses mainnet (8453) unconditionally; never embeds private keys (use --account / hardware signer).
contract DeployMythsealCardsV1 {
    VmScript private constant vm = VmScript(address(uint160(uint256(keccak256("hevm cheat code")))));

    uint256 public constant BASE_SEPOLIA_CHAIN_ID = 84532;
    uint48 public constant DEFAULT_ADMIN_DELAY = 1 days;

    error TestnetOnlyScript(uint256 actualChainId, uint256 expectedChainId);
    error DistinctRolesRequired();

    function buildPilotEditions() public pure returns (MythsealCardsV1.EditionInput[] memory editions) {
        editions = new MythsealCardsV1.EditionInput[](2);
        editions[0] = MythsealCardsV1.EditionInput({
            editionId: keccak256("pilot-sepolia-wukong-v1"),
            templateId: keccak256("wukong"),
            artManifestHash: keccak256("ipfs://bafybeipilotwukongmanifestv1"),
            cap: 100
        });
        editions[1] = MythsealCardsV1.EditionInput({
            editionId: keccak256("pilot-sepolia-guanyu-v1"),
            templateId: keccak256("guanyu"),
            artManifestHash: keccak256("ipfs://bafybeipilotguanyumanifestv1"),
            cap: 100
        });
    }

    function run() external returns (MythsealCardsV1 deployed) {
        if (block.chainid != BASE_SEPOLIA_CHAIN_ID) {
            revert TestnetOnlyScript(block.chainid, BASE_SEPOLIA_CHAIN_ID);
        }
        address admin = vm.envAddress("MYTHSEAL_ADMIN_ADDRESS");
        address guardian = vm.envAddress("MYTHSEAL_GUARDIAN_ADDRESS");
        address issuer = vm.envAddress("MYTHSEAL_ISSUER_ADDRESS");
        address publisher = vm.envAddress("MYTHSEAL_PUBLISHER_ADDRESS");

        if (admin == address(0) || guardian == address(0) || issuer == address(0) || publisher == address(0)) {
            revert DistinctRolesRequired();
        }
        if (issuer == publisher || admin == issuer || admin == publisher) {
            revert DistinctRolesRequired();
        }

        MythsealCardsV1.EditionInput[] memory editions = buildPilotEditions();

        vm.startBroadcast();
        deployed = new MythsealCardsV1(
            "Mythseal Collectible Cards (Sepolia Pilot)",
            "MYTHSEAL-PILOT",
            DEFAULT_ADMIN_DELAY,
            admin,
            guardian,
            address(0),
            0,
            editions
        );
        deployed.grantRole(deployed.ISSUER_ROLE(), issuer);
        deployed.grantRole(deployed.PUBLISHER_ROLE(), publisher);
        vm.stopBroadcast();
    }
}
