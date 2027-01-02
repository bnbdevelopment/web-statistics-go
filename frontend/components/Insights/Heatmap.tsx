"use client";

import { Empty } from "antd";
import { useThemeMode } from "../ThemeProvider";
import { number } from "./insights";
import styles from "./Insights.module.css";

const days = ["Hétfő", "Kedd", "Szerda", "Csütörtök", "Péntek", "Szombat", "Vasárnap"];
const hours = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"));
const lightLevels = ["#F4F4F5", "#E2D9FB", "#C5B2F7", "#6F43D6", "#4B1FB8", "#22207F"];
const darkLevels = ["#161618", "#262547", "#342B6E", "#4B2B9E", "#6519D4", "#B88CFF"];

export default function Heatmap({ rows }: { rows: number[][] }) {
  const { resolved } = useThemeMode();
  const isDark = resolved === "dark";
  const levels = isDark ? darkLevels : lightLevels;
  const max = Math.max(...rows.flat());
  if (!max) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nincs megjeleníthető kérés." />;
  }

  return (
    <>
      <div className={styles.legend}>
        <strong>Kérések száma nap és óra szerint</strong>
        <span>
          0
          {levels.map(color => <i key={color} aria-hidden="true" style={{ backgroundColor: color }} />)}
          {number(max)}
        </span>
      </div>
      <div
        className={styles.scroll}
        role="region"
        aria-label="Heti hőtérkép, budapesti idő szerint"
        tabIndex={0}
      >
        <table className={styles.heatmap} aria-label="Kérések száma a hét napjai és órák szerint">
          <thead>
            <tr>
              <th scope="col">Nap / óra</th>
              {hours.map(hour => <th key={hour} scope="col">{hour}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, day) => (
              <tr key={days[day]}>
                <th scope="row">{days[day]}</th>
                {row.map((count, hour) => {
                  const level = Math.ceil((count / max) * (levels.length - 1));
                  const textColor = isDark
                    ? level === 5 ? "#121317" : level === 4 ? "#FFFFFF" : "#F4F5F9"
                    : level >= 3 ? "#FFFFFF" : "#121317";
                  return (
                    <td
                      key={hour}
                      title={`${days[day]} ${hours[hour]}:00 – ${number(count)} kérés`}
                      style={{ backgroundColor: levels[level], color: textColor }}
                    >
                      {count ? number(count) : <span className={styles.hidden}>0</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={styles.note}>
        A cellák a kiválasztott időszak kéréseit összesítik budapesti idő szerint.
        Az üres cellákban nincs rögzített kérés.
      </div>
    </>
  );
}
