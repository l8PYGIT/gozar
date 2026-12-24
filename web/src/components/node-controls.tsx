import { Sparkline } from "./sparkline";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, RefreshCw, Settings2 } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";
import { apiFetch, getBasePath, type NodeRecord } from "@/lib/api";
import { formatBytes } from "@/lib/utils";
import { ConfirmAction } from "./confirm-action";
import { Switch } from "./ui/switch";
import { Badge, Button, InlineAlert, Input } from "./ui/primitives";

type Control = {
  id: string;
  paused: boolean;
  cap: number;
  used: number;
  monthly: boolean;
};
type Change =
  | { action: "pause" | "resume" | "reset" | "sync" }
  | { action: "quota"; cap: number; monthly: boolean };
type ActivityData = {
  samples: {
    hour: number;
    total: number;
    agent: string | null;
    core: string | null;
    connections: number;
  }[];
  users: Record<string, number>;
  history: { at: string; actor: string; change: Change }[];
};
export function useControls(enabled: boolean, fa: boolean) {
  const client = useQueryClient();
  const [selected, select] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ["node-controls"],
    queryFn: () => apiFetch<Control[]>("/nodes/controls"),
    enabled,
    refetchInterval: enabled ? 10000 : false,
  });
  const apply = async (ids: string[], change: Change) => {
    if (busy) return;
    setBusy(true);
    try {
      await apiFetch("/nodes/controls", {
        method: "PUT",
        body: JSON.stringify({ ids, change }),
      });
      select([]);
      await Promise.all(
        ["node-controls", "node-assignments", "node-activity"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      toast.success(
        fa
          ? "ثبت شد. اعمال روی سرور در همگام‌سازی بعدی Agent انجام می‌شود."
          : "Saved. Takes effect at the next Agent sync.",
      );
    } finally {
      setBusy(false);
    }
  };
  const batch = enabled && (
    <div className="flex flex-wrap gap-2 items-center text-xs">
      {query.error && <InlineAlert message={query.error.message} />}
      {selected.length > 0 && (
        <>
          <span>
            {fa ? "انتخاب‌شده" : "Selected"} · {selected.length}
          </span>
          <ConfirmAction
            disabled={busy}
            label={fa ? "توقف" : "Pause"}
            description={
              fa
                ? "اتصال کاربران نودهای انتخابی قطع می‌شود."
                : "Disconnect users on selected nodes?"
            }
            run={() => apply(selected, { action: "pause" })}
          />
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              apply(selected, { action: "resume" }).catch((e) =>
                toast.error(String(e)),
              )
            }
          >
            {fa ? "فعال‌سازی" : "Resume"}
          </Button>
          <ConfirmAction
            disabled={busy}
            label={fa ? "تأیید مجدد" : "Reconfirm"}
            description={
              fa
                ? "تا تأیید بعدی Agent، مسیرها از اشتراک حذف می‌شوند."
                : "Hide routes until the next Agent acknowledgment?"
            }
            run={() => apply(selected, { action: "sync" })}
          />
          <Button size="sm" variant="ghost" onClick={() => select([])}>
            {fa ? "لغو انتخاب" : "Clear"}
          </Button>
        </>
      )}
    </div>
  );
  return {
    fa,
    selected,
    select,
    apply,
    busy,
    batch,
    controls: query.data ?? [],
  };
}

