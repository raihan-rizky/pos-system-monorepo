import type { FinancialWeekPoint } from "../contracts";
import { compactFinancialRupiah } from "./FinancialReviewFinding";
import styles from "./financial-review.module.css";

export type WeeklyMetric = keyof Pick<FinancialWeekPoint, "grossProfit" | "netCash" | "receivables" | "payables">;

export const WEEKLY_METRIC_LABEL = {
  grossProfit: "Laba kotor",
  netCash: "Arus kas bersih",
  receivables: "Saldo piutang",
  payables: "Saldo utang",
} satisfies Record<WeeklyMetric, string>;

const WIDTH = 420;
const HEIGHT = 100;
const PADDING_Y = 9;

export function WeeklyTrendPlot({ weeks, metrics, selected, detailed = false, markers = true }: {
  weeks: FinancialWeekPoint[];
  metrics: readonly WeeklyMetric[];
  selected: number;
  detailed?: boolean;
  markers?: boolean;
}) {
  const values = weeks.flatMap((week) => metrics.map((metric) => week[metric])).filter((value) => value !== null);
  if (!values.length) return <p className={styles.noPlot}>Data grafik belum tersedia.</p>;

  const max = Math.max(...values);
  const min = Math.min(...values);
  const x = (index: number) => (index + 0.5) * WIDTH / weeks.length;
  const y = (value: number) => min === max ? HEIGHT / 2 : PADDING_Y + (max - value) * (HEIGHT - 2 * PADDING_Y) / (max - min);
  const ticks = min === max ? [max] : [max, (min + max) / 2, min];

  return <div className={detailed ? styles.detailPlot : styles.sparkline} aria-hidden="true">
    {detailed && <div className={styles.axis}>
      {ticks.map((value) => <span key={value} style={{ top: `${y(value)}%` }}>{compactFinancialRupiah(value)}</span>)}
    </div>}
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" focusable="false">
      {detailed && ticks.map((value) =>
        <line key={value} className={styles.gridLine} x1={0} x2={WIDTH} y1={y(value)} y2={y(value)} vectorEffect="non-scaling-stroke" />)}
      {detailed && <line className={styles.weekCursor} x1={x(selected)} x2={x(selected)} y1={0} y2={HEIGHT} vectorEffect="non-scaling-stroke" />}
      {metrics.map((metric) => {
        let startsSegment = true;
        let path = "";
        for (const [index, week] of weeks.entries()) {
          const value = week[metric];
          if (value === null) {
            startsSegment = true;
            continue;
          }
          path += `${startsSegment ? "M" : "L"}${x(index)},${y(value)} `;
          startsSegment = false;
        }
        return <path key={metric} className={styles.trendLine} data-metric={metric} d={path} vectorEffect="non-scaling-stroke" />;
      })}
    </svg>
    {markers && <div className={styles.pointLayer}>{metrics.map((metric) => weeks.map((week, index) => {
      const value = week[metric];
      return value === null ? null : <span key={`${metric}-${week.dateFrom}`} data-metric={metric}
        className={index === selected ? styles.activePoint : styles.point}
        style={{ left: `${x(index) / WIDTH * 100}%`, top: `${y(value) / HEIGHT * 100}%` }} />;
    }))}</div>}
  </div>;
}
