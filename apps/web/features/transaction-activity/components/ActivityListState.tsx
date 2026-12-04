import { CircleAlert, History, Loader2, Search } from "lucide-react";
import { Button } from "@pos/ui";

export function ActivityListState({
  title, detail, loading, filtered, compact, onRetry,
}: {
  title: string;
  detail?: string;
  loading?: boolean;
  filtered?: boolean;
  compact?: boolean;
  onRetry?: () => void;
}) {
  const Icon = loading ? Loader2 : onRetry ? CircleAlert : filtered ? Search : History;
  return (
    <div
      role={onRetry ? "alert" : "status"}
      className={`flex flex-wrap items-center justify-center gap-2 px-4 text-center ${compact
        ? "min-h-12 border-y border-surface-100 py-2"
        : "min-h-36 flex-col py-7"
      }`}
    >
      <Icon className={`h-5 w-5 ${onRetry ? "text-red-700" : "text-surface-500"} ${loading ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
      <p className="text-sm font-semibold text-surface-800">{title}</p>
      {detail && <p className="text-sm text-surface-600">{detail}</p>}
      {onRetry && <Button type="button" size="sm" variant="secondary" onClick={onRetry}>Coba lagi</Button>}
    </div>
  );
}
