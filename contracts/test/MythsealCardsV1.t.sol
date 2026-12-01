// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MythsealCardsV1} from "../src/MythsealCardsV1.sol";

interface Vm {
    function addr(uint256 privateKey) external returns (address);
    function sign(uint256 privateKey, bytes32 digest) external returns (uint8 v, bytes32 r, bytes32 s);
    function prank(address msgSender) external;
    function warp(uint256 newTimestamp) external;
    function expectRevert(bytes4 selector) external;
    function expectRevert(bytes calldata revertData) external;
    function expectEmit(bool checkTopic1, bool checkTopic2, bool checkTopic3, bool checkData) external;
}

/// @dev Mock ERC-1271 multisig/contract signer (validates an EOA owner signature).
contract MockERC1271Signer is IERC1271 {
    address public immutable owner;

    constructor(address owner_) {
        owner = owner_;
    }

    function isValidSignature(bytes32 hash, bytes memory signature) external view returns (bytes4) {
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(hash, signature);
        if (err == ECDSA.RecoverError.NoError && recovered == owner) {
            return IERC1271.isValidSignature.selector;
        }
        return 0xffffffff;
    }
}

/// @dev Malicious receiver that rejects ERC-721 safe transfers.
contract RevertingReceiver is IERC721Receiver {
    function onERC721Received(address, address, uint256, bytes calldata) external pure returns (bytes4) {
        revert("REJECT_CARD");
    }
}

/// @dev Malicious receiver that verifies genesis state during callback and attempts reentrancy.
contract ReentrantReceiver is IERC721Receiver {
    MythsealCardsV1 public immutable target;
    MythsealCardsV1.MintClaim public attackClaim;
    string public attackUri;
    address public attackSigner;
    bytes public attackSig;
    bool public observedGenesisInCallback;
    bool public reentrancyBlocked;

    constructor(MythsealCardsV1 target_) {
        target = target_;
    }

    function arm(
        MythsealCardsV1.MintClaim calldata claim_,
        string calldata uri_,
        address signer_,
        bytes calldata sig_
    ) external {
        attackClaim = claim_;
        attackUri = uri_;
        attackSigner = signer_;
        attackSig = sig_;
    }

    function onERC721Received(address, address, uint256 tokenId, bytes calldata) external returns (bytes4) {
        // Genesis state MUST already be committed before receiver callback runs.
        MythsealCardsV1.CardRecord memory rec = target.cardRecord(tokenId);
        observedGenesisInCallback = (rec.latestDigest != bytes32(0) && bytes(target.tokenURI(tokenId)).length > 0);
        try target.mintWithAuthorization(attackClaim, attackUri, attackSigner, attackSig) {
            reentrancyBlocked = false;
        } catch {
            reentrancyBlocked = true;
        }
        return IERC721Receiver.onERC721Received.selector;
    }
}

