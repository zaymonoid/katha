import { useSelector } from "@zaymonoid/katha/react";
import { cellsOf } from "./board";
import { store } from "./life";

export function GameOfLife() {
  const board = useSelector(store, (state) => state.board);
  const stepMs = useSelector(store, (state) => state.stepMs);

  return (
    <section>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${board[0].length}, 1.5rem)` }}>
        {cellsOf(board).map(({ x, y, alive }) => (
          <button
            key={`${x},${y}`}
            type="button"
            aria-label={`Column ${x + 1}, row ${y + 1}`}
            aria-pressed={alive}
            style={{ height: "1.5rem", background: alive ? "currentColor" : "transparent" }}
            onClick={() => store.dispatch({ id: "life/toggleCell", data: { x, y } })}
          />
        ))}
      </div>

      <button type="button" onClick={() => store.dispatch({ id: "life/play" })}>
        Play
      </button>
      <button type="button" onClick={() => store.dispatch({ id: "life/pause" })}>
        Pause
      </button>
      <button type="button" onClick={() => store.dispatch({ id: "life/step" })}>
        Step
      </button>
      <label>
        Time per step{" "}
        <input
          type="range"
          min={50}
          max={1000}
          value={stepMs}
          onChange={(event) =>
            store.dispatch({ id: "life/setStepMs", data: event.target.valueAsNumber })
          }
        />
      </label>
    </section>
  );
}
