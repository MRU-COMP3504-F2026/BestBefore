// Barcode -> one product record, from three product databases.
//
// Open Food Facts is asked first, alone. It is the food database: its
// names, categories, English tags, and ingredients are what the expiry
// engine reads. When its record has every field the app uses
// (neededFields) and an English name, that record is the answer and no
// other database is called.
//
// Otherwise Go-UPC and UPCitemdb are asked together, and they only fill
// what Open Facts left empty. Open Facts' values are never replaced, with
// one exception: a name that is not English, which FoodKeeper can't
// search, gives way to a matching English listing title (#183). A
// reseller listing for another product, and a non-food category, are
// left out (isUnrelatedListing, isNonFoodCategory).
//
// A source counts as found only on HTTP 200 with a product in the body.
// Open Food Facts and UPCitemdb both use 200 for a miss.
//
// What the final record is:
//   0 hits    null
//   1 hit     that normalized record, with `source`
//   2 or 3    the merge, with `sources`
//
// testscripts/normalizer.ts prints a lookup from the command line.

// How long one source gets, for the response and its body together.
// A dead source must not hold up the ones that already answered. The
// two rounds together stay under the client's LOOKUP_TIMEOUT_MS.
export const LOOKUP_TIMEOUT_MS = 5000;

// This order is the merge priority, and also the order sources are
// listed on the aggregated record. "as const" locks the three strings so a typo in a switch
// is a type error instead of a silent miss.
const sourceOrder = ["Open Facts", "Go-UPC", "UPCitemdb"] as const;

// "Open Facts" | "Go-UPC" | "UPCitemdb". Used everywhere a source
// name is stored, so a lookup and a normalizer cannot disagree
// about spelling.
export type SourceName = (typeof sourceOrder)[number];

// One remote database. getUrl inserts the barcode. headers are
// copied onto the request unchanged. It is a function so the Go-UPC
// key is read when the request is made, not when this file is imported.
type ProductSource = {
  name: SourceName;
  getUrl: (barcode: string) => string;
  headers: () => Record<string, string>;
};

// One finished lookup. status is null when we never got an HTTP
// response (offline, or we skipped Go-UPC because the key is missing).
// found is the strict product check, not response.ok.
// data is the parsed JSON when there was a JSON body.
// error is a real failure. A 404 miss leaves it unset.
// skipped means we chose not to call it, so its error says nothing
// about whether the product exists.
export type SourceResult = {
  source: SourceName;
  status: number | null;
  found: boolean;
  data?: unknown;
  error?: string;
  skipped?: boolean;
};

// The field list from open-food-facts.ts, plus lang and
// product_name_en for picking an English name. nutriments
// is requested on purpose so it shows up in the raw body. It is not
// copied onto the normalized record. Nutrition is only on this one
// source and the units are messy, so merging it would be a guess.
// More fields cost nothing: it is still one request.
const openFactsFields = [
  "code",
  "lang",
  "product_name",
  "product_name_en",
  "brands",
  "quantity",
  "categories",
  "categories_tags",
  "countries",
  "countries_tags",
  "image_front_url",
  "ingredients_text",
  "nutriments",
].join(",");

// Open Facts first: lookupProduct asks it alone, then the rest.
const sources: ProductSource[] = [
  {
    name: "Open Facts",
    getUrl: (barcode) =>
      // Path segment, then a fields query. encodeURIComponent is
      // redundant for digits and keeps the path safe if the input
      // check is ever loosened.
      // lc=en asks for the English version of localized fields where one
      // exists. FoodKeeper is English, so a French name finds nothing.
      `https://world.openfoodfacts.org/api/v3/product/${encodeURIComponent(barcode)}` +
      `?fields=${openFactsFields}&lc=en`,
    headers: () => ({
      "User-Agent": "BestBefore/0.1 (development playground)",
      Accept: "application/json",
    }),
  },
  {
    name: "UPCitemdb",
    getUrl: (barcode) =>
      `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`,
    headers: () => ({
      Accept: "application/json",
    }),
  },
  {
    name: "Go-UPC",
    getUrl: (barcode) =>
      `https://go-upc.com/api/v1/code/${encodeURIComponent(barcode)}`,
    headers: () => ({
      Authorization: `Bearer ${process.env.GO_UPC_API_KEY}`,
      Accept: "application/json",
    }),
  },
];

