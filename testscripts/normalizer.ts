// Prints one barcode lookup, the same one the server runs.
// Run it with:
//   npx tsx testscripts/normalizer.ts 3017624010701
// or with no argument, and it prompts for a barcode.
//
//   ORIGINALS    the raw JSON from each source that was asked
//   NORMALIZED   one flat record per source that had a product
//   FINAL        the record the server would save
//
// The lookup itself is server/src/food/productLookup.ts.

import { config } from "dotenv";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { lookupProduct } from "../server/src/food/productLookup.js";

// Loads GO_UPC_API_KEY from .env.local. Run from the project root.
config({ path: ".env.local", quiet: true });

// Barcode from the command line if one was passed, otherwise a prompt.
async function readBarcode(): Promise<string> {
  let barcode = process.argv[2]?.trim();
  if (!barcode) {
    const readline = createInterface({ input, output });
    try {
      barcode = (await readline.question("Barcode: ")).trim();
    } finally {
      readline.close();
    }
  }

  if (!/^\d+$/.test(barcode)) {
    throw new Error("Barcode must contain digits only.");
  }
  return barcode;
}

// Blank line, title, then a rule. Used for ORIGINALS, NORMALIZED,
// and FINAL so the three sections are easy to spot in a long dump.
function printHeading(title: string) {
  console.log();
  console.log(title);
  console.log("=".repeat(85));
}

// depth: null prints nested objects in full. colors is for a
// terminal and is ignored if the output is piped. undefined means
// the response had no JSON body.
function printData(value: unknown) {
  if (value === undefined) {
    console.log("(no body)");
    return;
  }

  console.dir(value, { depth: null, colors: true });
}

async function main() {
  const barcode = await readBarcode();

  console.log();
  console.log(`Barcode ${barcode}`);
  console.log("=".repeat(85));

  const { results, normalized, final } = await lookupProduct(barcode);

  printHeading("ORIGINALS");

  // Every source is printed here, including misses, so a reader can
  // see why something was left out of NORMALIZED.
  for (const result of results) {
    const status = result.status !== null ? String(result.status) : "NETWORK ERROR";

    console.log();
    console.log(
      `[${result.source}]  HTTP ${status}  ${result.found ? "FOUND" : "NOT FOUND"}`,
    );
    console.log("-".repeat(85));

    if (result.error) {
      console.log(result.error);
    }

    printData(result.data);
  }

  printHeading("NORMALIZED");

  if (normalized.length === 0) {
    console.log();
    console.log("No source returned a product, so there is nothing to normalize.");
  } else {
    for (const product of normalized) {
      console.log();
      console.log(`[${product.source}]`);
      console.log("-".repeat(85));
      printData(product);
    }
  }

  printHeading("FINAL");
  console.log();

  if (!final) {
    console.log("No final record.");
    return;
  }

  if ("source" in final) {
    console.log(
      `${final.source} was the only source with a product, so this normalized record is the final one.`,
    );
    console.log();
    printData(final);
    return;
  }

  console.log(
    `${final.sources.join(", ")} had a product. Open Facts' fields are kept, and the others only fill what it left empty.`,
  );
  console.log();
  printData(final);
}

main().catch((error) => {
  console.error();
  console.error("Lookup failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
