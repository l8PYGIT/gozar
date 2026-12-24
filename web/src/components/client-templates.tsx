import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { hostId } from "@/lib/hosts";
import { Card, Button, Input } from "./ui/primitives";
import { AppSelect } from "./ui/select";
import { Switch } from "./ui/switch";
import { ConfirmAction } from "./confirm-action";
import { toast } from "sonner";

type Template = {
  id: string;
  name: string;
  format: string;
  label: string;
  interval: number;
  shuffle: boolean;
  port: number;
};
export const templateQuery = {
  queryKey: ["client-templates"],
  queryFn: () => apiFetch<Template[]>("/client-templates"),
};
export function ClientTemplates({
  rows,
  fa,
  refresh,
}: {
  rows: Template[];
  fa: boolean;
  refresh: () => Promise<unknown>;
}) {
  const [edit, set] = useState<Template | null>(null);
  const save = async (next: Template[]) => {
    await apiFetch("/client-templates", {
      method: "PUT",
      body: JSON.stringify(next),
    });
    await refresh();
    set(null);
    toast.success(fa ? "قالب‌ها ذخیره شدند" : "Templates saved");
  };
  const existing = rows.some((t) => t.id === edit?.id);
  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center flex-wrap gap-3 justify-between">
        <h2 className="text-sm font-medium">
          {fa ? "قالب‌های خروجی کلاینت" : "Client templates"} · {rows.length}
        </h2>
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            set({
              id: hostId(),
              name: "",
              label: "{INDEX} · {NAME}",
              format: "singbox",
              interval: 12,
              shuffle: false,
              port: 0,
            })
          }
        >
          {fa ? "قالب جدید" : "New template"}
        </Button>
      </div>
      {rows.length > 0 && (
        <div className="flex gap-2 flex-wrap">
          {rows.map((t) => (
            <Button size="sm" key={t.id} variant="ghost" onClick={() => set(t)}>
              {t.name} · {t.format}
            </Button>
          ))}
        </div>
      )}
      {edit && (
        <div className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label>
              {fa ? "عنوان" : "Name"}
              <Input
                value={edit.name}
                onChange={(e) => set({ ...edit, name: e.target.value })}
              />
            </label>
            <div>
              {fa ? "فرمت" : "Format"}
              <AppSelect
                value={edit.format}
                onValueChange={(format) =>
                  set({
                    ...edit,
                    format,
                    port:
                      format === "clash"
                        ? 7890
                        : format === "zurvan"
                          ? 10808
                          : 0,
                  })
                }
                options={[
                  "singbox",
                  "clash",
                  "zurvan",
                  "base64",
                  "raw",
                  "xray",
                ].map((value) => ({
                  value,
                  label:
                    value === "xray" ? "Xray · Split-IP" : value.toUpperCase(),
                }))}
              />
            </div>
            <label>
              {fa ? "نام گزینه" : "Display label"}
              <Input
                dir="ltr"
                value={edit.label}
                onChange={(e) => set({ ...edit, label: e.target.value })}
              />
              <span dir="ltr">{"{NAME} · {INDEX} · {USERNAME}"}</span>
            </label>
            <label>
              {fa ? "به‌روزرسانی (ساعت)" : "Refresh (hours)"}
              <Input
                type="number"
                min={1}
                max={168}
                value={edit.interval}
                onChange={(e) =>
                  set({ ...edit, interval: Number(e.target.value) })
                }
              />
            </label>
            {["singbox", "clash", "zurvan"].includes(edit.format) && (
              <label>
                {fa ? "پورت محلی کلاینت" : "Local mixed port"}
                {edit.format === "singbox" &&
                  (fa ? " · صفر برای حذف" : " · 0 to omit")}
                <Input
                  type="number"
                  min={0}
                  max={65535}
                  value={edit.port}
                  onChange={(e) =>
                    set({ ...edit, port: Number(e.target.value) })
                  }
                />
              </label>
            )}
            <label className="flex gap-2 items-center">
              <Switch
                checked={edit.shuffle}
                onCheckedChange={(shuffle) => set({ ...edit, shuffle })}
              />
              {fa ? "ترتیب تصادفی" : "Shuffle"}
            </label>
          </div>
          <p>
            {fa
              ? "در پنجرهٔ اشتراک، قالب را برای ساخت لینک و QR انتخاب کنید."
              : "Choose a template when sharing to generate a link and QR code."}
          </p>
          <div className="flex gap-2 flex-wrap">
            <ConfirmAction
              disabled={
                !edit.name.trim() ||
                !edit.label.includes("{NAME}") ||
                edit.interval < 1 ||
                edit.interval > 168
              }
              label={fa ? "ذخیره" : "Save"}
              description={
                fa
                  ? "لینک‌های این قالب در دریافت بعدی به‌روز می‌شوند."
                  : "Links using this template will update at next fetch."
              }
              run={() =>
                save(
                  existing
                    ? rows.map((t) => (t.id === edit.id ? edit : t))
                    : [...rows, edit],
                )
              }
            />
            {existing && (
              <ConfirmAction
                label={fa ? "حذف" : "Delete"}
                description={
                  fa
                    ? "لینک‌های وابسته به این قالب از کار می‌افتند."
                    : "Existing links to this template will stop working."
                }
                run={() => save(rows.filter((t) => t.id !== edit.id))}
              />
            )}
            <Button variant="ghost" onClick={() => set(null)}>
              {fa ? "انصراف" : "Cancel"}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
