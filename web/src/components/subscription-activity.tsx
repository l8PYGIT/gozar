import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { ConfirmAction } from "./confirm-action";
import { Button, Input, InlineAlert } from "./ui/primitives";

type Data = {
  limit: number;
  devices: [string, string][];
  history: [string, string, string][];
};
export function SubscriptionActivity({ id, fa }: { id: string; fa: boolean }) {
  const url = "/subscriptions/" + id + "/activity";
  const cache = useQueryClient();
  const q = useQuery({
    queryKey: ["device-list", id],
    queryFn: () => apiFetch<Data>(url),
    refetchInterval: 30000,
  });
  const [limit, set] = useState<string | null>(null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState<string | null>(null);
  const save = async (change: { limit?: number; remove?: string }) => {
    wait(true);
    fail(null);
    try {
      const result = await apiFetch<Data>(url, {
        method: "PUT",
        body: JSON.stringify(change),
      });
      cache.setQueryData(["device-list", id], result);
      set(null);
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  };
  const date = (v: string) =>
    new Date(v.replace(" ", "T") + "Z").toLocaleString(fa ? "fa-IR" : "en");
  return (
    <div className="space-y-3 rounded-xl bg-[#161616] p-4 text-xs leading-6">
      <InlineAlert message={error ?? q.error?.message ?? null} />
      {q.data && (
        <>
          <h3 className="text-sm font-semibold">
            {fa ? "دستگاه‌های اشتراک" : "Subscription Devices"} ·{" "}
            {q.data.devices.length}
          </h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save({ limit: Number(limit) });
            }}
            className="flex items-end gap-2"
          >
            <label>
              {fa ? "سقف دستگاه (۰ نامحدود)" : "Device limit (0 unlimited)"}
              <Input
                type="number"
                dir="ltr"
                min={0}
                max={1000}
                required
                value={limit ?? q.data.limit}
                onChange={(e) => set(e.target.value)}
              />
            </label>
            <Button disabled={busy || limit === null}>
              {fa ? "ذخیره" : "Save"}
            </Button>
          </form>
          <p className="text-[#F08700]">
            {fa
              ? "با تعیین سقف، فقط کلاینت‌های دارای X-HWID می‌توانند اشتراک بگیرند. لینک‌های تکی در پورتال مخفی می‌شوند. این محدودیت روی کانفیگ‌های قبلاً دریافت‌شده اثر ندارد."
              : "A limit requires X-HWID on subscription downloads and hides individual portal links. Previously downloaded configs remain usable."}
          </p>
          {q.data.devices.map(([digest, at]) => (
            <div
              className="flex items-center justify-between gap-2"
              key={digest}
            >
              <bdi>{digest.slice(0, 10)}</bdi>
              <bdi>{date(at)}</bdi>
              <ConfirmAction
                disabled={busy}
                label={fa ? "حذف" : "Remove"}
                description={digest.slice(0, 10)}
                run={() => save({ remove: digest })}
              />
            </div>
          ))}
          {!!q.data.devices.length && (
            <ConfirmAction
              disabled={busy}
              label={fa ? "بازنشانی دستگاه‌ها" : "Reset Devices"}
              description={
                fa ? "همه جایگاه‌ها آزاد می‌شوند." : "Release all device slots?"
              }
              run={() => save({ remove: "all" })}
            />
          )}
          <details>
            <summary className="cursor-pointer">
              {fa ? "تاریخچه دریافت اشتراک" : "Recent Downloads"} ·{" "}
              {q.data.history.length}
            </summary>
            {q.data.history.map(([at, format, client], i) => (
              <div
                className="flex flex-wrap gap-2 py-1 border-b border-[#6E6E6E]/25"
                key={i}
              >
                <bdi>{date(at)}</bdi>
                <span className="ms-auto">
                  {format} · {client}
                </span>
              </div>
            ))}
          </details>
        </>
      )}
    </div>
  );
}
