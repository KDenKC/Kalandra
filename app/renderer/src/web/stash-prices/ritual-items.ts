/** Finds the items in the Favours window of a Ritual, by the division of its cells that fits the picture best. */

import { classifyCells, type PixelImage } from "./cell-classifier";
import { divideCells } from "./divide-cells";
import { findFramedItems, isFrameColor } from "./framed-items";
import { type ItemPlace, onTheLines } from "./picture-items";
import { createPlaceCost } from "./place-cost";
import { RITUAL_SIZE } from "./ritual-grid";
import type { Grid } from "./stash-grid";

/** Where the background of an item inside the frame of the selected one is read, in cells. */
const INSIDE_FRAME = 0.14;

/** The frames of deferred items moved the grid 2.5 pixels off its lines without these. */
const LINE_OPTIONS = { isFrame: isFrameColor, farCost: 0.1 };

/** Returns the items in a picture of the window, row by row: the deferred ones by their frame, then the others. */
export function findRitualItems(image: PixelImage, placed: Grid): ItemPlace[] {
  const { columns, rows } = RITUAL_SIZE;
  const grid = onTheLines(image, placed, RITUAL_SIZE, LINE_OPTIONS);
  const inside = classifyCells(image, grid, columns, rows, INSIDE_FRAME);
  const states = classifyCells(image, grid, columns, rows).map(
    (state, index) => (state === "unknown" ? inside[index] : state),
  );
  const cellsOf = ({ x, y, w, h }: ItemPlace) =>
    Array.from(
      { length: w * h },
      (_, at) => (y + Math.floor(at / w)) * columns + x + (at % w),
    );

  const framed = findFramedItems(image, grid, RITUAL_SIZE);
  const taken = new Set(framed.flatMap(cellsOf));
  const others = divideCells(
    (x, y) => {
      const index = y * columns + x;
      return states[index] !== "empty" && !taken.has(index);
    },
    RITUAL_SIZE,
    createPlaceCost(image, grid, states, RITUAL_SIZE),
  ).filter(
    // Something over the window, such as an item's description, has no background of an item. A dimmed deferred item has none either
    (place) =>
      place.w * place.h === 1 ||
      cellsOf(place).some((index) => states[index] === "filled"),
  );
  return [...framed, ...others].sort((a, b) => a.y - b.y || a.x - b.x);
}
