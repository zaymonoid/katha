/** The rules of the Game of Life, for the quick start. */
export type Board = readonly string[];
export type Position = { readonly x: number; readonly y: number };

export const glider: Board = [
  "·█········",
  "··█·······",
  "███·······",
  "··········",
  "··········",
  "··········",
  "··········",
  "··········",
  "··········",
  "··········",
];

export const cellsOf = (board: Board) =>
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

export const toggleCell = (board: Board, { x, y }: Position): Board =>
  mapCells(board, (alive, at) => (at.x === x && at.y === y ? !alive : alive));
