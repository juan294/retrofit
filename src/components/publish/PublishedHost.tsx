import { Fragment, type CSSProperties } from "react";

/** A public host can wrap before any dot, while each label stays together. */
export function PublishedHost({ host }: { host: string }) {
  const labels = host.split(".");
  const fit = Math.max(...labels.map((label) => label.length + 1));
  return (
    <span className="fi-published-host" style={{ "--fi-host-label-width": fit } as CSSProperties}>
      {labels.map((label, index) => (
        <Fragment key={index}>
          {index > 0 ? <wbr /> : null}
          <span>{index > 0 ? "." : ""}{label}</span>
        </Fragment>
      ))}
    </span>
  );
}
