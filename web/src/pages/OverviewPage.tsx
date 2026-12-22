import NumberFlow from "@number-flow/react";
import { useQuery } from "@tanstack/react-query";
import { Activity, ArrowDownUp, Cpu, HardDrive, Network, Play, RefreshCw, Square } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { Sparkline } from "@/components/sparkline";
import { TrafficRollupChart } from "@/components/traffic-rollup-chart";
import { Badge, Button, Card, InlineAlert } from "@/components/ui/primitives";
import { api, opsApi, type HostMetricsSnapshot, type ZurvanMetricsSnapshot } from "@/lib/api";
import { STAGGER_CONTAINER, STAGGER_ITEM } from "@/lib/motion";
import { useI18n } from "@/lib/i18n";
import { formatBytes, formatRate, formatUptime } from "@/lib/utils";

export function OverviewPage({
  latestHost,
  hostHistory,
  zurvanMetrics,
}: {
  latestHost: HostMetricsSnapshot | null;
  hostHistory: HostMetricsSnapshot[];
  zurvanMetrics: ZurvanMetricsSnapshot | null;
}) {
  const { t } = useI18n();
  const [actionError, setActionError] = useState<string | null>(null);
  const { data: trafficSummary } = useQuery({
    queryKey: ["traffic-summary"],
    queryFn: opsApi.trafficSummary,
    refetchInterval: 10_000,
  });
  const { data: status, refetch } = useQuery({
    queryKey: ["zurvan-status"],
    queryFn: api.zurvanStatus,
    refetchInterval: 5000,
  });

  const { data: rollups } = useQuery({
    queryKey: ["traffic-rollups-hourly"],
    queryFn: () => opsApi.trafficRollups("user", "hourly", 24),
    refetchInterval: 30000,
  });

  const rollupPoints = rollups ?? [];
  const rollupDownTotal = rollupPoints.reduce((acc, p) => acc + p.bytes_down, 0);
  const rollupUpTotal = rollupPoints.reduce((acc, p) => acc + p.bytes_up, 0);
  const rollupTotal = rollupDownTotal + rollupUpTotal;

  const memPct =
    latestHost && latestHost.memory_total_bytes > 0
      ? Number(((latestHost.memory_used_bytes / latestHost.memory_total_bytes) * 100).toFixed(1))
      : 0;
  const cpuPct = latestHost ? Number(latestHost.cpu_usage_percent.toFixed(1)) : 0;
  const activeConns = zurvanMetrics?.active_connections ?? status?.health?.active_connections ?? 0;
  const generation = zurvanMetrics?.generation ?? status?.health?.generation ?? 0;

  const cpuSeries = hostHistory.map((h) => h.cpu_usage_percent);
  const netSeries = hostHistory.map((h) => h.net_rx_bytes_per_sec + h.net_tx_bytes_per_sec);

  const runAction = async (label: string, fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
      toast.success(label);
      void refetch();
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("Action failed");
      setActionError(msg);
      toast.error(msg);
    }
  };

  const stateTone =
    status?.supervisor_state === "running"
      ? "blue"
      : status?.supervisor_state === "crashed" || status?.supervisor_state === "not_installed"
        ? "orange"
        : "grey";

  return (
    <motion.div
      variants={STAGGER_CONTAINER}
      initial="hidden"
      animate="show"
      className="space-y-5"
    >
      <motion.div variants={STAGGER_ITEM} className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#FDFDFD]">{t("overview.title")}</h1>
          <p className="text-xs text-[#6E6E6E]">
            {t("overview.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            onClick={() => runAction("thehole started", api.zurvanStart)}
          >
            <Play className="h-3.5 w-3.5" strokeWidth={1.75} /> {t("overview.startCore")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => runAction("thehole restarted", api.zurvanRestart)}
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} /> {t("overview.restart")}
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => runAction("thehole stopped", api.zurvanStop)}
          >
            <Square className="h-3.5 w-3.5" strokeWidth={1.75} /> {t("overview.stop")}
          </Button>
        </div>
      </motion.div>

      <InlineAlert message={actionError ?? status?.last_error ?? null} onDismiss={() => setActionError(null)} />

      <motion.div variants={STAGGER_ITEM} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-5 p-5 flex flex-col justify-between gap-4 hover-lift">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium text-[#FDFDFD]">
              <Cpu className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
              {t("overview.coreEngine")}
            </div>
            <Badge tone={stateTone}>{t(`status.${status?.supervisor_state ?? "checking"}`)}</Badge>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 py-2 border-y border-[#6E6E6E]/25">
            <div>
              <div className="text-xs text-[#6E6E6E]">{t("overview.activeSessions")}</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#FDFDFD] mt-1">
                <NumberFlow value={activeConns} />
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6E6E6E]">{t("overview.onlineClients")}</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-emerald-400 mt-1">
                <NumberFlow value={trafficSummary?.online_users ?? 0} />
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6E6E6E]">{t("overview.configGeneration")}</div>
              <div className="text-2xl font-semibold font-mono tabular-nums text-[#007BB5] mt-1">
                #<NumberFlow value={generation} />
              </div>
            </div>
          </div>
          {trafficSummary && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <span className="text-[#FDFDFD]/90">
                {t("overview.totalTraffic")}: <strong>{formatBytes(trafficSummary.total_bytes)}</strong>
              </span>
              <span className="flex items-center gap-3">
                <span className="text-[#007BB5]">↓ {formatBytes(trafficSummary.total_down_bytes)}</span>
                <span className="text-[#F08700]">↑ {formatBytes(trafficSummary.total_up_bytes)}</span>
              </span>
            </div>
          )}

          <div className="flex items-center justify-between text-xs font-mono text-[#6E6E6E]">
            <span className="truncate">{status?.binary_path ?? "zurvan"}</span>
            <span>{status?.pid ? `PID ${status.pid}` : t("overview.standby")}</span>
          </div>
        </Card>

        <Card className="lg:col-span-7 p-5 space-y-4 hover-lift">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium">
              <ArrowDownUp className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
              {t("overview.networkThroughput")}
            </div>
            <Badge tone="blue" className="font-mono">
              <Network className="h-3 w-3" strokeWidth={1.75} />
              {latestHost ? formatRate(latestHost.net_rx_bytes_per_sec) : "0 B/s"} RX
            </Badge>
          </div>

          <Sparkline values={netSeries} stroke="#007BB5" height={88} />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#6E6E6E]">
            <span>TX {latestHost ? formatRate(latestHost.net_tx_bytes_per_sec) : "0 B/s"}</span>
            <span>{t("overview.openDescriptors")}: {latestHost?.open_fds ?? 0}</span>
            <span>{t("overview.hostUptime")}: {latestHost ? formatUptime(latestHost.uptime_secs) : "--"}</span>
          </div>
        </Card>
      </motion.div>

      <motion.div variants={STAGGER_ITEM} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-7 p-5 space-y-4 hover-lift">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Activity className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
              {t("overview.cpuUtilization")}
              {latestHost && (
                <Badge tone="grey" className="font-mono text-[11px]">
                  {latestHost.cpu_physical_cores === latestHost.cpu_logical_cores
                    ? `${latestHost.cpu_logical_cores} ${t("overview.cores")}`
                    : `${latestHost.cpu_physical_cores} ${t("overview.cores")} · ${latestHost.cpu_logical_cores} ${t("overview.threads")}`}
                </Badge>
              )}
            </div>
            <div className="text-lg font-semibold font-mono tabular-nums text-[#FDFDFD]">
              <NumberFlow value={cpuPct} suffix="%" />
            </div>
          </div>
          <Sparkline values={cpuSeries} stroke={cpuPct > 85 ? "#F08700" : "#007BB5"} height={76} />
          <div className="space-y-2 border-t border-[#6E6E6E]/20 pt-3">
            <div className="text-xs font-medium text-[#FDFDFD] truncate">
              {latestHost?.cpu_brand || t("overview.detectingCpu")}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
              <div className="rounded-lg bg-[#161616] px-2.5 py-2">
                <div className="text-[10px] text-[#6E6E6E]">{t("overview.coresThreads")}</div>
                <div className="text-[#FDFDFD] mt-0.5">
                  {latestHost
                    ? `${latestHost.cpu_physical_cores} ${t("overview.cores")} / ${latestHost.cpu_logical_cores} ${t("overview.threads")}`
                    : "--"}
                </div>
              </div>
              <div className="rounded-lg bg-[#161616] px-2.5 py-2">
                <div className="text-[10px] text-[#6E6E6E]">{t("overview.clock")}</div>
                <div className="text-[#FDFDFD] mt-0.5">
                  {latestHost && latestHost.cpu_freq_mhz > 0
                    ? `${(latestHost.cpu_freq_mhz / 1000).toFixed(2)} GHz`
                    : "--"}
                </div>
              </div>
              <div className="rounded-lg bg-[#161616] px-2.5 py-2">
                <div className="text-[10px] text-[#6E6E6E]">{t("overview.arch")}</div>
                <div className="text-[#FDFDFD] mt-0.5">{latestHost?.cpu_arch ?? "--"}</div>
              </div>
              <div className="rounded-lg bg-[#161616] px-2.5 py-2">
                <div className="text-[10px] text-[#6E6E6E]">{t("overview.loadAvg")}</div>
                <div className="text-[#FDFDFD] mt-0.5">
                  {latestHost
                    ? `${latestHost.load_one.toFixed(2)} / ${latestHost.load_five.toFixed(2)}`
                    : "--"}
                </div>
              </div>
            </div>
          </div>
        </Card>

        <Card className="lg:col-span-5 p-5 flex flex-col justify-between gap-4 hover-lift">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium">
              <HardDrive className="h-4 w-4 text-[#6E6E6E]" strokeWidth={1.75} />{t("Memory Pressure")}</div>
            <Badge tone={memPct > 85 ? "orange" : "grey"} className="font-mono">
              <NumberFlow value={memPct} suffix="%" />
            </Badge>
          </div>

          <div className="space-y-2">
            <div className="h-2.5 w-full rounded-full bg-[#161616] overflow-hidden border border-[#6E6E6E]/25">
              <motion.div
                initial={false}
                animate={{ scaleX: Math.min(memPct / 100, 1) }}
                transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
                className="h-full w-full origin-left rounded-full"
                style={{ backgroundColor: memPct > 85 ? "#F08700" : "#007BB5" }}
              />
            </div>
            <div className="flex justify-between text-xs font-mono text-[#6E6E6E]">
              <span>{t("overview.ramUsed")}: {latestHost ? formatBytes(latestHost.memory_used_bytes) : "--"}</span>
              <span>{t("overview.total")}: {latestHost ? formatBytes(latestHost.memory_total_bytes) : "--"}</span>
            </div>
          </div>

          <div className="text-xs font-mono text-[#6E6E6E] border-t border-[#6E6E6E]/20 pt-3">
            Swap:{" "}
            {latestHost
              ? `${formatBytes(latestHost.swap_used_bytes)} / ${formatBytes(latestHost.swap_total_bytes)}`
              : "--"}
          </div>
        </Card>
      </motion.div>

      <motion.div variants={STAGGER_ITEM}>
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <ArrowDownUp className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
              {t("overview.traffic24h")}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-3 text-xs font-mono text-[#6E6E6E]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-[#007BB5]" />
                  {t("overview.download")} {formatBytes(rollupDownTotal)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-[#6E6E6E]" />
                  {t("overview.upload")} {formatBytes(rollupUpTotal)}
                </span>
              </div>
              <Badge tone="blue" className="font-mono">
                {formatBytes(rollupTotal)}
              </Badge>
            </div>
          </div>
          {rollupPoints.length === 0 ? (
            <div className="flex h-36 items-center justify-center rounded-lg bg-[#161616] border border-[#6E6E6E]/20 text-xs text-[#6E6E6E]">{t("Hourly traffic buckets will appear here as users transfer data through thehole.")}</div>
          ) : (
            <TrafficRollupChart points={rollupPoints} height={184} />
          )}
        </Card>
      </motion.div>
    </motion.div>
  );
}
