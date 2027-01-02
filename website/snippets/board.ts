/** The rules of the Game of Life, for the quick start. */
export type Board = readonly string[];
export type Position = { readonly x: number; readonly y: number };
export type Cell = Position & { readonly alive: boolean };

const shape = ["·█·", "··█", "███"];

/** A glider, a shape that moves across the board, on 24 by 16 cells. */
export const glider: Board = Array.from({ length: 16 }, (_, y) => (shape[y] ?? "").padEnd(24, "·"));

export const cellsOf = (board: Board): readonly Cell[] =>
  board.flatMap((row, y) => [...row].map((cell, x) => ({ x, y, alive: cell === "█" })));

const mapCells = (board: Board, change: (alive: boolean, at: Position) => boolean): Board =>
  board.map((row, y) =>
    [...row].map((cell, x) => (change(cell === "█", { x, y }) ? "█" : "·")).join(""),
  );

const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ dx, dy })));

/** The edges of the board join, so a cell on the left edge has neighbours on the right edge. */
const countNeighbours = (board: Board, { x, y }: Position): number =>
  around.filter(({ dx, dy }) => {
    if (dx === 0 && dy === 0) return false;
    const row = board[(y + dy + board.length) % board.length];
    return row[(x + dx + row.length) % row.length] === "█";
  }).length;

/** Three neighbours bring a cell to life. A living cell stays alive with two or three. */
export const nextBoard = (board: Board): Board =>
  mapCells(board, (alive, at) => {
    const count = countNeighbours(board, at);
    return count === 3 || (alive && count === 2);
  });

export const setCell = (board: Board, cell: Cell): Board =>
  mapCells(board, (alive, at) => (at.x === cell.x && at.y === cell.y ? cell.alive : alive));
