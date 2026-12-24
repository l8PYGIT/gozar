import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, apiFetch, opsApi, type AdminView } from "@/lib/api";
import { hostId } from "@/lib/hosts";
import { useI18n } from "@/lib/i18n";
import { Card, Button, Input, InlineAlert } from "./ui/primitives";
import { Switch } from "./ui/switch";
import { AppSelect } from "./ui/select";
import { ConfirmAction } from "./confirm-action";

type Profile = {
  id: string;
  name: string;
  permissions: Record<string, string>;
  admins: string[];
};
export function OperatorAccess({ admins }: { admins: AdminView[] }) {
  const fa = useI18n().locale === "fa";
  const q = useQuery({
    queryKey: ["access-profiles"],
    queryFn: () => apiFetch<Profile[]>("/access-profiles"),
  });
  const [draft, set] = useState<Profile | null>(null);
  const [busy, wait] = useState(false);
  const sections = [
    ["clients", "کاربران و اشتراک", "Clients"],
    ["fleet", "نودها و اینباندها", "Fleet"],
    ["core", "هسته و مسیریابی", "Core"],
    ["monitoring", "آمار و گزارش", "Monitoring"],
    ["system", "سایر مسیرهای مدیریت", "Other Admin APIs"],
  ];
  const save = async () => {
    if (!draft || busy) return;
    wait(true);
    try {
      await apiFetch("/access-profiles", {
        method: "PUT",
        body: JSON.stringify(draft),
      });
      set(null);
      await q.refetch();
      toast.success(fa ? "ذخیره شد" : "Saved");
    } catch (e) {
      toast.error(String(e));
    } finally {
      wait(false);
    }
  };
  return (
    <Card className="space-y-4 p-5 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">
          {fa ? "پروفایل دسترسی مدیران" : "Operator Permissions"}
        </h2>
        <Button
          size="sm"
          disabled={!!draft}
          onClick={() =>
            set({ id: hostId(), name: "", permissions: {}, admins: [] })
          }
        >
          {fa ? "نقش جدید" : "New Role"}
        </Button>
      </div>
      <p className="text-xs leading-6">
        {fa
          ? "پروفایل فقط اختیارات نقش پایه را محدود می‌کند. با جدا کردن حساب از پروفایل، همهٔ مجوزهای نقش پایه برمی‌گردد."
          : "Profiles restrict the base role. Detaching restores all base permissions."}
      </p>
      <InlineAlert message={q.error?.message ?? null} />
      {(q.data ?? []).map((p) => (
        <div key={p.id} className="flex items-center flex-wrap gap-2">
          <strong>
            {p.name} · {p.admins.length}
          </strong>
          <Button
            size="sm"
            className="ms-auto"
            disabled={!!draft}
            variant="secondary"
            onClick={() => set(p)}
          >
            {fa ? "ویرایش" : "Edit"}
          </Button>
          <ConfirmAction
            label={fa ? "حذف" : "Delete"}
            description={p.name}
            disabled={!!draft || !!p.admins.length}
            run={async () => {
              await apiFetch("/access-profiles/" + p.id, { method: "DELETE" });
              await q.refetch();
            }}
          />
        </div>
      ))}
      {draft && (
        <div className="space-y-4">
          <Input
            placeholder={fa ? "نام نقش" : "Role Name"}
            value={draft.name}
            onChange={(e) => set({ ...draft, name: e.target.value })}
          />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sections.map(([key, f, e]) => (
              <div key={key}>
                {fa ? f : e}
                <AppSelect
                  value={draft.permissions[key] ?? "none"}
                  onValueChange={(v) =>
                    set({
                      ...draft,
                      permissions: { ...draft.permissions, [key]: v },
                    })
                  }
                  options={[
                    { value: "none", label: fa ? "بدون دسترسی" : "None" },
                    { value: "read", label: fa ? "فقط مشاهده" : "Read" },
                    {
                      value: "write",
                      label: fa ? "مشاهده و تغییر" : "Read & Write",
                    },
                  ]}
                />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-4">
            {admins
              .filter((a) => a.role !== "super_admin")
              .map((a) => (
                <label key={a.id} className="flex gap-2">
                  <Switch
                    checked={draft.admins.includes(a.id)}
                    disabled={q.data?.some(
                      (p) => p.id !== draft.id && p.admins.includes(a.id),
                    )}
                    onCheckedChange={(v) =>
                      set({
                        ...draft,
                        admins: v
                          ? [...draft.admins, a.id]
                          : draft.admins.filter((id) => id !== a.id),
                      })
                    }
                  />
                  {a.username}
                </label>
              ))}
          </div>
          <div className="flex gap-2">
            <Button
              disabled={!draft.name.trim() || busy}
              onClick={() => void save()}
            >
              {fa ? "ذخیره" : "Save"}
            </Button>
            <Button disabled={busy} variant="ghost" onClick={() => set(null)}>
              {fa ? "انصراف" : "Cancel"}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

export function ManageClients({ ids, fa }: { ids: string[]; fa: boolean }) {
  const cache = useQueryClient();
  const admins = useQuery({ queryKey: ["admins"], queryFn: api.listAdmins });
  const plans = useQuery({
    queryKey: ["presets"],
    queryFn: opsApi.listPresets,
  });
  const queued = useQuery({
    queryKey: ["next-plans"],
    queryFn: () => apiFetch<Record<string, string>>("/next-plans"),
  });
  const [owner, setOwner] = useState("");
  const [preset, setPreset] = useState("");
  const assign = async (change: {
    owner?: string;
    preset?: string | null;
    now?: boolean;
  }) => {
    await apiFetch("/next-plans", {
      method: "PUT",
      body: JSON.stringify({ ids, ...change }),
    });
    await Promise.all([
      queued.refetch(),
      cache.invalidateQueries({ queryKey: ["users"] }),
    ]);
    toast.success(fa ? "تغییرات ثبت شد" : "Updated");
  };
  return (
    <div className="w-full space-y-3">
      <InlineAlert
        message={
          plans.error?.message ??
          queued.error?.message ??
          admins.error?.message ??
          null
        }
      />
      {ids.length === 1 && queued.data?.[ids[0]] && (
        <div>
          {fa ? "پلن بعدی" : "Next Plan"} ·{" "}
          {plans.data?.find((p) => p.id === queued.data?.[ids[0]])?.name}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-wrap gap-1 items-center">
          <AppSelect
            value={preset}
            onValueChange={setPreset}
            placeholder={fa ? "پلن بعدی" : "Next Plan"}
            options={[
              {
                value: "clear",
                label: fa ? "لغو پلن بعدی" : "Clear Next Plan",
              },
              ...(plans.data ?? []).map((p) => ({
                value: p.id,
                label: p.name,
              })),
            ]}
          />
          <ConfirmAction
            disabled={!preset}
            label={fa ? "ثبت پلن" : "Queue"}
            description={
              String(ids.length) +
              (fa
                ? " کاربر · پلن بعدی در پایان حجم یا انقضا فعال می‌شود و مصرف دوره صفر می‌شود. برای حساب‌های نمایندگی یا سقف خام قابل‌استفاده نیست."
                : " clients · Activates on expiry or quota exhaustion and resets usage. No reseller or raw-cap accounts.")
            }
            run={() => assign({ preset: preset === "clear" ? null : preset })}
          />
          {preset && preset !== "clear" && (
            <ConfirmAction
              label={fa ? "اعمال اکنون" : "Apply now"}
              description={
                String(ids.length) +
                (fa
                  ? " کاربر · در چرخه بعدی حسابداری، حجم، انقضا، سقف IP و دوره جایگزین و مصرف صفر می‌شود. پلن قبلی در صف لغو می‌شود."
                  : " clients · Replace limits, expiry and reset cycle, clear usage and replace queued plans on the next accounting cycle.")
              }
              run={() => assign({ preset, now: true })}
            />
          )}
        </div>
        <div className="flex flex-wrap gap-1 items-center">
          <AppSelect
            value={owner}
            onValueChange={setOwner}
            placeholder={fa ? "مالک جدید" : "New Owner"}
            options={(admins.data ?? [])
              .filter((a) => a.is_active && a.role !== "read_only")
              .map((a) => ({ value: a.id, label: a.username }))}
          />
          <ConfirmAction
            disabled={!owner}
            label={fa ? "انتقال" : "Transfer"}
            description={
              (fa
                ? "انتقال مدیریت و دسترسی به اشتراک‌های انتخابی به "
                : "Transfer management and subscription access to ") +
              admins.data?.find((a) => a.id === owner)?.username +
              " · " +
              ids.length
            }
            run={() => assign({ owner })}
          />
        </div>
      </div>
    </div>
  );
}
