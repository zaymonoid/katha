import { useId } from "react";

/** A question with a few answers, one of which is always chosen. */
export function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  readonly label: string;
  readonly options: readonly (readonly [value: T, text: string])[];
  readonly value: T;
  readonly onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="demo-choice" role="radiogroup" aria-labelledby={id}>
      <span id={id}>{label}</span>
      {options.map(([option, text]) => (
        <label key={option}>
          <input
            type="radio"
            name={`${id}-option`}
            checked={option === value}
            onChange={() => onChange(option)}
          />
          {text}
        </label>
      ))}
    </div>
  );
}
