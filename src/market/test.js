"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const okx_client_1 = require("../okx-client");
const theme_1 = require("../ui/theme");
async function main() {
    console.log("\n" + (0, theme_1.moduleHeader)("GOATX OKX CONNECTION", "OKX USDT-M SWAP · CONNECTION CHECK"));
    try {
        const symbols = await (0, okx_client_1.getInstruments)();
        console.log("Connection: ONLINE");
        console.log("Futures USDT pairs:", symbols.length);
        console.log("Sample pairs:");
        symbols.slice(0, 15).forEach((s) => {
            console.log("-", s.symbol);
        });
    }
    catch (error) {
        console.log("Connection: FAILED");
        console.log(error.message);
    }
}
main();
//# sourceMappingURL=test.js.map