// The shared shape. Every source is squeezed into these fields,
// and missing data is null rather than "" or a missing key.
// source says who this record came from, which the single-hit
// final record still needs. barcode is the code that source echoed,
// falling back to whatever the user typed.
// Only fields the app reads are kept. ingredients is always null for
// UPCitemdb, because that API does not have an ingredient list.
// categoryTags is Open Facts' English category tags ("en:almonds"),
// in the order it sent them, and null for the other sources. category
// is often half French ("Petit-déjeuners, fr:Goûter") while the tags
// are taxonomy entries with an English name. It is optional because
// records saved before it existed do not have it.
export type NormalizedProduct = {
  source: SourceName;
  barcode: string;
  name: string | null;
  brand: string | null;
  quantity: string | null;
  category: string | null;
  categoryTags?: string[] | null;
  imageUrl: string | null;
  ingredients: string | null;
};

// The merged record, only built when two or more sources hit.
// barcode here is the code the user typed, not one source's rewrite
// of it. sources lists who contributed, in sourceOrder, so a reader
// can see the priority that filled the fields.
export type AggregatedProduct = {
  barcode: string;
  name: string | null;
  brand: string | null;
  quantity: string | null;
  category: string | null;
  categoryTags?: string[] | null;
  imageUrl: string | null;
  ingredients: string | null;
  sources: SourceName[];
};

// The fields pick() is allowed to fill. source is an identity, not
// a product fact, and barcode on the aggregate is the typed code,
// so both are excluded from the merge loop. categoryTags is a list,
// not a string, and is copied on its own.
type MergedField = Exclude<
  keyof NormalizedProduct,
  "source" | "barcode" | "categoryTags"
>;

const mergedFields: MergedField[] = [
  "name",
  "brand",
  "quantity",
  "category",
  "imageUrl",
  "ingredients",
];

// True for a plain JSON object. Arrays and null are both
// typeof "object", and reading .product on either would throw
// or silently do the wrong thing.
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Turns a JSON value into a trimmed string, or null when there is
// nothing worth keeping.
// Numbers are accepted because Go-UPC sends ean and upc as numbers.
// A finite check skips NaN and Infinity, which String() would turn
// into the words "NaN" and "Infinity".
// Anything that is not a string or a number becomes null, including
// objects, arrays, booleans, and actual JSON null.
// A string of only spaces becomes null, so a blank field never wins
// the merge over a real value from the next source.
function asText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

// The "200 and a product" test. A non-200 is an immediate miss,
// including Go-UPC's 404 and a null status from a network error.
// The body still has to be an object before any field is read.
function productWasFound(
  source: SourceName,
  status: number | null,
  data: unknown,
): boolean {
  if (status !== 200 || !isRecord(data)) {
    return false;
  }

  switch (source) {
    case "Open Facts":
      // result.id is how v3 reports the outcome. product_not_found
      // is still HTTP 200. product has to be an object too, because
      // a found id with no product has nothing to normalize.
      return (
        isRecord(data.result) &&
        data.result.id === "product_found" &&
        isRecord(data.product)
      );

    case "UPCitemdb":
      // total: 0 and items: [] is their miss, delivered as 200.
      // Both are checked so a total without an item, or an item
      // with a zero total, does not count. An item that isn't an
      // object ([null]) has nothing to normalize, so it is a miss too.
      return (
        typeof data.total === "number" &&
        data.total > 0 &&
        Array.isArray(data.items) &&
        isRecord(data.items[0])
      );

    case "Go-UPC":
      // By the time we are here the status is already 200. A product
      // object is the rest of their hit. An error payload would not
      // have one.
      return isRecord(data.product);
  }
}

