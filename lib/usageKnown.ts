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
  "0xcac520187dfa49f74a383bc61be4db982eed1abdb20e1236122125ddfc8f000f", // 68686666 basket buy (user)
  "0x10a848c1dfdcaf424bc3220ab778b1d8f3716ee6815d1ef73a62cd8502ac4dff", // 68699026 basket buy (user)
  "0x893f76143f1e84d7045bca776d3c6b3a5ae3480e3f1dfd42aea27f1203211705", // 68703256 basket buy (user)
  "0xd7fc512150569ac686a285c81da642c58b5ff6f367085b0e551afbec695376d3", // 68703755 basket buy (user)
  "0x60c22aa1f2c13157979c3b1b18132f22adeb1cc3e79279c2d8b3b70d2754fb66", // 68706353 basket buy (user)
  "0xe858181b01e357c86cba977109ffcaf8c43abf6596f10b2e6c650ef84ad36cd8", // 68708521 basket buy (user)
  "0x1b353e67612ce8e326ff1ee62d0ad46a675eae657b7d01c57a9ab78d582a6597", // 68710106 basket buy (user)
  "0xce0c97df28a3c2ea8c978f824d4b89cfe0e812c1d1c8cbf9baef0ac5931ab63d", // 68710409 basket buy (user)
  "0xc22edb6937fdd812da16ccbce41ee3ec4fd40c39f0cdef49d4ac5dbeb443ef64", // 68711356 basket buy (user)
  "0x926cdc8b56fc98e9c97aff048e39cf32565f25371e82da504576fdbbea10f524", // 68711532 basket buy (user)
  "0x0975825a4a5a3c502aa5b9608a624c983eceee9977dee8cfab5dfb2538656d2d", // 68711731 basket buy (user)
  "0xcbaa6f3aafcaca99a43c13eaf34abc84bc4a952713a965aba0d432df05101175", // 68712421 basket buy (user)
  "0xc22cd7c14cfb9cffdf2bc2400c71b37a28e81c735d6a23d81dc824500af4ebe4", // 68715172 basket buy (user)
  "0x98289c4e520b1d722e3c058254f0d1613588ad093cb6196b0737e7d52b64089b", // 68715188 basket buy (user)
  "0x5c38033d3d94ff8326228b9692a75d21db50d7c8dd4755e2f66941681f28de60", // 68715629 basket buy (user)
  "0x654415e8a6739bb33577be3d658e9a25884d4a4e70afab99eab597fdcaea8145", // 68716930 basket buy (user)
  "0x985b75eaeae15ecfb6712eac77e141a0d776f109f6edc7c4c0c69f7cf372c34d", // 68718503 basket buy (user)
  "0xf7b64c3752f4e3ca91d649a7124847f07af4315b76d4550ed04ce9ca29563073", // 68718625 basket buy (user)
  "0xffb0b9f51285db882a0a690a85b30b950c74ac962e9464f261c7a20974fcc6b1", // 68718755 basket buy (user)
  "0x64d684057046f23594fd4f48d27fa55e95a6c5856c1c17c629e312780ceda016", // 68720009 basket buy (user)
  "0x9205573009acc9aa5af26152314d7ed746f45bac2b49c6c785707f3dd4b39fd7", // 68720340 basket buy (user)
  "0xb8f2e14bdf0ac8629511d3690f7a5f9440bafe9a00282a64c082ac5788d93c63", // 68720841 basket buy (user)
  "0xcb79619a210608e400036fd36ca115bea119599a0982f7c735c816729393dc7d", // 68721110 basket buy (user)
  "0x566ff6ed8c2c42fb6228ec95bad6728a4d3ae200bb36fd869d16465ce57d5a4f", // 68721215 basket buy (user)
  "0xc3bf28055f023f9274a949f32ebfe3a03a262f4f83e68611c2b8bd4ac62d6a4f", // 68721317 basket buy (user)
  "0x019d9f1767903a8d9cac928c6ea44d49d46444e3805da50f5ed3bf1f7bebbbf3", // 68721955 basket buy (user)
  "0x4a5257ecf55842c759e3e34ffa8a2946a2615d59ac3d6e21567b56da95c3d5dc", // 68723059 basket buy (user)
  "0x73f8f7af31d5781b560e0f19bc34464a9499ab473ef69d9c21effc1b7ea467b0", // 68722859 basket buy (user)
  "0xc4c004cff48243aef92cafe9acd4688e7f8d62aa5077dc95cefce9eb9c95bbc4", // 68723769 basket buy (user)
  "0xe99db21a0b5c17a5a099eab81ec8fd4a8e0081a1be3d4ed1d74c39bbe193fd1b", // 68724430 basket buy (user)
  "0x703c0aa0f4cedd8f1fbfe03952bf322f4190545c9c5108b4bcdacb8be07a796b", // 68724674 basket buy (user)
  "0xe5580978cebab0f14e52cd59a69a4e127e6a58c5b8a408f399ff904cb7e3ae5e", // 68730149 basket buy (user)
  "0xb3b046f41fba019cb108e60e10d48b784b69d288778683c0b7a5001ffb6b86ae", // 68730774 basket buy (user)
  "0x0fc3e89bc8bd27c88a953d2b6d5b28474e815a3de100eb199c83e56adbb861b7", // 68731234 basket buy (user)
  "0x5e844b9c57693ac8a797520caebfc4e51635ff66394431457063e7cfab0ad6ac", // 68732509 basket buy (user)
  "0xd93a6768413dd8d46b4365b0774ed109d358f3a0ae60c82531e8f43931b647d3", // 68733105 basket buy (user)
  "0xcf69a27b0d0d13505abdd893365efb18dc622d21567a52746a902b08f3e1dc2d", // 68734775 basket buy (user)
  "0xa92af177c1212d49bb3a612c58c0d6bc018ccdd4546a6cf68008161575b92ddd", // 68738032 basket buy (user)
  "0xc652d754ae6db8e4da48a18537b13ad8f357c2ab47efa562fa54c9455a86f843", // 68745365 basket buy (user)
  "0x531701fa005dcaedab0b25e844589e6f3f87532c4410ee4f79414eb83a9ca252", // 68765108 basket buy (user)
];
