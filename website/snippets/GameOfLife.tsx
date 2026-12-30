import { useSelector } from "@zaymonoid/katha/react";
import { cellsOf } from "./board";
import { store } from "./life";

export function GameOfLife() {
  const board = useSelector(store, (state) => state.life.board);
  const playing = useSelector(store, (state) => state.life.playing);
  const stepMs = useSelector(store, (state) => state.life.stepMs);

  return (
    <section>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${board[0].length}, 1fr)`,
          maxWidth: "24rem",
        }}
      >
        {cellsOf(board).map(({ x, y, alive }) => (
          <button
            key={`${x},${y}`}
            type="button"
            aria-label={`Column ${x + 1}, row ${y + 1}`}
            aria-pressed={alive}
            style={{
              aspectRatio: 1,
              padding: 0,
              background: alive ? "currentColor" : "transparent",
            }}
            onClick={() => store.dispatch({ id: "life/setCell", data: { x, y, alive: !alive } })}
          />
        ))}
      </div>

      <button
        type="button"
        aria-label={playing ? "Pause" : "Play"}
        onClick={() => store.dispatch({ id: "life/toggle" })}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
          <path d={playing ? "M3 2h4v12H3zM9 2h4v12H9z" : "M4 2l10 6-10 6z"} />
        </svg>
      </button>
      <button type="button" onClick={() => store.dispatch({ id: "life/step" })}>
        Step
      </button>
      <label>
        Time per step{" "}
        <input
          type="range"
          min={10}
          max={500}
          step={10}
          value={stepMs}
          onChange={(event) =>
            store.dispatch({ id: "life/setStepMs", data: event.target.valueAsNumber })
          }
        />{" "}
        <output>{stepMs} ms</output>
      </label>
    </section>
  );
}