// One GET. Does not throw. A failure comes back as found: false
// plus an error string, so the other sources still print. The timeout
// covers the body too, since a server can stall halfway through one.
async function querySource(
  source: ProductSource,
  barcode: string,
  timeoutMs: number,
): Promise<SourceResult> {
  // Skip the call when we already know Go-UPC will answer 401.
  // Saves the quota and makes the missing-key case obvious.
  if (source.name === "Go-UPC" && !process.env.GO_UPC_API_KEY) {
    return {
      source: source.name,
      status: null,
      found: false,
      error: "GO_UPC_API_KEY is missing from .env.local",
      skipped: true,
    };
  }

  const signal = AbortSignal.timeout(timeoutMs);
  const timedOut = `timed out after ${timeoutMs} ms`;

  try {
    const response = await fetch(source.getUrl(barcode), {
      method: "GET",
      headers: source.headers(),
      signal,
    });

    let data: unknown;
    let bodyError: string | undefined;

    // HTML error pages and empty bodies throw inside response.json().
    // Keep the status and treat the body as missing. A 200 with no
    // readable body is a failure, not a miss: we never saw an answer.
    try {
      data = await response.json();
    } catch {
      data = undefined;
      bodyError = signal.aborted ? timedOut : "response body was not JSON";
    }

    const found = productWasFound(source.name, response.status, data);

    return {
      source: source.name,
      status: response.status,
      found,
      data,
      // 404 is Go-UPC's normal miss. Any other non-OK status is a
      // real failure and gets a message. response.ok is true for
      // 200-299, so a found product leaves error unset.
      error: response.ok
        ? bodyError
        : response.status === 404
          ? undefined
          : `${response.status} ${response.statusText}`,
    };
  } catch (error) {
    // fetch threw before any status existed.
    return {
      source: source.name,
      status: null,
      found: false,
      error: signal.aborted
        ? timedOut
        : error instanceof Error
          ? error.message
          : String(error),
    };
  }
}

// UPCitemdb puts the product in items[0], not at the top of the body.
// Later items are other catalog rows for the same code. This playground
// only keeps the first, which is the one the trial endpoint ranks first.
// Returns null when the list is missing or the first entry is not an object.
function firstItem(data: Record<string, unknown>): Record<string, unknown> | null {
  if (!Array.isArray(data.items) || !isRecord(data.items[0])) {
    return null;
  }

  return data.items[0];
}

// Go-UPC specs are pairs: [["Weight", "15 oz"], ["Organic", "No"]].
// This is only a backup for quantity. netContent is preferred, and
// this runs when netContent is missing.
// The label has to contain a whole word (weight, size, volume,
// "net content", or quantity). A substring match would treat
// "Packsize detail" as a size, and that value is a serving note
// ("15g Portion = 1 Teaspoon"), not the jar. The first matching
// pair wins. The rest of specs stays in the raw body only.
function quantityFromSpecs(specs: unknown): string | null {
  if (!Array.isArray(specs)) {
    return null;
  }

  for (const entry of specs) {
    if (!Array.isArray(entry) || entry.length < 2) {
      continue;
    }

    const label = asText(entry[0]);
    const value = asText(entry[1]);

    if (
      label &&
      value &&
      /\b(weight|size|volume|net content|quantity)\b/i.test(label)
    ) {
      return value;
    }
  }

  return null;
}

// Go-UPC pack size. The live shape is { text: "1000.0 g", g: 1000 }.
// text is the human string. The numeric g field is a parsed gram
// count and is ignored, because quantity on our record is a string
// and other sources are strings too ("400.0 g").
function netContentText(value: unknown): string | null {
  if (!isRecord(value)) {
    return null;
  }

  return asText(value.text);
}

