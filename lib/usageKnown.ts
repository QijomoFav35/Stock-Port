import type { Hex } from "viem";

/**
 * Stock Port txs already confirmed onchain (block, hash, what it was). At boot each one is re-checked with the
 * same rules as a tx the app reports (success, Builder Code, touches a watched contract) before it counts, so
 * /stats shows real numbers right after a deploy instead of 0 while the log scan catches up. Add new ones when
 * convenient; the scan finds every tx anyway, this list only makes them show sooner.
 */
export const KNOWN_TXS: Hex[] = [
  "0x9436ad20a844086c9e43c609d2bc15b699b64ab9a9d7c020d8f8d191d42f5305", // 66456802 Earn deposit
  "0x4f7e13225e10ac0697aa5350a18c1c79114423e0476f58638c9cf0a2959b393e", // 66459758 Earn withdraw
  "0x30afa5d79bd92ebd12a37046d052440d92618bd116f8c25275579cd3aacbe979", // 66470270 Big 7 basket buy
  "0x7017b814ed12449ab7fad38b4d829a634cc0b7c37fe0d038ce074ae3fa9509c4", // 66482432 Buy and borrow: swap
  "0xb61c3c376f3b9026e129cc506be7599df99aa53fd9d52070a83f227ea3323860", // 66482562 Buy and borrow: approve NVDAc
  "0x5e0b0918c461d022c1ec6eb9045b52912e4352a57a371db2cdcbe08243b06ddb", // 66482629 Buy and borrow: deposit
  "0x1cdd5b2bc5a0b9643ae53bbf80b3f264aba739610b3ca2567637153d9a6825df", // 66482743 Buy and borrow: collateral on
  "0xb97d440643699097088b63da48d3c6a6ca2d8b3fced369ab3ba9c9a710357963", // 66482830 Buy and borrow: borrow
  "0x7583168d47d5bdb2df9f40920c724caebdd3f4e64913aad8287dcbc47230a7fb", // 66507043 Earn deposit (permit)
  "0x82c7694e925e203678936cf2e4c2c0a647c4da82fd783de149f8b391a25f3147", // 66511400 Loan Guard: position manager
  "0xc7f4ca9d45c97d09d1289b789345f881095b759b9e46310dd2e3c83164b34ed3", // 66511459 Loan Guard: configure
  "0x0b053b449a4a15b83ef2599d3c121e4c72aa0c5e3caf5bdcf2a87f1b9b49af3b", // 66511599 Loan Guard: fund
  "0xb93b29a801cad1dae7b557452087633da2a75e442275676d7abece6ae1f950d7", // 66530065 Spend Agent: switch on
  "0x94856c8cbdf577bc476ec655275ddf356d9ea991111643758f1fdb3b5d1bd0f2", // 66530104 Spend Agent: position manager
  "0xcac63b7737e523cf26516293c1c270d0eed6cf0dc8113f6b81250e375cb32818", // 66531035 Spend Agent: pay
  "0xfdb32b866e88f1b418799ecb2c8528d1a1d15651d7281cb34e44b3038a2b18ac", // 66535110 Weekend Stop: arm
  "0x32743bdf16f76b579028b5293455b71524a42a7847be57c812926c90f43e6178", // 66675818 Loop 1.5x
  "0x3f838d5c2ad44888a62b7276561409ac9ce790b013527b68b9c3d18b86813ec6", // 66676542 Loop close
  "0x74dd004fb660144abd5a2b949d12116d66b029075a0cc116261025df110a239e", // 66678379 Loan Guard: configure
  "0xd98d08666b5fca8f44f62d1e90fd2ab84de83fadaa3d72fe9180dbdac54935b5", // 66678484 Loan Guard: fund
  "0x84e6940751a0ec2fde345ddf7c1ecd145f6144e290f3376bb2add24b8c723773", // 66751343 Community started (stocksmaxxing)
  "0x9c2fceec106c22802e518bae492e44563819ba6c8527bcd86dab17b41d0c99c1", // 66752023 Big 7 basket buy
];
