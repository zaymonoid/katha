import { Arrow, Diagram, Drawing, Label, Part, StatePart } from "./diagram";

const wide = { width: 680, left: 110, centre: 340, right: 570, box: 88, radius: 44 };
const narrow = { width: 288, left: 44, centre: 144, right: 250, box: 68, radius: 30 };

function Loop({ size, layout }: { size: "wide" | "narrow"; layout: typeof wide }) {
  const { width, left, centre, right, box, radius: r } = layout;
  return (
    <Drawing size={size} width={width} height={292}>
      <Arrow kind="action" d={`M${left} 100`} y={3} points="up" />
      <Label at={[left + 13, 38]}>invalidate</Label>
      <Arrow kind="action" d={`M${right} 100`} y={3} points="up" />
      <Label align="end" at={[right - 13, 56]}>
        data
      </Label>
      <Arrow kind="action" d={`M${centre} 0`} y={160} points="down" />
      <Label at={[centre + 13, 86]}>next action</Label>

      <Part at={[left, 125]}>Mutation</Part>
      <Part at={[right, 125]}>Fetch</Part>
      <StatePart at={[centre, 188]} width={box} />
      <Part at={[centre, 281]}>Component</Part>

      <Arrow
        kind="state"
        d={`M${centre + box / 2} 188H${right - r}a${r} ${r} 0 0 0 ${r} ${-r}`}
        y={140}
        points="up"
      />
      <Label code align="middle" at={[(right + centre + box / 2) / 2, 213]}>
        derive
      </Label>
      <Label align="middle" at={[(right + centre + box / 2) / 2, 232]}>
        if absent or stale
      </Label>
      <Arrow kind="state" d={`M${centre} 208`} y={256} points="down" />
      <Label code align="end" at={[centre - 13, 238]}>
        select
      </Label>
    </Drawing>
  );
}

/** How katha/query fetches data and gets the data to a component. */
export function QueryDiagram() {
  return (
    <Diagram
      name="How a query gets data from the server to a component"
      steps={[
        "derive computes what the state needs, and katha fetches the entries that are absent or stale.",
        "The fetch puts the data into the state as an action.",
        "A mutation invalidates data in the state, and katha fetches the data again.",
        "A component reads the data with select.",
      ]}
    >
      <Loop size="wide" layout={wide} />
      <Loop size="narrow" layout={narrow} />
    </Diagram>
  );
}
