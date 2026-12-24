import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog } from "@base-ui/react/dialog";
import {
  Globe,
  Plus,
  Pencil,
  Copy,
  GripVertical,
  ChevronUp,
  ChevronDown,
  LayoutGrid,
  List,
  Search,
  X,
  ArrowUpDown,
} from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import {
  Badge,
  Button,
  Card,
  InlineAlert,
  Input,
} from "@/components/ui/primitives";
import { Switch } from "@/components/ui/switch";
import { AppSelect } from "@/components/ui/select";
import {
  apiFetch,
  proxyApi,
  opsApi,
  getBasePath,
  type InboundRecord,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import {
  createHost,
  hostId,
  hostQuery,
  standard,
  type Profile,
  type Host,
  type Catalog,
} from "@/lib/hosts";

const statuses = [
  ["active", "فعال", "Active"],
  ["on_hold", "در انتظار شروع", "On Hold"],
  ["limited", "پایان حجم", "Limited"],
  ["expired", "منقضی", "Expired"],
  ["disabled", "غیرفعال", "Disabled"],
];
const split = (v: string) =>
  Array.from(new Set(v.split(/[,،\s]+/).filter(Boolean)));
function Editor({
  initial,
  inbounds,
  close,
  save,
  busy,
  error,
}: {
  initial: Host;
  inbounds: InboundRecord[];
  close: () => void;
  save: (h: Host) => void;
  busy: boolean;
  error: string | null;
}) {
  const { locale } = useI18n();
  const fa = locale === "fa";
  const [host, set] = useState(initial);
  const p = host.profile;
  const patch = (part: Partial<Profile>) =>
    set({ ...host, profile: { ...p, ...part } });
  const ib = inbounds.find((i) => i.id === host.inbound_id);
  const [addresses, setAddresses] = useState(p.addresses.join(", "));
  const [sni, setSni] = useState(p.sni.join(", "));
  const [headers, setHeaders] = useState(p.http_hosts.join(", "));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save({
      ...host,
      profile: {
        ...p,
        remark: p.remark.trim(),
        addresses: split(addresses),
        sni: split(sni),
        http_hosts: split(headers),
      },
    });
  };
  const inherited = fa ? "از اینباند" : "Inherit";
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[100] bg-black/65" />
        <Dialog.Popup className="fixed z-[110] top-1/2 left-1/2 w-[min(94vw,42rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-[#242424] text-[#FDFDFD] border border-[#6E6E6E]/40 shadow-2xl">
          <motion.form
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            onSubmit={submit}
            className="flex flex-col max-h-[90dvh]"
          >
            <div className="flex justify-between items-center p-5 border-b border-[#6E6E6E]/30">
              <Dialog.Title className="font-semibold">
                {initial.profile.remark
                  ? fa
                    ? "ویرایش هاست"
                    : "Edit Host"
                  : fa
                    ? "هاست جدید"
                    : "New Host"}
              </Dialog.Title>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={close}
                disabled={busy}
                aria-label={fa ? "بستن" : "Close"}
              >
                <X size={18} />
              </Button>
            </div>
            <div className="overflow-y-auto space-y-4 p-5 text-sm">
              <Dialog.Description className="text-xs leading-6 text-[#FDFDFD]/70">
                {fa
                  ? "هر هاست یک گزینه در اشتراک است. از بین آدرس‌های یک هاست در هر بار تولید، یکی انتخاب می‌شود."
                  : "Each host publishes one entry. One of its addresses is chosen during generation."}
              </Dialog.Description>
              <div className="grid gap-3 sm:grid-cols-2">
                <label>
                  {fa ? "عنوان" : "Remark"}
                  <Input
                    required
                    autoFocus
                    value={p.remark}
                    onChange={(e) => patch({ remark: e.target.value })}
                    placeholder="Frankfurt · {USERNAME}"
                  />
                </label>
                <div>
                  {fa ? "اینباند" : "Inbound"}
                  <AppSelect
                    value={ib?.id ?? ""}
                    placeholder={fa ? "انتخاب اینباند" : "Choose Inbound"}
                    options={inbounds.map((i) => ({
                      value: i.id,
                      label:
                        i.tag +
                        " · " +
                        i.protocol.toUpperCase() +
                        " · " +
                        i.port,
                    }))}
                    onValueChange={(v) => set({ ...host, inbound_id: v })}
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
                <label>
                  {fa ? "آدرس‌ها با ویرگول" : "Addresses, comma separated"}
                  <Input
                    required
                    dir="ltr"
                    className="font-mono"
                    value={addresses}
                    onChange={(e) => setAddresses(e.target.value)}
                    placeholder="edge.example.com, 192.0.2.1"
                  />
                </label>
                <label>
                  {fa ? "پورت" : "Port"}
                  <Input
                    type="number"
                    dir="ltr"
                    min={1}
                    max={65535}
                    value={p.port ?? ""}
                    onChange={(e) =>
                      patch({
                        port: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder={String(ib?.port ?? "")}
                  />
                </label>
              </div>
              <label className="flex gap-3 items-center">
                <Switch
                  checked={!p.disabled}
                  onCheckedChange={(v) => patch({ disabled: !v })}
                />
                {fa ? "انتشار در اشتراک" : "Publish in subscriptions"}
              </label>
              {initial.legacy_node_id && (
                <label className="flex gap-3 items-center text-[#F08700]">
                  <Switch
                    checked={!!host.legacy_node_id}
                    onCheckedChange={(v) =>
                      set({
                        ...host,
                        legacy_node_id: v ? initial.legacy_node_id : null,
                      })
                    }
                  />
                  {fa
                    ? "محدود به نود قبلی؛ با خاموش کردن، برای همهٔ نودهای مجاز منتشر می‌شود."
                    : "Restrict to the original node. Turning this off publishes across eligible nodes."}
                </label>
              )}
              <details className="rounded-xl bg-[#161616] p-4">
                <summary className="cursor-pointer font-medium">
                  {fa ? "وضعیت کاربران" : "User Status"} ·{" "}
                  {p.statuses.length || (fa ? "همه" : "All")}
                </summary>
                <div className="grid sm:grid-cols-2 gap-3 pt-4">
                  {statuses.map(([id, faName, en]) => (
                    <label key={id} className="flex gap-2">
                      <Switch
                        size="sm"
                        checked={p.statuses.includes(id)}
                        onCheckedChange={(v) =>
                          patch({
                            statuses: v
                              ? [...p.statuses, id]
                              : p.statuses.filter((s) => s !== id),
                          })
                        }
                      />
                      {fa ? faName : en}
                    </label>
                  ))}
                </div>
                <p className="mt-3 text-xs">
                  {fa
                    ? "این فیلتر محدودیت حجم یا انقضای اشتراک را تغییر نمی‌دهد."
                    : "Account expiry and quota restrictions still apply."}
                </p>
              </details>
              <details className="rounded-xl bg-[#161616] p-4">
                <summary className="cursor-pointer font-medium">
                  {fa ? "امنیت و انتقال" : "Security & Transport"}
                </summary>
                <div className="grid sm:grid-cols-2 gap-3 pt-4">
                  <div>
                    Security
                    <AppSelect
                      value={p.security || "inherit"}
                      options={[
                        { value: "inherit", label: inherited },
                        { value: "tls", label: "TLS" },
                        { value: "none", label: fa ? "بدون TLS" : "None" },
                      ]}
                      onValueChange={(v) =>
                        patch({ security: v === "inherit" ? "" : v })
                      }
                    />
                  </div>
                  <label>
                    Fingerprint
                    <Input
                      dir="ltr"
                      value={p.fingerprint}
                      onChange={(e) => patch({ fingerprint: e.target.value })}
                      placeholder={inherited}
                    />
                  </label>
                  <label>
                    SNI
                    <Input
                      dir="ltr"
                      value={sni}
                      onChange={(e) => setSni(e.target.value)}
                      placeholder={inherited}
                    />
                  </label>
                  <label>
                    HTTP Host
                    <Input
                      dir="ltr"
                      disabled={p.use_sni_as_host}
                      value={headers}
                      onChange={(e) => setHeaders(e.target.value)}
                      placeholder={inherited}
                    />
                  </label>
                  <label>
                    Path
                    <Input
                      dir="ltr"
                      value={p.path}
                      onChange={(e) => patch({ path: e.target.value })}
                      placeholder="/"
                    />
                  </label>
                  <label>
                    gRPC Service Name
                    <Input
                      dir="ltr"
                      value={p.service_name}
                      onChange={(e) => patch({ service_name: e.target.value })}
                      placeholder={inherited}
                    />
                  </label>
                  <label className="flex gap-2 items-center">
                    <Switch
                      checked={p.use_sni_as_host}
                      onCheckedChange={(v) => patch({ use_sni_as_host: v })}
                    />
                    SNI → Host
                  </label>
                  <div>
                    ALPN
                    <div className="flex gap-1">
                      {["h2", "h3", "http/1.1"].map((v) => (
                        <Button
                          type="button"
                          key={v}
                          size="sm"
                          variant={p.alpn.includes(v) ? "primary" : "secondary"}
                          onClick={() =>
                            patch({
                              alpn: p.alpn.includes(v)
                                ? p.alpn.filter((a) => a !== v)
                                : [...p.alpn, v],
                            })
                          }
                        >
                          {v}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
              </details>
              <div className="rounded-xl border border-[#6E6E6E]/35 p-3 break-all text-xs leading-6">
                <strong>
                  {fa ? "پیش‌نمایش مقصد" : "Destination Preview"} ·{" "}
                  {ib?.protocol.toUpperCase()}
                </strong>
                {split(addresses).map((a) => (
                  <div key={a} dir="ltr" className="font-mono">
                    {a.includes(":") ? "[" + a + "]" : a}:{p.port ?? ib?.port}
                    {p.path}
                  </div>
                ))}
              </div>
            </div>
            <InlineAlert message={error} />
            <div className="flex gap-2 p-4 border-t border-[#6E6E6E]/30">
              <Button
                disabled={
                  busy || !ib || !p.remark.trim() || !split(addresses).length
                }
              >
                {fa ? "ذخیره هاست" : "Save Host"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={close}
              >
                {fa ? "انصراف" : "Cancel"}
              </Button>
            </div>
          </motion.form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function HostsPage() {
  const { locale } = useI18n();
  const fa = locale === "fa";
  const cache = useQueryClient();
  const catalog = useQuery(hostQuery);
  const ibs = useQuery({
    queryKey: ["inbounds"],
    queryFn: proxyApi.listInbounds,
  });
  const nodes = useQuery({ queryKey: ["nodes"], queryFn: opsApi.listNodes });
  const hosts = catalog.data?.hosts ?? [];
  const available = (ibs.data ?? []).filter(standard);
  const [search, query] = useState("");
  const [filter, setFilter] = useState(
    () => new URLSearchParams(location.search).get("inbound") || "all",
  );
  const [status, setStatus] = useState("all");
  const [security, setSecurity] = useState("all");
  const [user, setUser] = useState("all");
  const [cards, layout] = useState(
    () => localStorage.getItem("host-view") === "cards",
  );
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ host: Host; source: Catalog } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [selected, select] = useState<string[]>([]);
  const [drag, dragging] = useState<string | null>(null);
  const inbound = (h: Host) => available.find((i) => i.id === h.inbound_id);
  const filtered = hosts.filter((h) => {
    const p = h.profile;
    return (
      (filter === "all" || filter === h.inbound_id) &&
      (status === "all" ||
        (status === "missing"
          ? !inbound(h)
          : status === (p.disabled ? "off" : "on"))) &&
      (security === "all" || (p.security || "inherit") === security) &&
      (user === "all" || !p.statuses.length || p.statuses.includes(user)) &&
      [p.remark, ...p.addresses, ...p.sni, ...p.http_hosts, inbound(h)?.tag]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    );
  });
  const sortable = filtered.length === hosts.length && !busy;
  const chosen = filtered.filter((h) => selected.includes(h.id));
  const save = async (next: Host[], source = catalog.data) => {
    if (!source || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<Catalog>("/hosts", {
        method: "PUT",
        body: JSON.stringify({ ...source, hosts: next }),
      });
      cache.setQueryData(hostQuery.queryKey, result);
      setDraft(null);
      select([]);
      toast.success(fa ? "تغییرات ذخیره شد" : "Changes saved");
    } catch (err) {
      setError(String(err));
      await catalog.refetch();
    } finally {
      setBusy(false);
    }
  };
  const start = (h: Host) => {
    if (catalog.data) {
      setError(null);
      setDraft({ host: h, source: catalog.data });
    }
  };
  const move = (id: string, to: number) => {
    const next = [...hosts];
    const from = hosts.findIndex((h) => h.id === id);
    if (!sortable || from < 0 || to < 0 || to >= hosts.length || from === to)
      return;
    next.splice(to, 0, ...next.splice(from, 1));
    void save(next);
  };
  const toggle = (group: Host[], disabled: boolean) =>
    void save(
      hosts.map((h) =>
        group.includes(h) ? { ...h, profile: { ...h.profile, disabled } } : h,
      ),
    );
  const remove = (group: Host[]) => (
    <ConfirmAction
      disabled={busy}
      label={fa ? "حذف" : "Delete"}
      description={
        group.map((h) => h.profile.remark).join(" · ") +
        (fa
          ? " — حذف آخرین هاست، آدرس پیش‌فرض اینباند را برمی‌گرداند. برای توقف انتشار، هاست را غیرفعال کنید."
          : " — Removing the last host restores the default address. Disable to stop publishing.")
      }
      run={() => save(hosts.filter((h) => !group.includes(h)))}
    />
  );
  const issue = catalog.error || ibs.error;
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-5"
    >
      <header className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-semibold">
            {fa ? "هاست‌های اشتراک" : "Subscription Hosts"}
          </h1>
          <p className="text-sm mt-1 text-[#FDFDFD]/70">
            {fa
              ? "ترتیب و آدرس کانفیگ‌های نمایش‌داده‌شده به کاربران"
              : "Manage which endpoints appear in subscriptions and in what order."}
          </p>
        </div>
        <Button
          disabled={busy || !available.length || !catalog.data}
          onClick={() =>
            start(createHost(filter === "all" ? available[0]?.id : filter))
          }
        >
          <Plus size={16} />
          {fa ? "افزودن هاست" : "Add Host"}
        </Button>
      </header>
      {!draft && (
        <InlineAlert
          message={error ?? issue?.message ?? null}
          onDismiss={() => {
            setError(null);
            void catalog.refetch();
            void ibs.refetch();
          }}
        />
      )}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap gap-3 items-center">
          <label className="relative flex-1 min-w-44">
            <Search size={16} className="absolute start-3 top-3" />
            <Input
              className="ps-10"
              value={search}
              onChange={(e) => query(e.target.value)}
              placeholder={
                fa ? "نام، آدرس، تگ یا SNI" : "Name, address, tag or SNI"
              }
            />
          </label>
          <div className="flex items-center gap-1">
            <span className="font-mono text-xs me-2">
              {filtered.length} / {hosts.length}
            </span>
            <Button
              size="icon"
              variant="ghost"
              title={fa ? "تغییر نما" : "Change View"}
              onClick={() => {
                localStorage.setItem("host-view", cards ? "list" : "cards");
                layout(!cards);
              }}
            >
              {cards ? <List size={18} /> : <LayoutGrid size={18} />}
            </Button>
          </div>
        </div>
        <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
          <AppSelect
            value={filter}
            onValueChange={setFilter}
            options={[
              { value: "all", label: fa ? "همه اینباندها" : "All Inbounds" },
              ...available.map((i) => ({ value: i.id, label: i.tag })),
            ]}
          />
          <AppSelect
            value={status}
            onValueChange={setStatus}
            options={[
              { value: "all", label: fa ? "همه هاست‌ها" : "All Hosts" },
              { value: "on", label: fa ? "فعال" : "Enabled" },
              { value: "off", label: fa ? "غیرفعال" : "Disabled" },
              {
                value: "missing",
                label: fa ? "بدون اینباند معتبر" : "Missing Inbound",
              },
            ]}
          />
          <AppSelect
            value={security}
            onValueChange={setSecurity}
            options={[
              {
                value: "all",
                label: fa ? "همه تنظیمات امنیتی" : "All Security",
              },
              { value: "inherit", label: fa ? "از اینباند" : "Inherited" },
              { value: "tls", label: "TLS" },
              { value: "none", label: fa ? "بدون TLS" : "None" },
            ]}
          />
          <AppSelect
            value={user}
            onValueChange={setUser}
            options={[
              { value: "all", label: fa ? "همه کاربران" : "All Users" },
              ...statuses.map(([value, f, e]) => ({
                value,
                label: fa ? f : e,
              })),
            ]}
          />
        </div>
      </Card>
      {!!filtered.length && (
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2">
            <Switch
              size="sm"
              checked={chosen.length === filtered.length}
              onCheckedChange={(v) =>
                select(v ? filtered.map((h) => h.id) : [])
              }
            />
            {fa ? "انتخاب همه" : "Select All"} ({chosen.length})
          </label>
          {chosen.length ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => toggle(chosen, false)}
              >
                {fa ? "فعال‌سازی" : "Enable"}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => toggle(chosen, true)}
              >
                {fa ? "غیرفعال‌سازی" : "Disable"}
              </Button>
              {remove(chosen)}
            </>
          ) : (
            <span className="flex items-center gap-1 text-[#FDFDFD]/70">
              <ArrowUpDown size={14} />
              {sortable
                ? fa
                  ? "برای تغییر ترتیب، ردیف را بکشید یا از فلش‌ها استفاده کنید."
                  : "Drag or use arrows to reorder."
                : fa
                  ? "برای مرتب‌سازی فیلترها را بردارید."
                  : "Clear filters to reorder."}
            </span>
          )}
        </div>
      )}
      <div
        className={
          cards ? "grid gap-3 md:grid-cols-2 xl:grid-cols-3" : "space-y-2"
        }
      >
        {filtered.map((h, index) => {
          const p = h.profile;
          const ib = inbound(h);
          const selectedNow = selected.includes(h.id);
          return (
            <motion.div
              layout="position"
              key={h.id}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (drag) move(drag, index);
                dragging(null);
              }}
            >
              <Card
                className={
                  "p-4 h-full flex gap-4 " +
                  (cards
                    ? "flex-col"
                    : "flex-col xl:flex-row xl:items-center ") +
                  (selectedNow ? " ring-1 ring-[#007BB5]" : "")
                }
              >
                <div className="flex gap-3 items-center min-w-0 flex-1">
                  <div
                    draggable={sortable}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", h.id);
                      dragging(h.id);
                    }}
                    onDragEnd={() => dragging(null)}
                    className={sortable ? "cursor-grab" : "opacity-30"}
                  >
                    <GripVertical size={17} />
                  </div>
                  <Switch
                    size="sm"
                    aria-label={p.remark}
                    checked={selectedNow}
                    onCheckedChange={(v) =>
                      select(
                        v
                          ? [...selected, h.id]
                          : selected.filter((id) => id !== h.id),
                      )
                    }
                  />
                  <div className="min-w-0">
                    <strong className="block text-sm break-words">
                      {p.remark}
                    </strong>
                    <div className="flex flex-wrap gap-2 mt-1 text-xs">
                      <bdi>
                        {ib?.tag ??
                          (fa ? "اینباند نامعتبر" : "Missing Inbound")}
                      </bdi>
                      {ib && (
                        <Badge tone="grey">{ib.protocol.toUpperCase()}</Badge>
                      )}
                      {h.legacy_node_id && (
                        <Badge tone="orange">
                          {nodes.data?.find((n) => n.id === h.legacy_node_id)
                            ?.name ?? (fa ? "نود حذف شده" : "Missing Node")}
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex-1 min-w-0 text-xs">
                  <div dir="ltr" className="font-mono break-all">
                    {p.addresses.join(", ")}
                  </div>
                  <div className="mt-1 flex gap-2 text-[#FDFDFD]/70">
                    <span>
                      {fa ? "پورت" : "Port"} {p.port ?? ib?.port ?? "—"}
                    </span>
                    <span>
                      {p.security.toUpperCase() ||
                        (fa ? "امنیت اینباند" : "Inherited")}
                    </span>
                    {(!ib?.is_enabled || p.disabled) && (
                      <Badge tone="orange">{fa ? "غیرفعال" : "Inactive"}</Badge>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1 items-center">
                  <Switch
                    aria-label={fa ? "انتشار" : "Publish"}
                    disabled={busy || !ib}
                    checked={!p.disabled}
                    onCheckedChange={(v) => toggle([h], !v)}
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={!sortable || !index}
                    title={fa ? "بالاتر" : "Move Up"}
                    onClick={() => move(h.id, index - 1)}
                  >
                    <ChevronUp size={16} />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={!sortable || index === hosts.length - 1}
                    title={fa ? "پایین‌تر" : "Move Down"}
                    onClick={() => move(h.id, index + 1)}
                  >
                    <ChevronDown size={16} />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={busy}
                    title={fa ? "تکثیر" : "Duplicate"}
                    onClick={() =>
                      start({
                        ...h,
                        id: hostId(),
                        legacy_node_id: null,
                        profile: {
                          ...p,
                          disabled: true,
                          remark: p.remark + (fa ? " · کپی" : " · Copy"),
                        },
                      })
                    }
                  >
                    <Copy size={15} />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => start(h)}
                  >
                    <Pencil size={14} />
                    {fa ? "ویرایش" : "Edit"}
                  </Button>
                  {remove([h])}
                </div>
              </Card>
            </motion.div>
          );
        })}
      </div>
      {!filtered.length && !issue && (
        <Card className="p-8 flex flex-col gap-3 items-center text-center">
          <Globe size={30} className="text-[#007BB5]" />
          <strong>
            {catalog.isPending || ibs.isPending
              ? fa
                ? "در حال دریافت…"
                : "Loading…"
              : hosts.length
                ? fa
                  ? "نتیجه‌ای پیدا نشد"
                  : "No results"
                : fa
                  ? "هنوز هاستی نساخته‌اید"
                  : "No hosts yet"}
          </strong>
          <p className="text-sm leading-6 max-w-lg">
            {fa
              ? "هاست‌های جدید از اینباند تنظیمات می‌گیرند. برای Worker و Split-IP از ویرایشگر اینباند استفاده کنید."
              : "Hosts inherit inbound settings. Configure Worker and Split-IP in the inbound editor."}
          </p>
          <a className="underline" href={getBasePath() + "/inbounds"}>
            {fa ? "مدیریت اینباندها" : "Manage Inbounds"}
          </a>
        </Card>
      )}
      {draft && (
        <Editor
          initial={draft.host}
          inbounds={available}
          busy={busy}
          error={error}
          close={() => {
            setDraft(null);
            setError(null);
          }}
          save={(h) => {
            const list = draft.source.hosts;
            void save(
              list.some((old) => old.id === h.id)
                ? list.map((old) => (old.id === h.id ? h : old))
                : [...list, h],
              draft.source,
            );
          }}
        />
      )}
    </motion.div>
  );
}
