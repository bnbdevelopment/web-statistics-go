import { Alert, Empty } from "antd";
import { dateTime, number, signed, type Anomaly } from "./insights";
import styles from "./Insights.module.css";

function Hour({ item }: { item: Anomaly }) {
  const { hour, requests, expected } = item;
  const spike = requests > expected;
  return (
    <li className={styles.hour}>
      <strong className={spike ? styles.rise : styles.fall}>
        {spike ? "Kiugrás" : "Visszaesés"}
        {expected > 0 && ` (${signed(((requests - expected) / expected) * 100)}%)`}
      </strong>
      <time dateTime={hour}>{dateTime(new Date(hour))}</time>
      <span><b>{number(requests)}</b> kérés, a várt érték {number(expected)}</span>
    </li>
  );
}

export default function Anomalies({ items, hasTraffic, comparedHours }: { items: Anomaly[]; hasTraffic: boolean; comparedHours: number }) {
  if (!hasTraffic && !items.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="A kiválasztott időszakban nem érkezett kérés." />;
  }

  const spikes = items.filter(item => item.requests > item.expected).length;
  return (
    <Alert
      showIcon
      type={items.length ? "warning" : "info"}
      message={
        <strong>
          {items.length
            ? `Szokatlan óránkénti forgalom (${spikes} kiugrás, ${items.length - spikes} visszaesés)`
            : comparedHours > 0
              ? "Az összehasonlítható órákban nem észleltünk szokatlan forgalmat."
              : "Még nincs elég adat az óránkénti eltérések vizsgálatához."}
        </strong>
      }
      description={
        <>
          {items.length > 0 && (
            <ul className={styles.hours}>
              {items.slice(0, 2).map(item => <Hour key={item.hour} item={item} />)}
            </ul>
          )}
          {items.length > 2 && (
            <details className={styles.more}>
              <summary>További {items.length - 2} eltérés</summary>
              <ul className={styles.hours}>
                {items.slice(2).map(item => <Hour key={item.hour} item={item} />)}
              </ul>
            </details>
          )}
          <div className={styles.note}>
            {comparedHours > 0 && `Összesen ${number(comparedHours)} órát vizsgáltunk. `}
            A lezárt órák forgalmát az előző négy hét azonos napján, ugyanabban az órában
            mért kérésszámok mediánjához viszonyítjuk. Az összehasonlításhoz legalább három hét
            adata szükséges. Az időpontok budapesti idő szerint értendők.
            {items.length === 24 && " A lista a 24 legnagyobb eltérést mutatja."}
          </div>
        </>
      }
    />
  );
}