// UPCitemdb images is an array of URL strings, often empty.
// The first non-empty string is the image. Objects in that array
// are skipped by asText.
function firstImage(images: unknown): string | null {
  if (!Array.isArray(images)) {
    return null;
  }

  for (const image of images) {
    const url = asText(image);
    if (url) return url;
  }

  return null;
}

// A pack size or count at the end of a title: "- 304g", "x22",
// "16 oz", "(Pack of 2)", "24 ct". Resellers and some Open Facts
// contributors paste these into the name, and quantity already has
// the size. Each match must follow a separator, so "Nutella750g" and
// "V8" are left alone.
const TRAILING_PACK =
  /[\s,\-–|/]+\(?(?:pack of \d+|\d+\s*(?:pk|pack|ct|count)|x\s?\d+|\d+\s?x|\d+(?:[.,]\d+)?\s*(?:fl\.?\s?oz|oz|ounces?|lbs?|pounds?|kg|g|grams?|mg|ml|cl|l|liters?|litres?)\.?)\)?\s*$/i;

// Strips pack sizes and counts off the end of a name, one at a time,
// so "Biscuits Noisettes et Cacao x22 - 304g" loses both. Nothing
// else is rewritten. A name that would lose all its letters is kept
// as it came.
export function cleanTitle(name: string | null): string | null {
  if (!name) return name;

  let clean = name.replace(/\s+/g, " ").trim();
  for (let previous = ""; previous !== clean; ) {
    previous = clean;
    clean = clean.replace(TRAILING_PACK, "").replace(/[\s,\-–|/]+$/, "");
  }

  return (clean.match(/\p{L}/gu)?.length ?? 0) >= 3 ? clean : name.trim();
}

// Words that only turn up in French, Spanish, Italian, or German
// names. A product_name_en with one of these, or with an accent, is
// most likely the original name copied into the English field.
const NOT_ENGLISH_WORDS =
  /\b(et|aux?|du|des|les?|la|de|avec|sans|und|mit|con|di|del|della|y)\b/i;

// Letters outside a-z (an accent, "ß", Chinese, Cyrillic) or a combining
// mark (an accent already decomposed) mean the text is not English.
function looksEnglish(text: string): boolean {
  return !/[^\P{L}a-zA-Z]|\p{M}/u.test(text) && !NOT_ENGLISH_WORDS.test(text);
}

