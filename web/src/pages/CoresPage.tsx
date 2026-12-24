import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { motion } from "motion/react";
import { Cpu, Plus, Pencil, Copy } from "lucide-react";
import { toast } from "sonner";
import { useFleet } from "@/components/fleet";
import { hostId } from "@/lib/hosts";
import { apiFetch, proxyApi, getBasePath } from "@/lib/api";
import { ConfirmAction } from "@/components/confirm-action";
import {
  Card,
  Button,
  Input,
  InlineAlert,
  Badge,
} from "@/components/ui/primitives";
import { Switch } from "@/components/ui/switch";
import { coresQuery, type Profile } from "@/lib/cores";
export function CoresPage() {
  const fleet = useFleet();
  const { fa } = fleet;
  const cache = useQueryClient();
  const q = useQuery(coresQuery);
  const inputs = useQuery({
    queryKey: ["inbounds"],
    queryFn: proxyApi.listInbounds,
  });
  const [draft, set] = useState<Profile | null>(null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState<string | null>(null);
  const edit = (profile: Profile) => {
    set(profile);
    fail(null);
    requestAnimationFrame(() => document.getElementById("core-name")?.focus());
  };
  const save = async () => {
    if (!draft || busy) return;
    wait(true);
    try {
      await apiFetch("/cores", { method: "PUT", body: JSON.stringify(draft) });
      set(null);
      await Promise.all([
        q.refetch(),
        cache.invalidateQueries({ queryKey: ["node-assignments"] }),
      ]);
      toast.success(fa ? "پروفایل ذخیره شد" : "Profile saved");
    } catch (e) {
      fail(String(e));
      await q.refetch();
    } finally {
      wait(false);
    }
  };
  const changed =
    draft?.node_ids.filter((id) => {
      const ids = fleet.row(id)?.inbound_ids ?? [];
      return (
        ids.some((i) => !draft.inbound_ids.includes(i)) ||
        draft.inbound_ids.some((i) => !ids.includes(i))
      );
    }) ?? [];
  const available = (inputs.data ?? []).filter((i) => {
    try {
      return (
        i.protocol === "vless" &&
        !JSON.parse(i.transport_json || "{}")?.node_pair
      );
    } catch {
      return false;
    }
  });
  const toggle = (key: "node_ids" | "inbound_ids", id: string, v: boolean) => {
    if (draft)
      set({
        ...draft,
        [key]: v ? [...draft[key], id] : draft[key].filter((x) => x !== id),
      });
  };
  return (
    <motion.div
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      <header className="flex items-center justify-between flex-wrap gap-3">
        <h1>{fa ? "پروفایل‌های هسته" : "Core Profiles"}</h1>
        <Button
          disabled={!!draft}
          onClick={() =>
            edit({
              id: hostId(),
              revision: 0,
              name: "",
              node_ids: [],
              inbound_ids: [],
            })
          }
        >
          <Plus size={16} />
          {fa ? "پروفایل جدید" : "New Profile"}
        </Button>
      </header>
      <p className="text-sm leading-7">
        {fa
          ? "یک مجموعهٔ اینباند VLESS را به چند نود راه دور اختصاص دهید. مسیریابی و خروجی‌ها مشترک‌اند. تنظیمات جفت‌های Split-IP مستقل باقی می‌ماند."
          : "Share a VLESS listener set across remote nodes. Routing and outbounds remain shared. Split-IP pairs are managed separately."}
      </p>
      <InlineAlert
        message={
          error ??
          q.error?.message ??
          inputs.error?.message ??
          fleet.error?.message ??
          null
        }
      />
      {draft && (
        <Card className="p-5 space-y-4">
          <Input
            id="core-name"
            value={draft.name}
            onChange={(e) => set({ ...draft, name: e.target.value })}
            placeholder={fa ? "نام پروفایل" : "Profile Name"}
          />
          <div className="grid gap-4 md:grid-cols-2 text-sm">
            <div className="space-y-3">
              <strong>
                {fa ? "اینباندها" : "Inbounds"} · {draft.inbound_ids.length}
              </strong>
              {!available.length && (
                <a
                  className="block underline"
                  href={getBasePath() + "/inbounds"}
                >
                  {fa ? "ساخت اینباند" : "Create Inbound"}
                </a>
              )}
              {available.map((i) => (
                <label key={i.id} className="flex gap-2">
                  <Switch
                    checked={draft.inbound_ids.includes(i.id)}
                    onCheckedChange={(v) => toggle("inbound_ids", i.id, v)}
                  />
                  <bdi>
                    {i.tag} · {i.port}
                  </bdi>
                  {!i.is_enabled && (
                    <Badge tone="grey">{fa ? "غیرفعال" : "Disabled"}</Badge>
                  )}
                </label>
              ))}
            </div>
            <div className="space-y-3">
              <strong>
                {fa ? "نودها" : "Nodes"} · {draft.node_ids.length}
              </strong>
              {!fleet.writable && (
                <p>
                  {fa
                    ? "تخصیص نود نیاز به حالت مدیریت‌شده دارد."
                    : "Managed mode required for assignments."}
                </p>
              )}
              {fleet.remote.map((n) => {
                const owner = q.data?.find(
                  (c) => c.id !== draft.id && c.node_ids.includes(n.id),
                );
                return (
                  <label key={n.id} className="flex gap-2">
                    <Switch
                      disabled={!!owner || !fleet.writable}
                      checked={draft.node_ids.includes(n.id)}
                      onCheckedChange={(v) => toggle("node_ids", n.id, v)}
                    />
                    {n.name} {owner && <Badge tone="grey">{owner.name}</Badge>}
                  </label>
                );
              })}
            </div>
          </div>
          <p className="text-xs leading-6">
            {fa
              ? "با جدا کردن نود، آخرین اینباندهای آن حفظ می‌شوند و امکان ویرایش دستی برمی‌گردد."
              : "Detaching preserves current listeners and enables manual edits."}
          </p>
          <div className="flex gap-2">
            {changed.length ? (
              <ConfirmAction
                disabled={
                  busy || !draft.name.trim() || !draft.inbound_ids.length
                }
                label={fa ? "اعمال روی نودها" : "Apply to Nodes"}
                description={
                  (fa
                    ? "تخصیص‌های قبلی جایگزین می‌شوند و ممکن است اتصال قطع شود. "
                    : "This replaces current listener assignments and may disconnect users. ") +
                  fleet.remote
                    .filter((n) => changed.includes(n.id))
                    .map((n) => n.name)
                    .join(", ")
                }
                run={save}
              />
            ) : (
              <Button
                disabled={
                  busy || !draft.name.trim() || !draft.inbound_ids.length
                }
                onClick={() => void save()}
              >
                {fa ? "ذخیره" : "Save"}
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                set(null);
                fail(null);
              }}
            >
              {fa ? "انصراف" : "Cancel"}
            </Button>
          </div>
        </Card>
      )}
      {q.data?.map((c) => (
        <Card
          key={c.id}
          className="p-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="space-y-2">
            <h2 className="flex gap-2 font-semibold">
              <Cpu size={17} />
              {c.name}
            </h2>
            <p className="text-sm">
              {c.inbound_ids
                .map((id) => inputs.data?.find((i) => i.id === id)?.tag ?? "—")
                .join(" · ")}
            </p>
            <div className="flex gap-1">
              {c.node_ids.map((id) => (
                <Badge key={id} tone="blue">
                  {fleet.items.find((n) => n.id === id)?.name ?? "—"}
                </Badge>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={!!draft}
              onClick={() => edit(c)}
            >
              <Pencil size={14} />
              {fa ? "ویرایش" : "Edit"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!!draft}
              onClick={() =>
                edit({
                  ...c,
                  id: hostId(),
                  revision: 0,
                  node_ids: [],
                  name: c.name + " · Copy",
                })
              }
            >
              <Copy size={14} />
              {fa ? "تکثیر" : "Duplicate"}
            </Button>
            <ConfirmAction
              disabled={!!draft || !!c.node_ids.length}
              label={fa ? "حذف" : "Delete"}
              description={c.name}
              run={async () => {
                await apiFetch("/cores/" + c.id, { method: "DELETE" });
                await q.refetch();
              }}
            />
          </div>
        </Card>
      ))}
    </motion.div>
  );
}
