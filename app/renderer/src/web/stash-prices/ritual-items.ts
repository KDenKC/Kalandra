/** Finds the items in the Favours window of a Ritual, whose corners the game marks. */

import { classifyCells, type PixelImage } from "./cell-classifier";
import { cornerLikeness } from "./corner-marks";
import {
  covers,
  type ItemPlace,
  itemsIn,
  MAX_HEIGHTS,
  onTheLines,
} from "./picture-items";
import { RITUAL_SIZE } from "./ritual-grid";
import type { Grid } from "./stash-grid";

/** Where the background of an item inside the frame of the selected one is read, in cells. */
const INSIDE_FRAME = 0.14;

/** The least likeness of a top left corner, up to 1: those items had 0.95 or more there, and their other cells 0.45 or less. */
const LIKE_TOP_LEFT = 0.7;

/** Returns the places without those that lie inside another one, row by row. */
export function withoutInner(places: readonly ItemPlace[]): ItemPlace[] {
  return places
    .filter((place) => !places.some((other) => covers(other, place)))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Returns the items in a picture of the window, row by row: the marked ones by their corners, and the others by their art. */
export function findRitualItems(image: PixelImage, placed: Grid): ItemPlace[] {
  const { columns, rows } = RITUAL_SIZE;
  const grid = onTheLines(image, placed, RITUAL_SIZE);
  const inside = classifyCells(image, grid, columns, rows, INSIDE_FRAME);
  const states = classifyCells(image, grid, columns, rows).map(
    (state, index) => (state === "unknown" ? inside[index] : state),
  );
  const cells = states.map((state, index) => {
    const cell = { x: index % columns, y: Math.floor(index / columns) };
    const isItem = state !== "empty";
    const like = (corner: "topLeft" | "bottomRight") =>
      isItem ? cornerLikeness(image, grid, cell, corner) : 0;
    return {
      ...cell,
      isItem,
      isStart: like("topLeft") >= LIKE_TOP_LEFT,
      end: like("bottomRight"),
    };
  });

  const marked = cells
    .filter((cell) => cell.isStart)
    .map(({ x, y }): ItemPlace => {
      let best = { place: { x, y, w: 1, h: 1 }, end: 0 };
      for (let w = 1; w < MAX_HEIGHTS.length; w++) {
        for (let h = 1; h <= MAX_HEIGHTS[w]; h++) {
          if (x + w > columns || y + h > rows) continue;
          const held = cells.filter(
            (cell) =>
              cell.x >= x && cell.x < x + w && cell.y >= y && cell.y < y + h,
          );
          const isWhole = held.every(
            (cell) =>
              cell.isItem && (!cell.isStart || (cell.x === x && cell.y === y)),
          );
          const { end } = held[held.length - 1];
          if (isWhole && end > best.end) best = { place: { x, y, w, h }, end };
        }
      }
      return best.place;
    });
  for (const { x, y, w, h } of marked) {
    for (let index = 0; index < w * h; index++) {
      states[(y + Math.floor(index / w)) * columns + x + (index % w)] = "empty";
    }
  }
  return withoutInner([
    ...marked,
    ...itemsIn(image, grid, states, RITUAL_SIZE),
  ]);
}
