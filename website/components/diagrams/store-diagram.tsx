import { Arrow, Diagram, Drawing, Label, PairedArrow, Part, StatePart } from "./diagram";

/** The store method that takes an action. */
const verb = "dispatch";

const wide = {
  width: 680,
  left: 110,
  centre: 340,
  right: 570,
  box: 88,
  radius: 44,
  actionY: 56,
  runY: 235,
};
const narrow = {
  width: 288,
  left: 51,
  centre: 144,
  right: 244,
  box: 68,
  radius: 30,
  actionY: 80,
  runY: 250,
};

/**
 * The shape follows क: a stem hangs from the bar, with a loop on each side. The loop through the
 * processes is the heavier one, because it carries the action as well as the state.
 */
function Letter({ size, layout }: { size: "wide" | "narrow"; layout: typeof wide }) {
  const { width, left, centre, right, box, radius: r, actionY, runY } = layout;
  const inner = r - 6;
  /** The action goes past the state, because the state does not contain the action. */
  const bypass = centre + box / 2 + 16;
  return (
    <Drawing size={size} width={width} height={runY + 7}>
      <Arrow kind="action" d={`M${left} 100`} y={3} points="up" />
      <Label code at={[left + 13, 50]}>
        {verb}
      </Label>
      <Arrow kind="action" d={`M${right} 100`} y={3} points="up" />
      <Label code align="end" at={[right - 13, 50]}>
        {verb}
      </Label>
      <Arrow kind="action" d={`M${centre} 0`} y={98} points="down" />
      <Label at={[centre + 13, actionY]}>next action</Label>

      <Part at={[left, 125]}>User interface</Part>
      <Part at={[centre, 125]}>Reducer</Part>
      <Part at={[right, 125]}>Processes</Part>

      <Arrow kind="state" d={`M${centre} 138`} y={184} points="down" />
      <StatePart at={[centre, 210]} width={box} />

      <Arrow
        kind="state"
        d={`M${centre - box / 2} 210H${left + r}A${r} ${r} 0 0 1 ${left} ${210 - r}`}
        y={140}
        points="up"
      />
      <Label code align="middle" at={[(left + centre - box / 2) / 2, runY]}>
        subscribe
      </Label>
      <PairedArrow
        action={`M${bypass - 16} 119a16 16 0 0 1 16 16V191a16 16 0 0 0 16 16H${right - 3 - inner}a${inner} ${inner} 0 0 0 ${inner} ${-inner}`}
        state={`M${centre + box / 2} 213H${right + 3 - r}a${r} ${r} 0 0 0 ${r} ${-r}`}
        y={140}
      />
      <Label align="middle" at={[(right + centre + box / 2) / 2, runY]}>
        action + state
      </Label>
    </Drawing>
  );
}

/** How a store connects the user interface, the reducer, the state and the processes. */
export function StoreDiagram() {
  return (
    <Diagram
      name="How actions, the reducer, the state and processes connect"
      steps={[
        `The user interface and processes call ${verb} with an action.`,
        "The reducer handles one action at a time, in order, and computes the next state.",
        "The user interface subscribes to the state.",
        `Processes receive each action with the state it produced, and can call ${verb} with more actions.`,
      ]}
    >
      <Letter size="wide" layout={wide} />
      <Letter size="narrow" layout={narrow} />
    </Diagram>
  );
}
