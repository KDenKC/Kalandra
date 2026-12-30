import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { priceCheckWidgetMock, setupTests } from "@specs/vitest.setup";
import { stashPricesDefault } from "@/web/stash-prices/widget";
import { copyOf, FakeTradeSite, SAVED } from "./fake-trade-site";

// The tablet of a bug report, which sold for 14 Divine Orbs while its price in the price file was below a Chaos Orb
const RARE_TABLET = `Item Class: Tablet
Rarity: Rare
Eerie Provocation
Expedition Tablet
--------
Item Level: 80
--------
{ Implicit Modifier }
Adds a Kalguuran Expedition to a Map
10 uses remaining
--------
{ Prefix Modifier "Brimming" (Tier: 1) }
Map has 33(25-35)% increased number of Rare Monsters
{ Prefix Modifier "Collector's" (Tier: 1) }
12(8-12)% increased Rarity of Items found in Map
{ Suffix Modifier "of Remnants" (Tier: 1) }
Expeditions have +31(30-40)% Surpassing chance to contain an additional Verisium Remnant
{ Suffix Modifier "of the Demolition" (Tier: 1) }
6(5-10)% increased Expedition Explosive Area of Effect in Map
--------
Can be used in a personal Map Device to add modifiers to a Map.
`;
const MODIFIERS = /\{ Prefix[^]*(?=--------\nCan be)/;
const MAGIC_TABLET = RARE_TABLET.replace("Rare\nEerie Provocation\n", "Magic\n")
  .replace("Expedition Tablet", "Collector's Expedition Tablet")
  .replace(/\{ Prefix Modifier "Brimming"[^]*?(?=\{ Prefix)/, "")
  .replace(/\{ Suffix[^]*(?=--------\nCan be)/, "");
const NORMAL_TABLET = RARE_TABLET.replace(
  "Rare\nEerie Provocation\n",
  "Normal\n",
).replace(MODIFIERS, "");
const UNIDENTIFIED_TABLET = RARE_TABLET.replace(
  "Eerie Provocation\n",
  "",
).replace(MODIFIERS, "Unidentified\n");

/** Below the price of a Chaos Orb in the price file, the usual limit for trash. */
const FILE_PRICE = 0.1;
const CHAOS = 0.1173;

vi.mock("@/web/background/Leagues", async () => {
  const { shallowRef } = await import("vue");
  const selectedId = shallowRef("Standard");
  const selected = shallowRef({
    id: "Standard",
    realm: "pc-ggg",
    isPopular: true,
  });
  return { useLeagues: () => ({ selectedId, selected }) };
});

let site: FakeTradeSite;

/** Returns the price file of the price service's tests with one price for the Expedition Tablets of each rarity. */
function priceFile(): string {
  const file: {
    itemOverviews: Array<{ type: string; lines: object[] }>;
  } = JSON.parse(
    fs.readFileSync(
      path.resolve(
        __dirname,
        "../../../../../services/prices/tests/fixtures/price_file.json",
      ),
      "utf8",
    ),
  );
  for (const { type, lines } of file.itemOverviews) {
    if (type !== "PrecursorTablets") continue;
    for (const variant of ["Normal", "Magic", "Rare"]) {
      const name = "Expedition Tablet";
      lines.push({ ...lines[0], name, variant, primaryValue: FILE_PRICE });
    }
  }
  return JSON.stringify(file);
}

beforeEach(async () => {
  vi.useFakeTimers();
  // The rate limiters and the price file are shared state of their modules
  vi.resetModules();
  setupTests({
    widgets: [
      priceCheckWidgetMock({ apiLatencySeconds: 2, coreCurrency: "exalted" }),
      stashPricesDefault(),
    ],
  });
  site = new FakeTradeSite();
  const { Host } = await import("@/web/background/IPC");
  const { PRICE_HOST } = await import("@/web/background/price-source");
  vi.mocked(Host.proxy).mockImplementation(async (url, init) =>
    String(url).startsWith(PRICE_HOST)
      ? new Response(priceFile())
      : await site.proxy(url, init),
  );
  (await import("@/web/parser-settings")).connectParserSettings();
  (await import("@/web/background/TradeData")).connectTradeLists();
  await (await import("@/assets/data")).init("en");
  const poeninja = (await import("@/web/background/Prices")).usePoeninja();
  poeninja.queuePricesFetch();
  await vi.waitFor(() => {
    expect(poeninja.xchgRate.value).toBeDefined();
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Lists as many tablets for this price in Divine Orbs, each of another seller. */
function list(count: number, amount: number) {
  site.offers = Array.from({ length: count }, (_, at) => {
    const offer = copyOf(SAVED[0], `offer-${at}`, "Shop");
    offer.listing.account = { name: `Offer${at}#000${at}`, online: null };
    offer.listing.price = { type: "~b/o", amount, currency: "divine" };
    return offer;
  });
}

/** Prices an item as a click in the stash does, and returns its price and whether it is trash. */
async function price(text: string) {
  const { parseClipboard } = await import("@/parser");
  const { priceWithoutSearch, searchPrice } = await import(
    "@/web/stash-prices/price-item"
  );
  const { isTrash } = await import("@/web/stash-prices/highlight-marks");
  const item = parseClipboard(text)._unsafeUnwrap();
  let result = priceWithoutSearch(item, "Standard");
  if (!result) {
    const search = searchPrice(item, {
      league: "Standard",
      accountName: "",
      holdFetch: async () => null,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    const found = await search;
    if (typeof found === "string") throw new Error(found);
    result = found;
  }
  if (result?.status !== "priced") throw new Error("Not priced");
  return { ...result, isTrash: isTrash(result, CHAOS) };
}

describe("the price of a tablet in the stash", () => {
  it("comes from tablets with the same modifiers, not from the one price of all rare tablets", async () => {
    list(5, 14);

    expect(await price(RARE_TABLET)).toMatchObject({
      value: 14,
      source: "listings",
      isTrash: false,
    });
    expect(site.searches).toHaveLength(1);
    const { query } = site.searches[0].body as {
      query: { stats: Array<{ filters: Array<{ disabled?: boolean }> }> };
    };
    const used = query.stats
      .flatMap(({ filters }) => filters)
      .filter(({ disabled }) => !disabled);
    // The four modifiers and the uses that remain
    expect(used).toHaveLength(5);
  });

  it("is searched for a magic tablet too", async () => {
    list(5, 2);

    expect(await price(MAGIC_TABLET)).toMatchObject({
      value: 2,
      source: "listings",
    });
  });

  it("is the price of the file, but never trash, when too few such tablets are listed", async () => {
    list(1, 14);

    expect(await price(RARE_TABLET)).toMatchObject({
      value: FILE_PRICE,
      source: "price-file",
      isAtLeast: true,
      isTrash: false,
    });
  });

  it.each([
    ["without modifiers", NORMAL_TABLET],
    ["that is not identified", UNIDENTIFIED_TABLET],
  ])("needs no search for one %s", async (_, text) => {
    expect(await price(text)).toMatchObject({
      value: FILE_PRICE,
      source: "price-file",
      isTrash: true,
    });
    expect(site.searches).toEqual([]);
  });
});
