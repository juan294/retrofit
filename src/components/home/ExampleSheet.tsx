import { CHECK_DEFINITIONS } from "@/lib/score/definitions";
import { HOME_EXAMPLE_CHECKS } from "@/lib/site/home-texts";
import { MonoLabel, Panel, Stamp } from "@/components/ui/Surface";

export function ExampleSheet() {
  return (
    <Panel raised className="fi-home-example" aria-hidden="true">
      <div className="fi-home-example-head">
        <MonoLabel>Example sheet</MonoLabel>
        <MonoLabel>harbor-tours.example</MonoLabel>
      </div>
      <Stamp className="fi-home-example-stamp">
        <span className="fi-display">61</span>
        <MonoLabel>Out of 100</MonoLabel>
      </Stamp>
      <ul>
        {HOME_EXAMPLE_CHECKS.map(({ id, result }) => {
          const check = CHECK_DEFINITIONS.find((definition) => definition.id === id)!;
          return (
            <li className="fi-home-example-row" key={id}>
              <MonoLabel className={result === "Pass" ? "fi-on-ink" : "fi-on-accent"}>{result}</MonoLabel>
              <span>{check.rule}</span>
              <span className="fi-mono fi-home-example-points">{check.weight} pts</span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