export function NodeControls({
  node,
  tools,
}: {
  node: NodeRecord;
  tools: ReturnType<typeof useControls>;
}) {
  const { fa, selected, select, controls, busy, apply } = tools;
  const c = controls.find((c) => c.id === node.id);
  const [open, show] = useState(false);
  const [limit, setLimit] = useState("");
  const [monthly, setMonthly] = useState(false);
  const activity = useQuery({
    queryKey: ["node-activity", node.id],
    queryFn: () => apiFetch<ActivityData>("/nodes/" + node.id + "/activity"),
    enabled: !!c && open,
    refetchInterval: open ? 10000 : false,
  });
  const samples = activity.data?.samples ?? [];
  const latest = samples.at(-1);
  if (!c) return null;
  const exhausted = c.cap > 0 && c.used >= c.cap;
  const names = fa
    ? {
        pause: "توقف",
        resume: "فعال‌سازی",
        reset: "بازنشانی",
        quota: "سقف مصرف",
        sync: "تأیید مجدد",
      }
    : {
        pause: "Pause",
        resume: "Resume",
        reset: "Reset",
        quota: "Quota",
        sync: "Reconfirm",
      };
  return (
    <section className="w-full space-y-3 text-xs">
      <div className="flex flex-wrap gap-2 items-center">
        <label className="flex items-center gap-2">
          <Switch
            size="sm"
            checked={selected.includes(node.id)}
            onCheckedChange={(v) =>
              select(
                v
                  ? [...selected, node.id]
                  : selected.filter((id) => id !== node.id),
              )
            }
          />
          {fa ? "انتخاب" : "Select"}
        </label>
        {c.paused && <Badge tone="orange">{fa ? "متوقف" : "Paused"}</Badge>}
        {exhausted && (
          <Badge tone="orange">{fa ? "پایان سهمیه" : "Quota reached"}</Badge>
        )}
        <bdi className="ms-auto font-mono">
          {formatBytes(c.used)} / {c.cap ? formatBytes(c.cap) : "∞"}
        </bdi>
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          onClick={() => {
            setLimit(String(c.cap / 2 ** 30));
            setMonthly(c.monthly);
            show(!open);
          }}
        >
          <Settings2 size={15} />
          {fa ? "مصرف و فعالیت" : "Usage & Activity"}
        </Button>
      </div>
      {open && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-3 bg-[#242424] rounded-xl p-3"
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void apply([node.id], {
                action: "quota",
                monthly,
                cap: Math.round(Number(limit) * 2 ** 30),
              }).catch((e) => toast.error(String(e)));
            }}
          >
            <label>
              {fa
                ? "سقف مصرف به گیگابایت (۰ نامحدود)"
                : "Limit in GiB (0 unlimited)"}
              <Input
                type="number"
                step="any"
                min={0}
                required
                dir="ltr"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
              />
            </label>
            <label className="flex items-center gap-2">
              <Switch
                size="sm"
                checked={monthly}
                onCheckedChange={setMonthly}
              />
              {fa ? "بازنشانی اول ماه میلادی (UTC)" : "Reset monthly (UTC)"}
            </label>
            <p>
              {fa
                ? "با رسیدن به سقف، مسیر در همگام‌سازی بعدی متوقف می‌شود."
                : "At the limit, service stops on the next sync."}
            </p>
            <div className="flex gap-2 flex-wrap items-center">
              <Button size="sm" disabled={busy}>
                {fa ? "ذخیره سقف" : "Save Limit"}
              </Button>
              <a className="underline" href={getBasePath() + "/traffic-rates"}>
                {fa ? "ضریب مصرف" : "Traffic Rates"}
              </a>
            </div>
          </form>
          <div className="flex flex-wrap gap-1">
            <ConfirmAction
              disabled={busy}
              label={names.reset}
              description={
                fa
                  ? "مصرف دورهٔ نود صفر می‌شود. آمار کل و مصرف کاربران حفظ می‌شود."
                  : "Reset node period usage? Lifetime and user totals stay unchanged."
              }
              run={() => apply([node.id], { action: "reset" })}
            />
            <ConfirmAction
              disabled={busy}
              label={c.paused ? names.resume : names.pause}
              description={
                fa
                  ? "تغییر وضعیت در همگام‌سازی بعدی Agent اعمال می‌شود."
                  : "Change service state on next Agent sync?"
              }
              run={() =>
                apply([node.id], { action: c.paused ? "resume" : "pause" })
              }
            />
            <ConfirmAction
              disabled={busy}
              label={names.sync}
              description={
                fa
                  ? "تا تأیید بعدی Agent، این نود در اشتراک نمایش داده نمی‌شود."
                  : "Hide this node until the next Agent acknowledgment?"
              }
              run={() => apply([node.id], { action: "sync" })}
            />
          </div>
          <div className="flex items-center gap-2">
            <Activity size={14} />
            {fa
              ? "اتصال‌های فعال و تاریخچه مدیریت"
              : "Live Connections & Admin History"}
            <Button
              size="icon"
              variant="ghost"
              onClick={() => void activity.refetch()}
            >
              <RefreshCw size={13} />
            </Button>
          </div>
          {latest && (
            <div className="space-y-2">
              <bdi>
                Agent {latest.agent ?? "—"} · Core {latest.core ?? "—"}
              </bdi>
              <div>
                {fa
                  ? "مصرف بین نمونه‌های ساعتی · ۷ روز اخیر"
                  : "Traffic between hourly samples · Last 7 days"}
              </div>
              <Sparkline
                values={samples
                  .slice(1)
                  .map((v, i) => Math.max(0, v.total - samples[i].total))}
              />
            </div>
          )}
          <InlineAlert message={activity.error?.message ?? null} />
          {activity.data && (
            <div className="max-h-44 overflow-y-auto space-y-2">
              {Object.entries(activity.data.users)
                .filter(([, n]) => n > 0)
                .map(([name, n]) => (
                  <div key={name}>
                    {name} · {n}
                  </div>
                ))}
              {!activity.data.history.length && (
                <p>{fa ? "عملیاتی ثبت نشده" : "No actions recorded"}</p>
              )}
              {activity.data.history.map((v, i) => (
                <div key={i} className="flex flex-wrap gap-2">
                  <bdi>{v.actor}</bdi>
                  <span>{names[v.change.action]}</span>
                  <bdi className="ms-auto">
                    {new Date(v.at.replace(" ", "T") + "Z").toLocaleString(
                      fa ? "fa-IR" : "en",
                    )}
                  </bdi>
                </div>
              ))}
            </div>
          )}
        </motion.div>
      )}
    </section>
  );
}
