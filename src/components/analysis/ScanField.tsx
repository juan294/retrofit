import { useEffect, useRef } from "react";
import type { ScanMap, ScanTarget } from "./scan-map";
import { animateScanGraph } from "./scan-graph";
import styles from "./Scan.module.css";

const labelHubs = { files: [2, 1, 5, 7, 9], pages: [3, 4, 6, 10] } as const;

export function ScanField({ map, target }: { map: ScanMap; target: ScanTarget | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const started = useRef<number | null>(null);
  const active = target?.label ?? (target?.branch === "files" ? "Site files" : "Submitted site");

  useEffect(() => {
    if (!canvas.current || !labels.current) return;
    started.current ??= performance.now();
    return animateScanGraph(canvas.current, labels.current, started.current);
  }, [map, active]);

  return (
    <div className={styles.field} aria-hidden="true">
      <canvas ref={canvas} aria-hidden="true" />
      <div ref={labels} className={styles.annotations}>
        <span data-hub="0" data-active={active === "Submitted site"}>Submitted site</span>
        {map.files && <span data-hub="8" data-active={active === "Site files"}>Site files</span>}
        <ul>
          {map.files?.map((label, i) => (
            <li key={label} data-hub={labelHubs.files[i]} data-active={label === active}>{label}</li>
          ))}
          {map.pages?.map((label, i) => (
            <li key={label} data-hub={labelHubs.pages[((map.pageOffset ?? 0) + i) % labelHubs.pages.length]} data-active={label === active}>{label}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
