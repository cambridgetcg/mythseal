// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";
import {AccessControlDefaultAdminRules} from "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC4906} from "@openzeppelin/contracts/interfaces/IERC4906.sol";
import {IERC165} from "@openzeppelin/contracts/interfaces/IERC165.sol";

/// @title MythsealCardsV1
/// @notice Non-proxy, immutable-cap ERC-721 collectible card core for Mythseal (Packet P2).
/// @dev Enforces:
///  - Constructor-sealed edition list with immutable lifetime caps (`mintedEver <= cap`).
///  - Single-use EIP-712 signed issuance (`MintClaim`) bound to chain, contract, unique `claimId`,
///    unique server `assetId`, edition, recipient, initial metadata URI hash, issuer epoch, and deadline.
///  - Sequenced, hash-chained EIP-712 growth checkpoints (`GrowthCheckpoint`) with ERC-4906 notifications.
///  - Strict role separation: DEFAULT_ADMIN_ROLE (delayed handover), ISSUER_ROLE, PUBLISHER_ROLE, GUARDIAN_ROLE.
///  - Standard ERC-721 holder transfers remain unblocked even while issuance/checkpoints are paused,
///    and transfers never reset or alter a card's identity or growth record.
contract MythsealCardsV1 is
    ERC721,
    ERC2981,
    AccessControlDefaultAdminRules,
    EIP712,
    ReentrancyGuard,
    IERC4906
{
    bytes4 private constant ERC4906_INTERFACE_ID = bytes4(0x49064906);
    uint8 public constant MAX_LEVEL = 5;
    uint96 public constant MAX_ROYALTY_BPS = 500; // 5% ceiling; ERC-2981 reporting only (no ERC-721C lock).

    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");
    bytes32 public constant PUBLISHER_ROLE = keccak256("PUBLISHER_ROLE");
    bytes32 public constant GUARDIAN_ROLE = keccak256("GUARDIAN_ROLE");

    bytes32 public constant MINT_CLAIM_TYPEHASH = keccak256(
        "MintClaim(bytes32 claimId,bytes32 assetId,bytes32 editionId,address recipient,bytes32 initialMetadataUriHash,bytes32 genesisDigest,uint32 initialXp,uint8 initialLevel,bytes32 rulesHash,uint64 issuerEpoch,uint64 deadline)"
    );

    bytes32 public constant GROWTH_CHECKPOINT_TYPEHASH = keccak256(
        "GrowthCheckpoint(uint256 tokenId,bytes32 editionId,bytes32 assetId,uint32 sequence,bytes32 previousDigest,bytes32 checkpointDigest,bytes32 metadataUriHash,uint32 xp,uint8 level,bytes32 rulesHash,uint64 publisherEpoch,uint64 deadline)"
    );

    struct EditionInput {
        bytes32 editionId;
        bytes32 templateId;
        bytes32 artManifestHash;
        uint32 cap;
    }

    struct Edition {
        bytes32 templateId;
        bytes32 artManifestHash;
        uint32 cap;
        uint32 mintedEver;
        bool isSealed;
    }

    struct CardRecord {
        bytes32 editionId;
        bytes32 assetId;
        bytes32 latestDigest;
        bytes32 rulesHash;
        uint32 xp;
        uint8 level;
        uint32 sequence;
    }

    struct MintClaim {
        bytes32 claimId;
        bytes32 assetId;
        bytes32 editionId;
        address recipient;
        bytes32 initialMetadataUriHash;
        bytes32 genesisDigest;
        uint32 initialXp;
        uint8 initialLevel;
        bytes32 rulesHash;
        uint64 issuerEpoch;
        uint64 deadline;
    }

    struct GrowthCheckpoint {
        uint256 tokenId;
        bytes32 editionId;
        bytes32 assetId;
        uint32 sequence;
        bytes32 previousDigest;
        bytes32 checkpointDigest;
        bytes32 metadataUriHash;
        uint32 xp;
        uint8 level;
        bytes32 rulesHash;
        uint64 publisherEpoch;
        uint64 deadline;
    }

    uint64 public immutable totalReleaseCap;
    uint64 public totalMintedEver;
    uint256 public nextTokenId;

    uint64 public issuerEpoch = 1;
    uint64 public publisherEpoch = 1;
    bool public issuancePaused;
    bool public checkpointsPaused;

    mapping(bytes32 editionId => Edition) private _editions;
    mapping(bytes32 claimId => bool) public usedClaims;
    mapping(bytes32 assetId => uint256) public assetToToken;
    mapping(uint256 tokenId => CardRecord) private _records;
    mapping(uint256 tokenId => string) private _tokenURIs;

    event EditionSealed(
        bytes32 indexed editionId,
        bytes32 indexed templateId,
        bytes32 artManifestHash,
        uint32 cap
    );
    event CardMinted(
        uint256 indexed tokenId,
        bytes32 indexed editionId,
        bytes32 indexed assetId,
        address recipient,
        uint32 initialXp,
        uint8 initialLevel,
        bytes32 genesisDigest,
        string initialUri
    );
    event CheckpointPublished(
        uint256 indexed tokenId,
        bytes32 indexed editionId,
        bytes32 indexed assetId,
        uint32 sequence,
        uint32 xp,
        uint8 level,
        bytes32 previousDigest,
        bytes32 checkpointDigest,
        bytes32 rulesHash,
        string uri
    );
    event IssuancePauseChanged(bool paused, address indexed actor);
    event CheckpointsPauseChanged(bool paused, address indexed actor);
    event IssuerEpochBumped(uint64 indexed newEpoch, address indexed actor);
    event PublisherEpochBumped(uint64 indexed newEpoch, address indexed actor);
    event DefaultRoyaltyUpdated(address indexed receiver, uint96 feeBps);

    error EmptyEditions();
    error InvalidEdition(bytes32 editionId);
    error DuplicateEdition(bytes32 editionId);
    error UnknownEdition(bytes32 editionId);
    error EditionCapReached(bytes32 editionId, uint32 cap);
    error ZeroAddress();
    error ZeroCommitment();
    error EmptyUri();
    error UriHashMismatch();
    error InvalidLevel(uint8 level);
    error IssuancePaused();
    error CheckpointsPaused();
    error AuthorizationExpired(uint64 deadline, uint256 currentTimestamp);
    error StaleSignerEpoch(uint64 provided, uint64 current);
    error UnauthorizedSigner(address signer, bytes32 requiredRole);
    error InvalidSignature();
    error ClaimAlreadyUsed(bytes32 claimId);
    error AssetAlreadyMinted(bytes32 assetId);
    error CardIdentityMismatch(uint256 tokenId);
    error InvalidCheckpointSequence(uint32 provided, uint32 expected);
    error PreviousDigestMismatch(bytes32 provided, bytes32 expected);
    error RoyaltyTooHigh(uint96 feeBps, uint96 maxFeeBps);
    error UnauthorizedEmergencyActor(address actor);

    constructor(
        string memory name_,
        string memory symbol_,
        uint48 initialAdminDelay_,
        address initialAdmin_,
        address initialGuardian_,
        address royaltyReceiver_,
        uint96 royaltyFeeBps_,
        EditionInput[] memory editionsInput_
    )
        ERC721(name_, symbol_)
        AccessControlDefaultAdminRules(initialAdminDelay_, initialAdmin_)
        EIP712("MythsealCardsV1", "1")
    {
        if (editionsInput_.length == 0) revert EmptyEditions();
        if (royaltyFeeBps_ > MAX_ROYALTY_BPS) revert RoyaltyTooHigh(royaltyFeeBps_, MAX_ROYALTY_BPS);
        if (royaltyFeeBps_ > 0) {
            if (royaltyReceiver_ == address(0)) revert ZeroAddress();
            _setDefaultRoyalty(royaltyReceiver_, royaltyFeeBps_);
        }
        if (initialGuardian_ != address(0)) {
            _grantRole(GUARDIAN_ROLE, initialGuardian_);
        }

        uint64 releaseTotal = 0;
        for (uint256 i = 0; i < editionsInput_.length; i++) {
            EditionInput memory item = editionsInput_[i];
            if (
                item.editionId == bytes32(0) ||
                item.templateId == bytes32(0) ||
                item.artManifestHash == bytes32(0) ||
                item.cap == 0
            ) {
                revert InvalidEdition(item.editionId);
            }
            if (_editions[item.editionId].isSealed) {
                revert DuplicateEdition(item.editionId);
            }
            _editions[item.editionId] = Edition({
                templateId: item.templateId,
                artManifestHash: item.artManifestHash,
                cap: item.cap,
                mintedEver: 0,
                isSealed: true
            });
            releaseTotal += item.cap;
            emit EditionSealed(item.editionId, item.templateId, item.artManifestHash, item.cap);
        }
        totalReleaseCap = releaseTotal;
    }

    function edition(bytes32 editionId) external view returns (Edition memory) {
        return _editions[editionId];
    }

    function cardRecord(uint256 tokenId) external view returns (CardRecord memory) {
        _requireOwned(tokenId);
        return _records[tokenId];
    }

    function tokenEdition(uint256 tokenId) external view returns (bytes32) {
        _requireOwned(tokenId);
        return _records[tokenId].editionId;
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return _tokenURIs[tokenId];
    }

    function domainSeparatorV4() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function hashMintClaim(MintClaim calldata claim) public view returns (bytes32) {
        bytes memory head = abi.encode(
            MINT_CLAIM_TYPEHASH,
            claim.claimId,
            claim.assetId,
            claim.editionId,
            claim.recipient,
            claim.initialMetadataUriHash
        );
        bytes memory tail = abi.encode(
            claim.genesisDigest,
            claim.initialXp,
            claim.initialLevel,
            claim.rulesHash,
            claim.issuerEpoch,
            claim.deadline
        );
        return _hashTypedDataV4(keccak256(bytes.concat(head, tail)));
    }

    function hashGrowthCheckpoint(GrowthCheckpoint calldata cp) public view returns (bytes32) {
        bytes memory head = abi.encode(
            GROWTH_CHECKPOINT_TYPEHASH,
            cp.tokenId,
            cp.editionId,
            cp.assetId,
            cp.sequence,
            cp.previousDigest
        );
        bytes memory tail = abi.encode(
            cp.checkpointDigest,
            cp.metadataUriHash,
            cp.xp,
            cp.level,
            cp.rulesHash,
            cp.publisherEpoch,
            cp.deadline
        );
        return _hashTypedDataV4(keccak256(bytes.concat(head, tail)));
    }

    /// @notice Mints one collectible card from a single-use EIP-712 issuer authorization.
    /// @dev Supports both EOA and ERC-1271 smart-contract/multisig signers via SignatureChecker.
    ///      All accounting, claim consumption, and genesis record writes complete BEFORE `_safeMint`.
    function mintWithAuthorization(
        MintClaim calldata claim,
        string calldata initialUri,
        address signer,
        bytes calldata signature
    ) external nonReentrant returns (uint256 tokenId) {
        if (issuancePaused) revert IssuancePaused();
        if (block.timestamp > claim.deadline) revert AuthorizationExpired(claim.deadline, block.timestamp);
        if (claim.issuerEpoch != issuerEpoch) revert StaleSignerEpoch(claim.issuerEpoch, issuerEpoch);
        if (!hasRole(ISSUER_ROLE, signer)) revert UnauthorizedSigner(signer, ISSUER_ROLE);
        if (claim.claimId == bytes32(0) || usedClaims[claim.claimId]) revert ClaimAlreadyUsed(claim.claimId);
        if (claim.assetId == bytes32(0) || assetToToken[claim.assetId] != 0) revert AssetAlreadyMinted(claim.assetId);
        if (claim.recipient == address(0)) revert ZeroAddress();
        if (claim.initialLevel < 1 || claim.initialLevel > MAX_LEVEL) revert InvalidLevel(claim.initialLevel);
        if (claim.genesisDigest == bytes32(0) || claim.rulesHash == bytes32(0)) revert ZeroCommitment();
        if (bytes(initialUri).length == 0) revert EmptyUri();
        if (keccak256(bytes(initialUri)) != claim.initialMetadataUriHash) revert UriHashMismatch();

        Edition storage ed = _editions[claim.editionId];
        if (!ed.isSealed) revert UnknownEdition(claim.editionId);
        if (ed.mintedEver >= ed.cap) revert EditionCapReached(claim.editionId, ed.cap);

        bytes32 digest = hashMintClaim(claim);
        if (!SignatureChecker.isValidSignatureNow(signer, digest, signature)) revert InvalidSignature();

        // Effects BEFORE external receiver callback (_safeMint).
        usedClaims[claim.claimId] = true;
        ed.mintedEver += 1;
        totalMintedEver += 1;
        tokenId = ++nextTokenId;
        assetToToken[claim.assetId] = tokenId;
        _records[tokenId] = CardRecord({
            editionId: claim.editionId,
            assetId: claim.assetId,
            latestDigest: claim.genesisDigest,
            rulesHash: claim.rulesHash,
            xp: claim.initialXp,
            level: claim.initialLevel,
            sequence: 0
        });
        _tokenURIs[tokenId] = initialUri;

        // Per ERC-4906 guidance, mint emits CardMinted/Transfer rather than MetadataUpdate.
        emit CardMinted(
            tokenId,
            claim.editionId,
            claim.assetId,
            claim.recipient,
            claim.initialXp,
            claim.initialLevel,
            claim.genesisDigest,
            initialUri
        );

        _safeMint(claim.recipient, tokenId);
    }

    /// @notice Advances a card's sequenced, hash-chained growth checkpoint and emits ERC-4906 MetadataUpdate.
    function publishCheckpoint(
        GrowthCheckpoint calldata cp,
        string calldata newUri,
        address signer,
        bytes calldata signature
    ) external nonReentrant {
        if (checkpointsPaused) revert CheckpointsPaused();
        if (block.timestamp > cp.deadline) revert AuthorizationExpired(cp.deadline, block.timestamp);
        if (cp.publisherEpoch != publisherEpoch) revert StaleSignerEpoch(cp.publisherEpoch, publisherEpoch);
        if (!hasRole(PUBLISHER_ROLE, signer)) revert UnauthorizedSigner(signer, PUBLISHER_ROLE);

        _requireOwned(cp.tokenId);
        CardRecord storage rec = _records[cp.tokenId];
        if (cp.editionId != rec.editionId || cp.assetId != rec.assetId) {
            revert CardIdentityMismatch(cp.tokenId);
        }
        if (cp.sequence != rec.sequence + 1) {
            revert InvalidCheckpointSequence(cp.sequence, rec.sequence + 1);
        }
        if (cp.previousDigest != rec.latestDigest) {
            revert PreviousDigestMismatch(cp.previousDigest, rec.latestDigest);
        }
        if (cp.checkpointDigest == bytes32(0) || cp.rulesHash == bytes32(0)) revert ZeroCommitment();
        if (cp.level < 1 || cp.level > MAX_LEVEL) revert InvalidLevel(cp.level);
        if (bytes(newUri).length == 0) revert EmptyUri();
        if (keccak256(bytes(newUri)) != cp.metadataUriHash) revert UriHashMismatch();

        bytes32 digest = hashGrowthCheckpoint(cp);
        if (!SignatureChecker.isValidSignatureNow(signer, digest, signature)) revert InvalidSignature();

        _applyCheckpoint(cp, newUri);
    }

    function _applyCheckpoint(GrowthCheckpoint calldata cp, string calldata newUri) internal {
        CardRecord storage rec = _records[cp.tokenId];
        rec.xp = cp.xp;
        rec.level = cp.level;
        rec.sequence = cp.sequence;
        rec.latestDigest = cp.checkpointDigest;
        rec.rulesHash = cp.rulesHash;
        _tokenURIs[cp.tokenId] = newUri;

        emit CheckpointPublished(
            cp.tokenId,
            cp.editionId,
            cp.assetId,
            cp.sequence,
            cp.xp,
            cp.level,
            cp.previousDigest,
            cp.checkpointDigest,
            cp.rulesHash,
            newUri
        );
        emit MetadataUpdate(cp.tokenId);
    }

    function pauseIssuance() external {
        _requireGuardianOrAdmin();
        issuancePaused = true;
        emit IssuancePauseChanged(true, msg.sender);
    }

    function unpauseIssuance() external onlyRole(DEFAULT_ADMIN_ROLE) {
        issuancePaused = false;
        emit IssuancePauseChanged(false, msg.sender);
    }

    function pauseCheckpoints() external {
        _requireGuardianOrAdmin();
        checkpointsPaused = true;
        emit CheckpointsPauseChanged(true, msg.sender);
    }

    function unpauseCheckpoints() external onlyRole(DEFAULT_ADMIN_ROLE) {
        checkpointsPaused = false;
        emit CheckpointsPauseChanged(false, msg.sender);
    }

    /// @notice Immediately invalidates all unconsumed MintClaims signed for earlier epochs.
    function bumpIssuerEpoch() external {
        _requireGuardianOrAdmin();
        uint64 next = ++issuerEpoch;
        emit IssuerEpochBumped(next, msg.sender);
    }

    /// @notice Immediately invalidates all unconsumed GrowthCheckpoints signed for earlier epochs.
    function bumpPublisherEpoch() external {
        _requireGuardianOrAdmin();
        uint64 next = ++publisherEpoch;
        emit PublisherEpochBumped(next, msg.sender);
    }

    function setDefaultRoyalty(address receiver, uint96 feeBps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (feeBps > MAX_ROYALTY_BPS) revert RoyaltyTooHigh(feeBps, MAX_ROYALTY_BPS);
        if (feeBps == 0) {
            _deleteDefaultRoyalty();
            emit DefaultRoyaltyUpdated(address(0), 0);
            return;
        }
        if (receiver == address(0)) revert ZeroAddress();
        _setDefaultRoyalty(receiver, feeBps);
        emit DefaultRoyaltyUpdated(receiver, feeBps);
    }

    function _requireGuardianOrAdmin() internal view {
        if (!hasRole(GUARDIAN_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert UnauthorizedEmergencyActor(msg.sender);
        }
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721, ERC2981, AccessControlDefaultAdminRules, IERC165)
        returns (bool)
    {
        return interfaceId == ERC4906_INTERFACE_ID || super.supportsInterface(interfaceId);
    }
}
