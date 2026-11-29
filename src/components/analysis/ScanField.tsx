import type { ScanMap, ScanTarget } from "./scan-map";
import styles from "./Scan.module.css";

const forkPath = "M100 0 V12 H50 V40";

function MapBranch({ name, labels, active, current }: {
  name: string;
  labels?: readonly string[];
  active: boolean;
  current?: string;
}) {
  return (
    <div className={styles.branch} data-reached={labels !== undefined}>
      <svg aria-hidden="true" className={styles.fork} viewBox="0 0 100 40" preserveAspectRatio="none">
        <path className={styles.track} d={forkPath} />
        {active ? <path className={styles.trace} pathLength="1" d={forkPath} /> : null}
      </svg>
      <div className={styles.branchContent}>
        <div className={styles.branchName} data-active={active && !current}>
          <span className={styles.socket} />
          {name}
        </div>
        <ul className={styles.leaves}>
          {labels?.map((label) => (
            <li key={label} data-active={active && current === label}>
              <span className={styles.leaf}>
                <svg aria-hidden="true" width="15" height="18" viewBox="0 0 15 18" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M1 1h8l5 5v11H1z M9 1v5h5 M4 10h7m-7 3h5" />
                </svg>
                {label}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function ScanField({ map, target }: { map: ScanMap; target: ScanTarget | null }) {
  return (
    <div className={styles.field} aria-hidden="true">
      <div className={styles.graph}>
        <div className={styles.root} data-active={target === null}>
          <svg aria-hidden="true" width="42" height="36" viewBox="0 0 42 36" fill="none">
            <path d="M2 2h38v32H2zM2 10h38" stroke="currentColor" strokeWidth="2.5" />
            <path d="M6 6h3m2 0h3 M12 18l-4 4 4 4m17-8 4 4-4 4m-6-11-5 14" stroke="currentColor" strokeWidth="2" />
            <path className={styles.reader} d="M3 14h36" stroke="currentColor" strokeWidth="2" />
          </svg>
          Site root
        </div>
        <div className={styles.branches}>
          <MapBranch name="Site files" labels={map.files} active={target?.branch === "files"} current={target?.label} />
          <MapBranch name="Linked pages" labels={map.pages} active={target?.branch === "pages"} current={target?.label} />
        </div>
      </div>
    </div>
  );
}
