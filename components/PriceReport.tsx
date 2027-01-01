import TimeAgo from "@/components/TimeAgo";
import { formatWon } from "@/lib/format";
import type { DropScoreResult } from "@/lib/dropMetrics";
import { averagePeriodLabel, lowestPeriodLabel } from "@/lib/dropMetrics";
import { PriceStats, Verdict } from "@/lib/priceReport";

/** 가격 리포트: 최종 판정 배너 + 가격 분석표 + 신뢰도. */
export default function PriceReport({
  stats,
  verdict,
  listPrice,
  dropScore,
  lastCheckedAt,
}: {
  stats: PriceStats;
  verdict: Verdict;
  listPrice: number;
  dropScore?: DropScoreResult;
  lastCheckedAt?: string | null;
}) {
  const d = stats.trackedDays;
  const baseConfidence = d >= 90 && stats.observedDays >= 60 ? 90 : d >= 30 && stats.observedDays >= 30 ? 78 : d >= 7 && stats.observedDays >= 7 ? 48 : 20;
  const ageHours = lastCheckedAt ? (Date.now() - new Date(lastCheckedAt).getTime()) / 3600000 : Infinity;
  const confidence = ageHours > 168 ? Math.min(baseConfidence, 20) : ageHours > 24 ? Math.min(baseConfidence, 48) : baseConfidence;
  const confidenceLabel = confidence >= 75 ? "높음" : confidence >= 40 ? "보통" : "낮음";
  // 카드·상세 상단·리포트가 모두 같은 4단계 판정 문구를 사용한다.
  const displayTitle = dropScore?.label ?? verdict.title;
  const displayIcon =
    dropScore?.tone === "hot" || dropScore?.tone === "good"
      ? "🟢"
      : dropScore?.tone === "ok"
        ? "🟡"
        : dropScore?.tone === "weak"
          ? "🔵"
          : "🟠";
  const rows: { label: string; value: number | null; hi?: boolean }[] = [
    { label: "마지막 확인가", value: stats.current, hi: true },
    { label: averagePeriodLabel(d), value: stats.avg30 },
    { label: lowestPeriodLabel(d), value: d >= 90 ? stats.min90 : stats.minAll },
    ...(d >= 90 ? [{ label: "90일 평균", value: stats.avg90 }] : []),
  ];
  if (listPrice > 0) rows.push({ label: "정가/원가", value: listPrice });

  return (
    <div className="flex flex-col gap-4">
      {/* 최종 판정 */}
      <div className={`rounded-xl border p-4 ${verdict.cls}`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-lg font-extrabold">
              <span>{displayIcon}</span>
              <span>{displayTitle}</span>
            </div>
              <p className="mt-0.5 text-sm font-medium opacity-90">
                {dropScore?.reason ?? verdict.reason}
              </p>
          </div>
          {dropScore && (
            <div className="rounded-lg bg-white/70 px-3 py-2 text-right">
              <div className="text-sm font-bold opacity-70">가격 점수</div>
              <div className="text-2xl font-extrabold leading-none">
                {dropScore.score !== null ? dropScore.score : "-"}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-extrabold text-gray-900">가격판정 신뢰도</div>
            <div className="mt-0.5 text-sm text-gray-500">관측 {stats.observedDays}일 · 총 {stats.points}회 수집</div>
          </div>
          <span className="text-sm font-extrabold text-gray-700">{confidenceLabel}</span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-gray-100">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${confidence}%` }} />
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500">
          <span>추적 {d}일</span>
          <span>가격 관측 {stats.observedDays}일</span>
          <span>원본 수집 {stats.points}회</span>
          {lastCheckedAt && <span suppressHydrationWarning>최근 확인 <TimeAgo iso={lastCheckedAt} /></span>}
        </div>
        {!stats.enoughData && <p className="mt-2 text-sm font-medium text-amber-700">가격 이력 부족 · 판정 참고용</p>}
        {ageHours > 24 && <p className="mt-2 text-sm font-medium text-amber-700">마지막 확인 이후 가격이 바뀌었을 수 있습니다.</p>}
      </div>

      {/* 가격 분석표 */}
      <div className="overflow-hidden rounded-xl border border-gray-200">
        <table className="w-full text-sm">
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.label}
                className={`border-b border-gray-100 last:border-0 ${
                  r.hi ? "bg-brand/5" : ""
                }`}
              >
                <td className="px-4 py-2.5 text-gray-700">{r.label}</td>
                <td
                  className={`px-4 py-2.5 text-right font-bold tabular-nums ${
                    r.hi ? "text-brand" : "text-gray-900"
                  }`}
                >
                  {r.value != null ? formatWon(r.value) : "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-[12px] text-gray-600">
        📊 가격 추적 {stats.trackedDays}일 · {stats.observedDays}일의 일별 대표가격 기준.
        {stats.avg30 && ` 마지막 확인가보다 낮았던 관측 기록은 ${stats.percentile}%입니다(같은 가격 제외).`}
      </p>
    </div>
  );
}
