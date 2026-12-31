import { Empty } from "antd";
import { number } from "./insights";
import styles from "./Insights.module.css";

const days = ["Hétfő", "Kedd", "Szerda", "Csütörtök", "Péntek", "Szombat", "Vasárnap"];
const hours = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"));
const levels = ["#eff2f6", "#d4eaff", "#94caff", "#53a4ed", "#1766b6", "#0f4c81"];

export default function Heatmap({ rows }: { rows: number[][] }) {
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
                  return (
                    <td
                      key={hour}
                      title={`${days[day]} ${hours[hour]}:00 – ${number(count)} kérés`}
                      style={{ backgroundColor: levels[level], color: level >= 4 ? "#fff" : "#102540" }}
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