// "Ingredients: Yellow creamer potatoes." -> "Yellow creamer potatoes".
// Only a plain one-food list in English counts. Anything with a comma,
// a percentage, a note in brackets, or "and" is a recipe, not the food.
function singleIngredient(ingredients: string | null): string | null {
  if (!ingredients) return null;

  const food = ingredients
    .replace(/^(\s*ingredients?\s*:\s*)+/i, "")
    .replace(/[.\s]+$/, "");
  return /^[a-z]+(?:[ '-][a-z]+){0,3}$/i.test(food) &&
    !/\b(and|or|with)\b/i.test(food) &&
    looksEnglish(food)
    ? food
    : null;
}

// Some names are their one ingredient with the noun left off: "LITTLE
// YELLOWS" for "yellow creamer potatoes". The noun is added back, so the
// name says what the food is and the expiry engine can find it. Only a
// name that already shares a word with that ingredient is completed. A
// name that shares none ("Spaghetti Nº5" for "durum wheat semolina
// pasta") is somebody's chosen name and is left alone, and so is a name
// that is not English. Nothing outside the record's own ingredient list
// is read, so a reseller's listing can never add a word.
export function foodName(
  name: string | null,
  ingredients: string | null,
): string | null {
  const food = singleIngredient(ingredients);
  if (!name || !food || !looksEnglish(name)) return name;

  const noun = food.split(/[ '-]/).at(-1)!;
  const named = new Set(words(name));
  const [nounWord] = words(noun);
  if (!nounWord || named.has(nounWord)) return name;
  if (!words(food).some((word) => named.has(word))) return name;

  const shown =
    name === name.toUpperCase()
      ? noun.toUpperCase()
      : noun[0].toUpperCase() + noun.slice(1).toLowerCase();
  return `${name} ${shown}`;
}

// Open Facts keeps a name per language. product_name is the one in
// the product's main language (lang), and product_name_en is the
// English one, when a contributor added it. The English name is only
// used when lang says the main one is not English and the English
// field looks like a real translation: not the original copied over
// (looksEnglish), and not just the brand when the main name says more.
// Anything doubtful keeps product_name, which is what it was before.
function openFactsName(product: Record<string, unknown>): string | null {
  const name = asText(product.product_name);
  const english = asText(product.product_name_en);
  const lang = asText(product.lang)?.toLowerCase();

  if (!english || !name || english === name || lang === "en") {
    return cleanTitle(name ?? english);
  }

  const brands = (asText(product.brands) ?? "")
    .split(",")
    .map((brand) => brand.trim().toLowerCase());
  const onlyBrand = brands.includes(english.toLowerCase());
  // An unknown lang only switches when the main name is plainly not
  // English and the English one plainly is.
  const mainIsForeign = lang ? true : !looksEnglish(name);

  return cleanTitle(
    mainIsForeign && looksEnglish(english) && !onlyBrand ? english : name,
  );
}

// True when Open Facts says the product's main language is not
// English and the name it gave is that main name, not an English
// translation. Catches a French name looksEnglish can't, one with no
// accent or stop word ("Lait entier").
function hasForeignOpenFactsName(data: unknown): boolean {
  const product = isRecord(data) && isRecord(data.product) ? data.product : {};
  const lang = asText(product.lang)?.toLowerCase();
  return (
    !!lang &&
    lang !== "en" &&
    openFactsName(product) !== cleanTitle(asText(product.product_name_en))
  );
}

// "en:chocolate-biscuits" style tags only, in Open Facts' order. Tags
// in another language ("fr:goûter") are entries the taxonomy has no
// English name for, which the expiry engine cannot read. An empty
// list is stored as null, like an empty string.
function englishTags(tags: unknown): string[] | null {
  if (!Array.isArray(tags)) {
    return null;
  }

  const english = tags
    .map(asText)
    .filter((tag): tag is string => tag !== null && /^en:./.test(tag));
  return english.length > 0 ? english : null;
}

// Open Food Facts body -> flat record.
// The product fields live under data.product. data.code is a copy
// of the barcode at the top of the response, used if product.code
// is missing. The typed barcode is the last resort so the field is
// never null.
// name is chosen by openFactsName, and pack sizes are cut off it.
// foodName then adds the noun back to a name that is its one
// ingredient without it.
// brands is kept as one string. Open Food Facts sometimes joins
// several brands with commas, and splitting that is a later decision.
// categories is the human string ("Cocoa and hazelnuts spreads"),
// and categoryTags the English entries of categories_tags.
function normalizeOpenFacts(
  data: Record<string, unknown>,
  barcode: string,
): NormalizedProduct {
  const product = isRecord(data.product) ? data.product : {};

  return {
    source: "Open Facts",
    barcode: asText(product.code) ?? asText(data.code) ?? barcode,
    name: foodName(openFactsName(product), asText(product.ingredients_text)),
    brand: asText(product.brands),
    quantity: asText(product.quantity),
    category: asText(product.categories),
    categoryTags: englishTags(product.categories_tags),
    imageUrl: asText(product.image_front_url),
    ingredients: asText(product.ingredients_text),
  };
}

// UPCitemdb body -> flat record.
// title is their name, and it is often a reseller sentence rather
// than the short product name. cleanTitle cuts the pack size off the
// end of it, and leaves the rest of the sentence alone. brand is whatever they filed, which
// is sometimes the product line ("Nutella") rather than the company.
// weight is the closer match to a pack size. size is only used when
// weight is missing or blank. Both are often blank.
// ingredients does not exist on this API.
function normalizeUpcItemDb(
  data: Record<string, unknown>,
  barcode: string,
): NormalizedProduct {
  const item = firstItem(data) ?? {};

  return {
    source: "UPCitemdb",
    barcode: asText(item.ean) ?? asText(item.upc) ?? barcode,
    name: cleanTitle(asText(item.title)),
    brand: asText(item.brand),
    quantity: asText(item.weight) ?? asText(item.size),
    category: asText(item.category),
    categoryTags: null,
    imageUrl: firstImage(item.images),
    ingredients: null,
  };
}

// Go-UPC body -> flat record.
// Barcode preference is formattedEAN, then the top-level code string
// (the code we sent, zeros intact), then ean, then upc, then the
// typed barcode. ean and upc are last because they arrive as numbers
// and String(number) drops a leading zero.
// categoryPath is the full trail. Joining it with " > " matches the
// style UPCitemdb already uses. The leaf category is the fallback
// when the path is missing or empty.
// ingredients is an object with a text field, not a bare string.
// quantity is netContent.text, then a size-like specs pair.
function normalizeGoUpc(
  data: Record<string, unknown>,
  barcode: string,
): NormalizedProduct {
  const product = isRecord(data.product) ? data.product : {};
  const ingredients = isRecord(product.ingredients) ? product.ingredients : {};
  // asText drops non-strings and blanks. The filter narrows the
  // array to string[] so join is safe.
  const categoryPath = Array.isArray(product.categoryPath)
    ? product.categoryPath.map(asText).filter((part) => part !== null)
    : [];

  return {
    source: "Go-UPC",
    barcode:
      asText(product.formattedEAN) ??
      asText(data.code) ??
      asText(product.ean) ??
      asText(product.upc) ??
      barcode,
    name: foodName(cleanTitle(asText(product.name)), asText(ingredients.text)),
    brand: asText(product.brand),
    quantity: netContentText(product.netContent) ?? quantityFromSpecs(product.specs),
    category:
      categoryPath.length > 0
        ? categoryPath.join(" > ")
        : asText(product.category),
    categoryTags: null,
    imageUrl: asText(product.imageUrl),
    ingredients: asText(ingredients.text),
  };
}

// Picks the per-source mapper. Exported for the tests, which feed it
// saved bodies instead of making requests. Returns null if the body is not an
// object, which should not happen for a result that already passed
// productWasFound. The null is there so a bad body cannot throw.
export function normalize(
  source: SourceName,
  data: unknown,
  barcode: string,
): NormalizedProduct | null {
  if (!isRecord(data)) {
    return null;
  }

  switch (source) {
    case "Open Facts":
      return normalizeOpenFacts(data, barcode);
    case "UPCitemdb":
      return normalizeUpcItemDb(data, barcode);
    case "Go-UPC":
      return normalizeGoUpc(data, barcode);
  }
}

// First non-null value for one field, walking sourceOrder.
// A source that did not hit is simply not in products, so find
// returns undefined and that slot is skipped. A null field is
// skipped too, which is how a reseller fills what Open Facts left
// empty. A non-food category is skipped the same way.
function pick(
  products: NormalizedProduct[],
  field: MergedField,
): string | null {
  for (const sourceName of sourceOrder) {
    const product = products.find((item) => item.source === sourceName);
    const value = product?.[field];
    if (field === "category" && value && isNonFoodCategory(value)) continue;
    if (value) return value;
  }

  return null;
}

// Top levels of the Google product taxonomy UPCitemdb and Go-UPC use
// that never hold a food. Unico Kalamata olives came back filed under
// "Luggage & Bags". Baby & Toddler, Health & Beauty, and Animals & Pet
// Supplies are left out on purpose: baby food, nutrition drinks, and
// pet food are filed under them.
const NON_FOOD_ROOTS = new Set([
  "apparel & accessories",
  "arts & entertainment",
  "business & industrial",
  "cameras & optics",
  "electronics",
  "furniture",
  "hardware",
  "home & garden",
  "luggage & bags",
  "media",
  "office supplies",
  "religious & ceremonial",
  "software",
  "sporting goods",
  "toys & games",
  "vehicles & parts",
]);

function isNonFoodCategory(category: string): boolean {
  const root = category.split(/>|,/)[0].trim().toLowerCase();
  return NON_FOOD_ROOTS.has(root);
}

// Lowercase words of three letters or more, with a trailing "s" cut
// so "Olives" and "olive" meet, and "oes" cut to "o" so "Potatoes" and
// "potato" do. Sizes ("oz", "g") are too short to count.
function words(text: string | null | undefined): string[] {
  return (text ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length >= 3)
    .map((word) => word.replace(/(?<=..o)es$|s$/, ""));
}

// A reseller listing (Go-UPC, UPCitemdb) is sometimes for another
// product sold under the same code: Becel margarine came back with a
// swimsuit's title and image. When Open Facts names the
// product, a reseller whose title and brand share no word with Open
// Facts' name, brand, or English tags is that other product, and
// gives the merge nothing. A reseller with no title or brand can't be
// checked, so it is kept.
function isUnrelatedListing(
  listing: NormalizedProduct,
  openFacts: NormalizedProduct | undefined,
): boolean {
  if (listing.source === "Open Facts" || !openFacts?.name) return false;

  const listed = [...words(listing.name), ...words(listing.brand)];
  if (listed.length === 0) return false;

  const known = new Set([
    ...words(openFacts.name),
    ...words(openFacts.brand),
    ...(openFacts.categoryTags ?? []).flatMap((tag) => words(tag.slice(3))),
  ]);
  return !listed.some((word) => known.has(word));
}

// Builds the single merged record from two or more normalized hits.
// barcode is the user's code, not pick()'d, so the three sources
// cannot disagree about which code this row is for.
// sources is sourceOrder filtered down to who actually hit, which
// keeps Open Facts before Go-UPC before UPCitemdb even if the HTTP
// calls finished in another order. A reseller listing for another
// product (isUnrelatedListing) is not a contributor, so it is left
// out of both the fields and sources.
// The cast is because barcode and sources are filled first and the
// field loop fills the rest. Every MergedField is assigned before
// the object is returned.
// openFactsForeign is hasForeignOpenFactsName for the Open Facts body.
export function aggregate(
  hits: NormalizedProduct[],
  barcode: string,
  openFactsForeign = false,
): AggregatedProduct {
  const openFacts = hits.find((product) => product.source === "Open Facts");
  const products = hits.filter(
    (product) => !isUnrelatedListing(product, openFacts),
  );
  const merged = {
    barcode,
    sources: sourceOrder.filter((name) =>
      products.some((product) => product.source === name),
    ),
  } as AggregatedProduct;

  for (const field of mergedFields) {
    merged[field] = pick(products, field);
  }

  // A name that isn't English gives FoodKeeper nothing to search. A
  // kept listing with an English title names the same product in words
  // the engine can read, but only when it shares a word with Open Facts'
  // name or two narrowest English tags other than the brand: "Gerber"
  // alone, or another Gerber product, is not this purée. Broader tags
  // ("en:baby-foods") fit every product of the line.
  const foreign =
    !!merged.name &&
    (!looksEnglish(merged.name) ||
      (openFactsForeign && merged.name === openFacts?.name));
  if (foreign) {
    const brand = new Set(products.flatMap((product) => words(product.brand)));
    const food = new Set(
      [
        ...words(merged.name),
        ...(openFacts?.categoryTags ?? []).slice(-2).flatMap((tag) => words(tag.slice(3))),
      ].filter((word) => !brand.has(word)),
    );
    const english = sourceOrder
      .map((name) => products.find((product) => product.source === name)?.name)
      .find(
        (name) =>
          name &&
          name !== merged.name &&
          looksEnglish(name) &&
          words(name).some((word) => food.has(word)),
      );
    if (english) merged.name = english;
  }

  // Only Open Facts has tags, so this is its list or null.
  merged.categoryTags =
    products.find((product) => product.categoryTags)?.categoryTags ?? null;

  return merged;
}

// What FINAL is. Same rule as the top of this file: null for no hits,
// the normalized object itself for one, and the merge for two or more.
export type FinalRecord = NormalizedProduct | AggregatedProduct;

// A saved FINAL record with its name completed by foodName, for a row
// saved before foodName existed. Only a record this file built is
// touched: one with a source from sourceOrder, or a merge's sources.
// Anything else (a name a user confirmed, say) is returned as it is.
// Nothing is written: the caller decides what to keep.
export function withFoodName<T extends object>(record: T): T {
  const fromHere =
    ("source" in record &&
      sourceOrder.includes(record.source as SourceName)) ||
    ("sources" in record && Array.isArray(record.sources));
  if (!fromHere || !("name" in record) || !("ingredients" in record)) {
    return record;
  }

  const name = typeof record.name === "string" ? record.name : null;
  const ingredients =
    typeof record.ingredients === "string" ? record.ingredients : null;
  const completed = foodName(name, ingredients);
  return completed === name ? record : { ...record, name: completed };
}

export type ProductLookup = {
  results: SourceResult[];
  normalized: NormalizedProduct[];
  final: FinalRecord | null;
};

// The fields the app reads off a product: the add form shows name,
// brand, quantity, and imageUrl, and the expiry engine reads name,
// category, and ingredients. categoryTags is left out because only
// Open Facts has it, so no other source could fill it.
const neededFields = [
  "name",
  "brand",
  "quantity",
  "category",
  "imageUrl",
  "ingredients",
] as const;

// True when Open Facts alone is the answer: every needed field is
// filled and the name is one FoodKeeper can search.
function isComplete(product: NormalizedProduct, foreign: boolean): boolean {
  return (
    neededFields.every((field) => product[field] !== null) &&
    !foreign &&
    looksEnglish(product.name!)
  );
}

function normalizeHits(results: SourceResult[], barcode: string) {
  return results
    .filter((result) => result.found)
    .flatMap((result) => {
      const product = normalize(result.source, result.data, barcode);
      return product ? [product] : [];
    });
}

// Open Facts first. Go-UPC and UPCitemdb are only asked, together,
// when its record is missing or incomplete, and the merge only fills
// what it left empty. Does not throw for a dead source, because
// querySource turns that into a result.
export async function lookupProduct(
  barcode: string,
  timeoutMs: number = LOOKUP_TIMEOUT_MS,
): Promise<ProductLookup> {
  const [openFactsSource, ...resellers] = sources;
  const results = [await querySource(openFactsSource, barcode, timeoutMs)];
  const [openFacts] = normalizeHits(results, barcode);
  const foreign = hasForeignOpenFactsName(results[0].data);
  if (openFacts && isComplete(openFacts, foreign)) {
    return { results, normalized: [openFacts], final: openFacts };
  }

  // querySource never rejects, so one dead source cannot fail the
  // whole Promise.all.
  results.push(
    ...(await Promise.all(
      resellers.map((source) => querySource(source, barcode, timeoutMs)),
    )),
  );
  const normalized = normalizeHits(results, barcode);

  // One hit is the normalized object itself, including its source
  // field. Aggregating one record would only rename source to sources
  // and hide that nothing was merged.
  const final =
    normalized.length === 0
      ? null
      : normalized.length === 1
        ? normalized[0]
        : aggregate(normalized, barcode, foreign);

  return { results, normalized, final };
}

// True when a source that should have answered did not. With no final
// record this means "we could not find out", not "no such product". A
// source skipped for a missing key does not count: leaving it out is
// configuration, and the others can still give a real answer.
export function lookupHadFailure(results: SourceResult[]): boolean {
  return results.some((result) => result.error && !result.skipped);
}