contract MythsealCardsV1Test {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    uint256 private constant ADMIN_PK = 0xA11CE;
    uint256 private constant GUARDIAN_PK = 0xB0B;
    uint256 private constant ISSUER_PK = 0x155E;
    uint256 private constant PUBLISHER_PK = 0x90B1;
    uint256 private constant MULTISIG_OWNER_PK = 0xC0DE;

    address private admin;
    address private guardian;
    address private issuer;
    address private publisher;
    address private playerA = address(0x1001);
    address private playerB = address(0x1002);
    address private relayer = address(0x2001);

    bytes32 private constant ED_WUKONG = keccak256("wx01-wukong-first-art");
    bytes32 private constant ED_GUANYU = keccak256("classics-guanyu-first-art");
    bytes32 private constant TPL_WUKONG = keccak256("wukong");
    bytes32 private constant TPL_GUANYU = keccak256("guanyu");
    bytes32 private constant ART_WUKONG = keccak256("ipfs://bafybeiwukongartmanifestv1");
    bytes32 private constant ART_GUANYU = keccak256("ipfs://bafybeiguanyuartmanifestv1");
    bytes32 private constant RULES_V1 = keccak256("mythseal-rules-v0.6.1");

    MythsealCardsV1 private cards;

    function setUp() public {
        vm.warp(1_760_000_000);
        admin = vm.addr(ADMIN_PK);
        guardian = vm.addr(GUARDIAN_PK);
        issuer = vm.addr(ISSUER_PK);
        publisher = vm.addr(PUBLISHER_PK);

        MythsealCardsV1.EditionInput[] memory editions = new MythsealCardsV1.EditionInput[](2);
        editions[0] = MythsealCardsV1.EditionInput({
            editionId: ED_WUKONG,
            templateId: TPL_WUKONG,
            artManifestHash: ART_WUKONG,
            cap: 2
        });
        editions[1] = MythsealCardsV1.EditionInput({
            editionId: ED_GUANYU,
            templateId: TPL_GUANYU,
            artManifestHash: ART_GUANYU,
            cap: 1
        });

        cards = new MythsealCardsV1(
            "Mythseal Collectible Cards",
            "MYTHSEAL",
            1 days,
            admin,
            guardian,
            address(0),
            0,
            editions
        );

        bytes32 issuerRole = cards.ISSUER_ROLE();
        bytes32 publisherRole = cards.PUBLISHER_ROLE();
        vm.prank(admin);
        cards.grantRole(issuerRole, issuer);
        vm.prank(admin);
        cards.grantRole(publisherRole, publisher);
    }

    function _sign(uint256 pk, bytes32 digest) internal returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _makeClaim(
        bytes32 claimId,
        bytes32 assetId,
        bytes32 editionId,
        address recipient,
        string memory uri,
        uint32 xp,
        uint8 level
    ) internal view returns (MythsealCardsV1.MintClaim memory) {
        return MythsealCardsV1.MintClaim({
            claimId: claimId,
            assetId: assetId,
            editionId: editionId,
            recipient: recipient,
            initialMetadataUriHash: keccak256(bytes(uri)),
            genesisDigest: keccak256(abi.encodePacked("genesis", assetId, xp, level)),
            initialXp: xp,
            initialLevel: level,
            rulesHash: RULES_V1,
            issuerEpoch: cards.issuerEpoch(),
            deadline: uint64(block.timestamp + 1 hours)
        });
    }

    function testInterfacesAndSealedEditions() public view {
        require(cards.supportsInterface(0x80ac58cd), "ERC-721 missing");
        require(cards.supportsInterface(0x5b5e139f), "ERC-721Metadata missing");
        require(cards.supportsInterface(0x49064906), "ERC-4906 missing");
        require(cards.supportsInterface(0x2a55205a), "ERC-2981 missing");
        require(cards.totalReleaseCap() == 3, "release cap mismatch");

        MythsealCardsV1.Edition memory ed = cards.edition(ED_WUKONG);
        require(ed.isSealed && ed.cap == 2 && ed.mintedEver == 0 && ed.templateId == TPL_WUKONG, "wukong edition wrong");
    }

    function testMintCheckpointTransferPreservesHistory() public {
        string memory uri0 = "ipfs://bafybeigenesis001/metadata.json";
        MythsealCardsV1.MintClaim memory c1 = _makeClaim(
            keccak256("claim-1"),
            keccak256("ms-asset-000001"),
            ED_WUKONG,
            playerA,
            uri0,
            120,
            2
        );
        bytes memory sig1 = _sign(ISSUER_PK, cards.hashMintClaim(c1));

        vm.prank(relayer);
        uint256 tokenId = cards.mintWithAuthorization(c1, uri0, issuer, sig1);
        require(tokenId == 1, "expected tokenId 1");
        require(cards.ownerOf(1) == playerA, "owner mismatch");
        require(cards.tokenEdition(1) == ED_WUKONG, "edition mismatch");
        require(keccak256(bytes(cards.tokenURI(1))) == keccak256(bytes(uri0)), "uri0 mismatch");

        // Publish sequenced checkpoint #1 with ERC-4906 MetadataUpdate event.
        string memory uri1 = "ipfs://bafybeicheckpoint001/metadata.json";
        MythsealCardsV1.CardRecord memory beforeCp = cards.cardRecord(1);
        MythsealCardsV1.GrowthCheckpoint memory cp1 = MythsealCardsV1.GrowthCheckpoint({
            tokenId: 1,
            editionId: ED_WUKONG,
            assetId: c1.assetId,
            sequence: 1,
            previousDigest: beforeCp.latestDigest,
            checkpointDigest: keccak256("cp-1-xp-240"),
            metadataUriHash: keccak256(bytes(uri1)),
            xp: 240,
            level: 3,
            rulesHash: RULES_V1,
            publisherEpoch: cards.publisherEpoch(),
            deadline: uint64(block.timestamp + 1 hours)
        });
        bytes memory cpSig1 = _sign(PUBLISHER_PK, cards.hashGrowthCheckpoint(cp1));

        vm.prank(relayer);
        cards.publishCheckpoint(cp1, uri1, publisher, cpSig1);

        MythsealCardsV1.CardRecord memory afterCp = cards.cardRecord(1);
        require(afterCp.xp == 240 && afterCp.level == 3 && afterCp.sequence == 1, "checkpoint not applied");
        require(keccak256(bytes(cards.tokenURI(1))) == keccak256(bytes(uri1)), "uri1 mismatch");

        // Guardian pauses issuance and checkpoints: holder transfers MUST still work and preserve history.
        vm.prank(guardian);
        cards.pauseIssuance();
        vm.prank(guardian);
        cards.pauseCheckpoints();

        vm.prank(playerA);
        cards.transferFrom(playerA, playerB, 1);
        require(cards.ownerOf(1) == playerB, "transfer should succeed while paused");

        MythsealCardsV1.CardRecord memory afterTransfer = cards.cardRecord(1);
        require(afterTransfer.assetId == c1.assetId, "assetId changed on transfer");
        require(afterTransfer.xp == 240 && afterTransfer.level == 3 && afterTransfer.sequence == 1, "history altered");
    }

    function testEditionCapExhaustionAndDuplicateProtection() public {
        string memory uri = "ipfs://bafybeicard/metadata.json";

        // Mint 2/2 Wukong copies.
        for (uint256 i = 1; i <= 2; i++) {
            MythsealCardsV1.MintClaim memory c = _makeClaim(
                keccak256(abi.encodePacked("cap-claim-", i)),
                keccak256(abi.encodePacked("cap-asset-", i)),
                ED_WUKONG,
                playerA,
                uri,
                0,
                1
            );
            cards.mintWithAuthorization(c, uri, issuer, _sign(ISSUER_PK, cards.hashMintClaim(c)));
        }

        // 3rd Wukong mint MUST revert with EditionCapReached.
        MythsealCardsV1.MintClaim memory overflow = _makeClaim(
            keccak256("cap-claim-3"),
            keccak256("cap-asset-3"),
            ED_WUKONG,
            playerA,
            uri,
            0,
            1
        );
        bytes memory overflowSig = _sign(ISSUER_PK, cards.hashMintClaim(overflow));
        vm.expectRevert(abi.encodeWithSelector(MythsealCardsV1.EditionCapReached.selector, ED_WUKONG, uint32(2)));
        cards.mintWithAuthorization(overflow, uri, issuer, overflowSig);

        // Duplicate claimId on another edition MUST revert.
        MythsealCardsV1.MintClaim memory dupClaim = _makeClaim(
            keccak256(abi.encodePacked("cap-claim-", uint256(1))),
            keccak256("guanyu-asset-1"),
            ED_GUANYU,
            playerA,
            uri,
            0,
            1
        );
        bytes memory dupClaimSig = _sign(ISSUER_PK, cards.hashMintClaim(dupClaim));
        vm.expectRevert(
            abi.encodeWithSelector(MythsealCardsV1.ClaimAlreadyUsed.selector, dupClaim.claimId)
        );
        cards.mintWithAuthorization(dupClaim, uri, issuer, dupClaimSig);

        // Duplicate assetId under a fresh claimId MUST revert.
        MythsealCardsV1.MintClaim memory dupAsset = _makeClaim(
            keccak256("guanyu-claim-fresh"),
            keccak256(abi.encodePacked("cap-asset-", uint256(1))),
            ED_GUANYU,
            playerA,
            uri,
            0,
            1
        );
        bytes memory dupAssetSig = _sign(ISSUER_PK, cards.hashMintClaim(dupAsset));
        vm.expectRevert(
            abi.encodeWithSelector(MythsealCardsV1.AssetAlreadyMinted.selector, dupAsset.assetId)
        );
        cards.mintWithAuthorization(dupAsset, uri, issuer, dupAssetSig);
    }

    function testRoleIsolationEpochRevocationAndRelayerTampering() public {
        string memory uri = "ipfs://bafybeihonest/metadata.json";
        MythsealCardsV1.MintClaim memory c = _makeClaim(
            keccak256("role-claim-1"),
            keccak256("role-asset-1"),
            ED_GUANYU,
            playerA,
            uri,
            80,
            2
        );
        bytes32 digest = cards.hashMintClaim(c);

        // Publisher CANNOT mint.
        bytes memory pubSig = _sign(PUBLISHER_PK, digest);
        vm.expectRevert(
            abi.encodeWithSelector(MythsealCardsV1.UnauthorizedSigner.selector, publisher, cards.ISSUER_ROLE())
        );
        cards.mintWithAuthorization(c, uri, publisher, pubSig);

        // Relayer swapping URI MUST fail UriHashMismatch.
        bytes memory issuerSig = _sign(ISSUER_PK, digest);
        vm.expectRevert(MythsealCardsV1.UriHashMismatch.selector);
        cards.mintWithAuthorization(c, "ipfs://bafybeievil/metadata.json", issuer, issuerSig);

        // Guardian bumps issuer epoch; revoking and re-granting same issuer MUST NOT revive old claim.
        vm.prank(guardian);
        cards.bumpIssuerEpoch();
        bytes32 issuerRole = cards.ISSUER_ROLE();
        vm.prank(admin);
        cards.revokeRole(issuerRole, issuer);
        vm.prank(admin);
        cards.grantRole(issuerRole, issuer);

        vm.expectRevert(abi.encodeWithSelector(MythsealCardsV1.StaleSignerEpoch.selector, uint64(1), uint64(2)));
        cards.mintWithAuthorization(c, uri, issuer, issuerSig);

        // Guardian CANNOT unpause issuance (Admin only).
        vm.prank(guardian);
        cards.pauseIssuance();
        vm.prank(guardian);
        vm.expectRevert(
            abi.encodeWithSignature("AccessControlUnauthorizedAccount(address,bytes32)", guardian, bytes32(0))
        );
        cards.unpauseIssuance();
    }

    function testCheckpointRollbackAndWrongIdentityRejected() public {
        string memory uri0 = "ipfs://bafybeig0/metadata.json";
        MythsealCardsV1.MintClaim memory c = _makeClaim(
            keccak256("cp-claim-1"),
            keccak256("cp-asset-1"),
            ED_WUKONG,
            playerA,
            uri0,
            0,
            1
        );
        uint256 tokenId = cards.mintWithAuthorization(c, uri0, issuer, _sign(ISSUER_PK, cards.hashMintClaim(c)));

        // Issuer CANNOT publish checkpoint.
        string memory uri1 = "ipfs://bafybeig1/metadata.json";
        MythsealCardsV1.GrowthCheckpoint memory cp1 = MythsealCardsV1.GrowthCheckpoint({
            tokenId: tokenId,
            editionId: ED_WUKONG,
            assetId: c.assetId,
            sequence: 1,
            previousDigest: c.genesisDigest,
            checkpointDigest: keccak256("digest-1"),
            metadataUriHash: keccak256(bytes(uri1)),
            xp: 80,
            level: 2,
            rulesHash: RULES_V1,
            publisherEpoch: cards.publisherEpoch(),
            deadline: uint64(block.timestamp + 1 hours)
        });
        bytes memory wrongRoleSig = _sign(ISSUER_PK, cards.hashGrowthCheckpoint(cp1));
        vm.expectRevert(
            abi.encodeWithSelector(MythsealCardsV1.UnauthorizedSigner.selector, issuer, cards.PUBLISHER_ROLE())
        );
        cards.publishCheckpoint(cp1, uri1, issuer, wrongRoleSig);

        // Apply valid cp1.
        bytes memory validSig1 = _sign(PUBLISHER_PK, cards.hashGrowthCheckpoint(cp1));
        cards.publishCheckpoint(cp1, uri1, publisher, validSig1);

        // Replaying cp1 (sequence 1 when expected 2) MUST revert.
        vm.expectRevert(abi.encodeWithSelector(MythsealCardsV1.InvalidCheckpointSequence.selector, uint32(1), uint32(2)));
        cards.publishCheckpoint(cp1, uri1, publisher, validSig1);

        // Sequence 2 with wrong previousDigest MUST revert.
        bytes32 digest1 = cp1.checkpointDigest;
        MythsealCardsV1.GrowthCheckpoint memory badPrev = MythsealCardsV1.GrowthCheckpoint({
            tokenId: tokenId,
            editionId: ED_WUKONG,
            assetId: c.assetId,
            sequence: 2,
            previousDigest: keccak256("wrong-prev"),
            checkpointDigest: keccak256("digest-2"),
            metadataUriHash: keccak256(bytes(uri1)),
            xp: 160,
            level: 2,
            rulesHash: RULES_V1,
            publisherEpoch: cards.publisherEpoch(),
            deadline: uint64(block.timestamp + 1 hours)
        });
        bytes memory badPrevSig = _sign(PUBLISHER_PK, cards.hashGrowthCheckpoint(badPrev));
        vm.expectRevert(
            abi.encodeWithSelector(MythsealCardsV1.PreviousDigestMismatch.selector, badPrev.previousDigest, digest1)
        );
        cards.publishCheckpoint(badPrev, uri1, publisher, badPrevSig);

        // Sequence 2 with wrong editionId MUST revert.
        MythsealCardsV1.GrowthCheckpoint memory badEd = MythsealCardsV1.GrowthCheckpoint({
            tokenId: tokenId,
            editionId: ED_GUANYU,
            assetId: c.assetId,
            sequence: 2,
            previousDigest: digest1,
            checkpointDigest: keccak256("digest-2b"),
            metadataUriHash: keccak256(bytes(uri1)),
            xp: 160,
            level: 2,
            rulesHash: RULES_V1,
            publisherEpoch: cards.publisherEpoch(),
            deadline: uint64(block.timestamp + 1 hours)
        });
        bytes memory badEdSig = _sign(PUBLISHER_PK, cards.hashGrowthCheckpoint(badEd));
        vm.expectRevert(abi.encodeWithSelector(MythsealCardsV1.CardIdentityMismatch.selector, tokenId));
        cards.publishCheckpoint(badEd, uri1, publisher, badEdSig);
    }

    function testExpiredDeadlineWrongContractAndRoyaltyCeiling() public {
        string memory uri = "ipfs://bafybeiexpiry/metadata.json";
        MythsealCardsV1.MintClaim memory c = _makeClaim(
            keccak256("exp-claim"),
            keccak256("exp-asset"),
            ED_GUANYU,
            playerA,
            uri,
            0,
            1
        );
        bytes memory sig = _sign(ISSUER_PK, cards.hashMintClaim(c));

        // Deploy a second contract instance: signature from contract A MUST fail on contract B (domain bound).
        MythsealCardsV1.EditionInput[] memory editions = new MythsealCardsV1.EditionInput[](1);
        editions[0] = MythsealCardsV1.EditionInput({
            editionId: ED_GUANYU,
            templateId: TPL_GUANYU,
            artManifestHash: ART_GUANYU,
            cap: 1
        });
        MythsealCardsV1 otherCards = new MythsealCardsV1(
            "Mythseal Collectible Cards",
            "MYTHSEAL",
            1 days,
            admin,
            guardian,
            address(0),
            0,
            editions
        );
        bytes32 issuerRole = otherCards.ISSUER_ROLE();
        vm.prank(admin);
        otherCards.grantRole(issuerRole, issuer);

        vm.expectRevert(MythsealCardsV1.InvalidSignature.selector);
        otherCards.mintWithAuthorization(c, uri, issuer, sig);

        // Warp past deadline on original contract -> AuthorizationExpired.
        vm.warp(c.deadline + 1);
        vm.expectRevert(
            abi.encodeWithSelector(MythsealCardsV1.AuthorizationExpired.selector, c.deadline, uint256(c.deadline + 1))
        );
        cards.mintWithAuthorization(c, uri, issuer, sig);

        // ERC-2981 royalty ceiling (<= 500 bps).
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(MythsealCardsV1.RoyaltyTooHigh.selector, uint96(501), uint96(500)));
        cards.setDefaultRoyalty(admin, 501);

        vm.prank(admin);
        cards.setDefaultRoyalty(admin, 250);
        (address receiver, uint256 royaltyAmount) = cards.royaltyInfo(1, 10_000);
        require(receiver == admin && royaltyAmount == 250, "royaltyInfo mismatch");
    }

    function testERC1271MultisigIssuerAndMaliciousReceivers() public {
        // Grant ISSUER_ROLE to a smart-contract ERC-1271 signer.
        MockERC1271Signer multisigIssuer = new MockERC1271Signer(vm.addr(MULTISIG_OWNER_PK));
        bytes32 issuerRole = cards.ISSUER_ROLE();
        vm.prank(admin);
        cards.grantRole(issuerRole, address(multisigIssuer));

        // 1) Reverting receiver rolls back entire mint and preserves cap & claimId.
        RevertingReceiver rejecting = new RevertingReceiver();
        string memory uri = "ipfs://bafybeimultisig/metadata.json";
        MythsealCardsV1.MintClaim memory cReject = _makeClaim(
            keccak256("reject-claim"),
            keccak256("reject-asset"),
            ED_GUANYU,
            address(rejecting),
            uri,
            0,
            1
        );
        bytes memory msSig = _sign(MULTISIG_OWNER_PK, cards.hashMintClaim(cReject));
        vm.expectRevert(bytes("REJECT_CARD"));
        cards.mintWithAuthorization(cReject, uri, address(multisigIssuer), msSig);

        require(cards.edition(ED_GUANYU).mintedEver == 0, "cap leaked on failed receiver");
        require(!cards.usedClaims(cReject.claimId), "claim consumed on revert");

        // 2) Reentrant receiver sees genesis metadata before callback and is blocked from reentering.
        ReentrantReceiver attacker = new ReentrantReceiver(cards);
        MythsealCardsV1.MintClaim memory c1 = _makeClaim(
            keccak256("reenter-claim-1"),
            keccak256("reenter-asset-1"),
            ED_WUKONG,
            address(attacker),
            uri,
            40,
            1
        );
        MythsealCardsV1.MintClaim memory c2 = _makeClaim(
            keccak256("reenter-claim-2"),
            keccak256("reenter-asset-2"),
            ED_WUKONG,
            address(attacker),
            uri,
            40,
            1
        );
        bytes memory sig1 = _sign(MULTISIG_OWNER_PK, cards.hashMintClaim(c1));
        bytes memory sig2 = _sign(MULTISIG_OWNER_PK, cards.hashMintClaim(c2));
        attacker.arm(c2, uri, address(multisigIssuer), sig2);

        cards.mintWithAuthorization(c1, uri, address(multisigIssuer), sig1);
        require(attacker.observedGenesisInCallback(), "genesis state missing during callback");
        require(attacker.reentrancyBlocked(), "reentrancy was not blocked");
        require(cards.edition(ED_WUKONG).mintedEver == 1, "unexpected extra mint");
    }

    function testFuzzEditionCapNeverExceeded(uint8 attempts, uint32 xp) public {
        uint256 count = uint256(attempts % 6) + 1;
        uint8 level = uint8((xp % 5) + 1);
        string memory uri = "ipfs://bafybeifuzz/metadata.json";
        uint256 successes = 0;

        for (uint256 i = 0; i < count; i++) {
            MythsealCardsV1.MintClaim memory c = _makeClaim(
                keccak256(abi.encodePacked("fuzz-claim", attempts, i)),
                keccak256(abi.encodePacked("fuzz-asset", attempts, i)),
                ED_WUKONG,
                playerA,
                uri,
                xp,
                level
            );
            bytes memory sig = _sign(ISSUER_PK, cards.hashMintClaim(c));
            if (cards.edition(ED_WUKONG).mintedEver < 2) {
                cards.mintWithAuthorization(c, uri, issuer, sig);
                successes += 1;
            } else {
                vm.expectRevert(abi.encodeWithSelector(MythsealCardsV1.EditionCapReached.selector, ED_WUKONG, uint32(2)));
                cards.mintWithAuthorization(c, uri, issuer, sig);
            }
        }
        require(cards.edition(ED_WUKONG).mintedEver <= cards.edition(ED_WUKONG).cap, "cap invariant broken");
        require(cards.totalMintedEver() <= cards.totalReleaseCap(), "release cap invariant broken");
        require(successes == (count < 2 ? count : 2), "unexpected success count");
    }
}
