/**
 * Networks people can bridge from. A fixed list on purpose: the contract a wallet may send to or approve is read from
 * here, never from an API answer. Every `contract` matched the LiFiDiamond in LI.FI's GitHub (lifinance/contracts,
 * deployments/) on Dec 23, 2026. Each one
 * also gave a route to Base that passed checkBridgeTx that day. To add a network, check both first.
 */
export type BridgeChain = {
  id: number;
  name: string;
  coin: string;
  coinName: string;
  /** LI.FI's contract on this network: the only tx target and the only approved spender. */
  contract: `0x${string}`;
  explorer: string;
  rpcs: string[];
  /** The network's own coin, when it isn't the zero address. */
  native?: `0x${string}`;
};

export const BRIDGE_CHAINS: BridgeChain[] = [
  {"id": 1, "name": "Ethereum", "coin": "ETH", "coinName": "ETH", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://etherscan.io", "rpcs": ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"]},
  {"id": 42161, "name": "Arbitrum", "coin": "ETH", "coinName": "ETH", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://arbiscan.io", "rpcs": ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org"]},
  {"id": 4663, "name": "Robinhood Chain", "coin": "ETH", "coinName": "ETH", "contract": "0xB477751B76CF82d00a686A1232f5fCD772414Af3", "explorer": "https://robin.etherscan.io", "rpcs": ["https://rpc.mainnet.chain.robinhood.com/"]},
  {"id": 999, "name": "HyperEVM", "coin": "HYPE", "coinName": "HYPE", "contract": "0x0a0758d937d1059c356D4714e57F5df0239bce1A", "explorer": "https://hyperevmscan.io", "rpcs": ["https://rpc.hyperliquid.xyz/evm", "https://rpc.hyperlend.finance", "https://hyperliquid-json-rpc.stakely.io"]},
  {"id": 143, "name": "Monad", "coin": "MON", "coinName": "Monad", "contract": "0x026F252016A7C47CDEf1F05a3Fc9E20C92a49C37", "explorer": "https://monadscan.com", "rpcs": ["https://rpc.monad.xyz", "https://rpc1.monad.xyz", "https://rpc2.monad.xyz"]},
  {"id": 56, "name": "BNB Chain", "coin": "BNB", "coinName": "BNB", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://bscscan.com", "rpcs": ["https://bsc-dataseed.binance.org", "https://bsc-dataseed.bnbchain.org", "https://bsc-rpc.publicnode.com"]},
  {"id": 10, "name": "Optimism", "coin": "ETH", "coinName": "ETH", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://optimistic.etherscan.io", "rpcs": ["https://mainnet.optimism.io/", "https://optimism-rpc.publicnode.com"]},
  {"id": 137, "name": "Polygon", "coin": "POL", "coinName": "Polygon Ecosystem Token", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://polygonscan.com", "rpcs": ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"]},
  {"id": 43114, "name": "Avalanche", "coin": "AVAX", "coinName": "AVAX", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://snowtrace.io", "rpcs": ["https://api.avax.network/ext/bc/C/rpc", "https://avalanche-c-chain-rpc.publicnode.com", "https://avalanche.drpc.org"]},
  {"id": 100, "name": "Gnosis", "coin": "xDAI", "coinName": "xDAI Native Token", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://gnosis.blockscout.com", "rpcs": ["https://rpc.gnosischain.com", "https://gnosis-rpc.publicnode.com", "https://gnosis.drpc.org"]},
  {"id": 1088, "name": "Metis", "coin": "METIS", "coinName": "METIS", "contract": "0x24ca98fB6972F5eE05f0dB00595c7f68D9FaFd68", "explorer": "https://andromeda-explorer.metis.io", "rpcs": ["https://metis-public.nodies.app", "https://andromeda.metis.io", "https://metis.drpc.org"]},
  {"id": 130, "name": "Unichain", "coin": "ETH", "coinName": "ETH", "contract": "0x864b314D4C5a0399368609581d3E8933a63b9232", "explorer": "https://unichain.blockscout.com", "rpcs": ["https://mainnet.unichain.org"]},
  {"id": 13371, "name": "Immutable zkEVM", "coin": "IMX", "coinName": "IMX", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://explorer.immutable.com", "rpcs": ["https://rpc.immutable.com/", "https://immutable-zkevm.drpc.org"]},
  {"id": 146, "name": "Sonic", "coin": "S", "coinName": "S", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://explorer.soniclabs.com", "rpcs": ["https://rpc.soniclabs.com", "https://sonic.drpc.org"]},
  {"id": 1672, "name": "Pharos Mainnet", "coin": "PROS", "coinName": "Pharos", "contract": "0xFf70F4A1d11995621854F3692acF286d8aCd04b2", "explorer": "https://www.pharosscan.xyz", "rpcs": ["https://rpc.pharos.xyz"]},
  {"id": 1776, "name": "Injective", "coin": "INJ", "coinName": "Injective", "contract": "0xeCeC3970Ca674278DA8D9B1c484ACaF6B20181F5", "explorer": "https://blockscout.injective.network", "rpcs": ["https://sentry.evm-rpc.injective.network"]},
  {"id": 1868, "name": "Soneium", "coin": "ETH", "coinName": "ETH", "contract": "0x864b314D4C5a0399368609581d3E8933a63b9232", "explorer": "https://soneium.blockscout.com", "rpcs": ["https://rpc.soneium.org/"]},
  {"id": 196, "name": "XLayer", "coin": "OKB", "coinName": "OKB", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://www.oklink.com/xlayer", "rpcs": ["https://rpc.xlayer.tech/", "https://xlayerrpc.okx.com"]},
  {"id": 2020, "name": "Ronin", "coin": "RON", "coinName": "Ronin", "contract": "0x452Cf1B8597E6319Cd21abd847312bF17E26d8d1", "explorer": "https://app.roninchain.com", "rpcs": ["https://api.roninchain.com/rpc"]},
  {"id": 25, "name": "Cronos", "coin": "CRO", "coinName": "CRO", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://explorer.cronos.org", "rpcs": ["https://evm.cronos.org", "https://cronos.drpc.org"]},
  {"id": 2818, "name": "Morph", "coin": "ETH", "coinName": "ETH", "contract": "0xF7aB42D00D2399f8A4Fba2F15466Be40709fe307", "explorer": "https://explorer.morph.network", "rpcs": ["https://rpc.morph.network"]},
  {"id": 324, "name": "zkSync", "coin": "ETH", "coinName": "ETH", "contract": "0x341e94069f53234fe6dabef707ad424830525715", "explorer": "https://explorer.zksync.io", "rpcs": ["https://mainnet.era.zksync.io"]},
  {"id": 33139, "name": "Apechain", "coin": "APE", "coinName": "APE", "contract": "0x2dea447e7dc6cd2f10b31bF10dCB30F87E838417", "explorer": "https://apescan.io", "rpcs": ["https://rpc.apechain.com"]},
  {"id": 34443, "name": "Mode", "coin": "ETH", "coinName": "ETH", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://explorer.mode.network", "rpcs": ["https://mode.drpc.org"]},
  {"id": 4326, "name": "MegaETH", "coin": "ETH", "coinName": "ETH", "contract": "0x026F252016A7C47CDEf1F05a3Fc9E20C92a49C37", "explorer": "https://megaeth.blockscout.com", "rpcs": ["https://mainnet.megaeth.com/rpc"]},
  {"id": 480, "name": "World Chain", "coin": "ETH", "coinName": "ETH", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://worldscan.org", "rpcs": ["https://worldchain-mainnet.g.alchemy.com/public"]},
  {"id": 5000, "name": "Mantle", "coin": "MNT", "coinName": "MNT", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://explorer.mantle.xyz", "rpcs": ["https://rpc.mantle.xyz", "https://mantle-rpc.publicnode.com", "https://mantle.drpc.org"]},
  {"id": 5031, "name": "Somnia", "coin": "SOMI", "coinName": "Somnia", "contract": "0x0bc413CAe89C5b3Ba3AA87FB98dCA23425E1828f", "explorer": "https://explorer.somnia.network", "rpcs": ["https://api.infra.mainnet.somnia.network/", "https://somnia-rpc.publicnode.com"]},
  {"id": 534352, "name": "Scroll", "coin": "ETH", "coinName": "ETH", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://scrollscan.com", "rpcs": ["https://rpc.scroll.io", "https://scroll.drpc.org"]},
  {"id": 57073, "name": "Ink", "coin": "ETH", "coinName": "ETH", "contract": "0x864b314D4C5a0399368609581d3E8933a63b9232", "explorer": "https://explorer.inkonchain.com", "rpcs": ["https://rpc-gel.inkonchain.com"]},
  {"id": 59144, "name": "Linea", "coin": "ETH", "coinName": "ETH", "contract": "0xde1e598b81620773454588b85d6b5d4eec32573e", "explorer": "https://lineascan.build", "rpcs": ["https://rpc.linea.build"]},
  {"id": 747474, "name": "Katana", "coin": "ETH", "coinName": "ETH", "contract": "0xC59fe32C9549e3E8B5dCcdAbC45BD287Bd5bA2bc", "explorer": "https://katanascan.com", "rpcs": ["https://rpc.katana.network"]},
  {"id": 80094, "name": "Berachain", "coin": "BERA", "coinName": "BERA", "contract": "0xf909c4Ae16622898b885B89d7F839E0244851c66", "explorer": "https://berascan.com", "rpcs": ["https://rpc.berachain.com"]},
  {"id": 9745, "name": "Plasma", "coin": "XPL", "coinName": "Plasma", "contract": "0x026F252016A7C47CDEf1F05a3Fc9E20C92a49C37", "explorer": "https://plasmascan.to", "rpcs": ["https://rpc.plasma.to"]},
  {"id": 98866, "name": "Plume", "coin": "PLUME", "coinName": "Plume", "contract": "0x6f5C8Bb0C5Fe4ECeAC40EE1C238EaB6bbb29761c", "explorer": "https://explorer.plume.org", "rpcs": ["https://rpc.plume.org"]},
  {"id": 99901, "name": "Elysium", "coin": "HYPE", "coinName": "HYPE", "contract": "0x24E6dA91AA4A8FEe2447F542c92E006243bd6Dc5", "explorer": "https://elysium.kinetiq.xyz/explorer", "rpcs": ["https://rpc.elysium.kinetiq.xyz"]},
  {"id": 42220, "name": "Celo", "coin": "CELO", "coinName": "Celo", "contract": "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE", "explorer": "https://celoscan.io", "rpcs": ["https://forno.celo.org"], "native": "0x471EcE3750Da237f93B8E339c536989b8978a438"},
];
