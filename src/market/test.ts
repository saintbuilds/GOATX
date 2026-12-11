import { getInstruments } from "../okx-client";
import { moduleHeader } from "../ui/theme";

async function main() {
  console.log("\n" + moduleHeader("GOATX OKX CONNECTION", "OKX USDT-M SWAP · CONNECTION CHECK"));
  try {
    const symbols = await getInstruments();

    console.log("Connection: ONLINE");
    console.log("Futures USDT pairs:", symbols.length);
    console.log("Sample pairs:");

    symbols.slice(0, 15).forEach((s: any) => {
      console.log("-", s.symbol);
    });

  } catch (error: any) {
    console.log("Connection: FAILED");
    console.log(error.message);
  }
}

main();
