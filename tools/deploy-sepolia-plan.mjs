/** Zero-secret dry-run planner for Base Sepolia (chainId 84532) MythsealCardsV1 pilot deployment.
 * Never reads private keys, never broadcasts transactions, and refuses mainnet (8453). */
import { getAddress } from 'viem';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { keccak256String } from '../server/collectible-protocol.mjs';

export const BASE_SEPOLIA_CHAIN_ID = 84532;
export const BASE_SEPOLIA_RPC = 'https://sepolia.base.org';
export const BASE_MAINNET_CHAIN_ID = 8453;

export const PILOT_EDITIONS = Object.freeze([
  Object.freeze({
    editionId: 'pilot-sepolia-wukong-v1',
    templateId: 'wukong',
    artManifestUri: 'ipfs://bafybeipilotwukongmanifestv1',
    cap: 100,
  }),
  Object.freeze({
    editionId: 'pilot-sepolia-guanyu-v1',
    templateId: 'guanyu',
    artManifestUri: 'ipfs://bafybeipilotguanyumanifestv1',
    cap: 100,
  }),
]);

export function buildSepoliaDeployPlan({ chainId = BASE_SEPOLIA_CHAIN_ID, admin, guardian, issuer, publisher }) {
  const numericChain = Number(chainId);
  if (numericChain === BASE_MAINNET_CHAIN_ID) {
    throw new Error('BLOCKED: Mainnet (8453) deployment is forbidden by this testnet pilot planner.');
  }
  if (numericChain !== BASE_SEPOLIA_CHAIN_ID) {
    throw new Error(`BLOCKED: Expected Base Sepolia chainId ${BASE_SEPOLIA_CHAIN_ID}, got ${chainId}.`);
  }
  const roles = {
    admin: getAddress(admin),
    guardian: getAddress(guardian),
    issuer: getAddress(issuer),
    publisher: getAddress(publisher),
  };
  if (roles.issuer === roles.publisher) {
    throw new Error('BLOCKED: ISSUER_ROLE and PUBLISHER_ROLE must use distinct keys.');
  }
  if (roles.admin === roles.issuer || roles.admin === roles.publisher) {
    throw new Error('BLOCKED: DEFAULT_ADMIN_ROLE must stay separate from hot ISSUER/PUBLISHER signers.');
  }

  const sealedEditions = PILOT_EDITIONS.map(ed => ({
    ...ed,
    editionIdHash: keccak256String(ed.editionId),
    templateIdHash: keccak256String(ed.templateId),
    artManifestHash: keccak256String(ed.artManifestUri),
  }));

  return {
    mode: 'dry-run',
    network: 'base-sepolia',
    chainId: BASE_SEPOLIA_CHAIN_ID,
    rpcUrl: BASE_SEPOLIA_RPC,
    contract: 'MythsealCardsV1',
    name: 'Mythseal Collectible Cards (Sepolia Pilot)',
    symbol: 'MYTHSEAL-PILOT',
    adminDelaySeconds: 86400,
    royaltyBps: 0,
    roles,
    totalReleaseCap: sealedEditions.reduce((sum, e) => sum + e.cap, 0),
    editions: sealedEditions,
    commandTemplate: [
      'forge script --root contracts script/DeployMythsealCardsV1.s.sol:DeployMythsealCardsV1',
      `--rpc-url ${BASE_SEPOLIA_RPC}`,
      '--chain-id 84532',
      '--account <foundry-keystore-alias>',
      '# Add --broadcast --verify ONLY after owner approves testnet launch',
    ].join(' '),
  };
}

function main(argv) {
  const { values } = parseArgs({
    args: argv,
    strict: true,
    options: {
      admin: { type: 'string' },
      guardian: { type: 'string' },
      issuer: { type: 'string' },
      publisher: { type: 'string' },
      'chain-id': { type: 'string', default: String(BASE_SEPOLIA_CHAIN_ID) },
    },
  });
  const plan = buildSepoliaDeployPlan({
    chainId: Number(values['chain-id']),
    admin: values.admin,
    guardian: values.guardian,
    issuer: values.issuer,
    publisher: values.publisher,
  });
  console.log(JSON.stringify(plan, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
