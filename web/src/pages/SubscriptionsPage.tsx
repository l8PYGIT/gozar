import { ClientTemplates, templateQuery } from "@/components/client-templates";
import { SubscriptionActivity } from "@/components/subscription-activity";
import { AppSelect } from "@/components/ui/select";
import { ConfirmAction } from "@/components/confirm-action";
import { useI18n } from "@/lib/i18n";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Link2, Plus, QrCode } from "lucide-react";
import { motion } from "motion/react";
import { QRCodeSVG } from "qrcode.react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Drawer } from "vaul";
import { CopyableField } from "@/components/ui/origin-inputs";
import {
  Badge,
  Button,
  Card,
  InlineAlert,
  Input,
} from "@/components/ui/primitives";
import {
  api,
  proxyApi,
  publicPortalUrl,
  type SubscriptionProfile,
} from "@/lib/api";
import { STAGGER_CONTAINER, STAGGER_ITEM } from "@/lib/motion";
import { formatBytes } from "@/lib/utils";

export function SubscriptionsPage() {
  const { t, locale } = useI18n();
  const { data: subs, refetch } = useQuery({
    queryKey: ["subscriptions"],
    queryFn: proxyApi.listSubscriptions,
  });

  const auth = useQuery({ queryKey: ["auth-status"], queryFn: api.authStatus });
  const perms = useQuery({
    queryKey: ["auth-permissions"],
    queryFn: api.myPermissions,
    enabled: Boolean(auth.data?.authenticated),
  });
  const canTemplates =
    auth.data?.admin?.role === "super_admin" ||
    perms.data?.permissions?.templates === "read" ||
    perms.data?.permissions?.templates === "write";
  const templates = useQuery({
    ...templateQuery,
    enabled: canTemplates,
  });
  const [search, query] = useState("");
  const [format, choose] = useState("auto");
  const [username, setUsername] = useState("");
  const [limitGb, setLimitGb] = useState("100");
  const [expireDays, setExpireDays] = useState("30");
  const [ipLimit, setIpLimit] = useState("2");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [listRef] = useAutoAnimate();

  const [selectedSub, setSelectedSub] = useState<SubscriptionProfile | null>(
    null,
  );
  const links = useQuery({
    queryKey: ["subscription-uris", selectedSub?.id],
    enabled: !!selectedSub,
    queryFn: () => proxyApi.subscriptionUris(selectedSub!.sub_token),
    gcTime: 0,
  });
  const selectedUris = links.data ?? [];
  const subUrl =
    window.location.origin +
    "/sub/" +
    (selectedSub?.sub_token ?? "") +
    (format === "auto" ? "" : "?format=" + format);
  const filtered = (subs ?? []).filter((s) =>
    s.username.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await proxyApi.createSubscription({
        username,
        email: null,
        traffic_limit_gb: Number(limitGb) || 0,
        expire_days: Number(expireDays) || null,
        ip_limit: Number(ipLimit) || 0,
      });
      setUsername("");
      toast.success(t("Subscription profile created"));
      void refetch();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t("Failed to create subscription");
      setErrorMsg(msg);
      toast.error(msg);
    }
  };

  const openShareDrawer = (sub: SubscriptionProfile) => {
    choose("auto");
    setSelectedSub(sub);
  };
  return (
    <motion.div
      variants={STAGGER_CONTAINER}
      initial="hidden"
      animate="show"
      className="space-y-5"
    >
      <motion.div variants={STAGGER_ITEM}>
        <h1 className="text-xl font-semibold tracking-tight text-[#FDFDFD]">
          {t("subs.title")}
        </h1>
        <p className="text-xs text-[#6E6E6E]">{t("subs.subtitle")}</p>
      </motion.div>

      <InlineAlert message={errorMsg} onDismiss={() => setErrorMsg(null)} />
      {canTemplates &&
        (templates.data ? (
          <ClientTemplates
            fa={locale === "fa"}
            rows={templates.data}
            refresh={templates.refetch}
          />
        ) : (
          <InlineAlert message={templates.error?.message ?? null} />
        ))}

      <motion.div
        variants={STAGGER_ITEM}
        className="grid grid-cols-1 lg:grid-cols-12 gap-4"
      >
        <Card className="lg:col-span-5 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Plus className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
            {t("Create Subscription Profile")}
          </div>
          <form onSubmit={handleCreate} className="space-y-3">
            <p className="text-xs">
              {locale === "fa"
                ? "ساخت سریع روی هستهٔ محلی با ورودی‌های عمومی. برای انتخاب نود و ورودی اختصاصی، از کلاینت‌ها استفاده کنید."
                : "Quick creation uses public local inbounds. For specific nodes and listeners, use Clients."}
            </p>
            <div className="space-y-1.5">
              <label className="text-xs text-[#FDFDFD]/75">
                {t("Username")}
              </label>
              <Input
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="client-01"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              <div className="space-y-1.5">
                <label className="text-xs text-[#6E6E6E]">
                  {t("Quota (GB)")}
                </label>
                <Input
                  value={limitGb}
                  onChange={(e) => setLimitGb(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-[#6E6E6E]">{t("Days")}</label>
                <Input
                  value={expireDays}
                  onChange={(e) => setExpireDays(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-[#6E6E6E]">
                  {t("IP Limit")}
                </label>
                <Input
                  value={ipLimit}
                  onChange={(e) => setIpLimit(e.target.value)}
                  className="font-mono"
                />
              </div>
            </div>
            <Button type="submit" className="w-full">
              {t("Generate subscription")}
            </Button>
          </form>
        </Card>

        <Card className="lg:col-span-7 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Link2 className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
            {t("Active Subscriptions")}
          </div>
          <Input
            value={search}
            onChange={(e) => query(e.target.value)}
            placeholder={locale === "fa" ? "جست‌وجوی کاربر" : "Search username"}
          />
          <div ref={listRef} className="space-y-2.5">
            {(subs ?? []).length === 0 ? (
              <div className="text-xs text-[#6E6E6E]">
                {t(
                  "No subscriptions yet. Create one to generate live share URIs, QR codes, and a public user portal.",
                )}
              </div>
            ) : (
              filtered.map((sub) => (
                <div
                  key={sub.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#6E6E6E]/25 bg-[#161616] px-4 py-3 hover-lift"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[#FDFDFD]">
                        {sub.username}
                      </span>
                      <Badge tone={sub.status === "active" ? "blue" : "orange"}>
                        {t("status." + sub.status)}
                      </Badge>
                    </div>
                    <div className="text-xs font-mono text-[#6E6E6E]">
                      {formatBytes(sub.traffic_used_bytes)} /{" "}
                      {sub.traffic_limit_bytes > 0
                        ? formatBytes(sub.traffic_limit_bytes)
                        : "Unlimited"}
                      {sub.expire_at
                        ? ` · exp ${new Date(sub.expire_at).toLocaleDateString()}`
                        : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openShareDrawer(sub)}
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      {t("Share & QR")}
                    </Button>
                    <a
                      href={publicPortalUrl(sub.sub_token)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#6E6E6E]/35 text-[#FDFDFD]/80 hover:border-[#007BB5] hover:text-[#FDFDFD]"
                      title={t("Open public user portal")}
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <ConfirmAction
                      label={
                        locale === "fa" ? "حذف اشتراک" : "Delete subscription"
                      }
                      description={
                        sub.username +
                        " · " +
                        (locale === "fa"
                          ? "حساب کاربر و دسترسی او حذف می‌شود."
                          : "This deletes the client account and its access.")
                      }
                      run={async () => {
                        await proxyApi.deleteSubscription(sub.id);
                        await refetch();
                      }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </motion.div>

      <Drawer.Root
        open={Boolean(selectedSub)}
        onOpenChange={(open) => {
          if (!open) setSelectedSub(null);
        }}
        direction="right"
      >
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-[#161616]/80 backdrop-blur-sm z-40" />
          <Drawer.Content className="fixed top-0 bottom-0 end-0 w-full max-w-md bg-[#242424] border-s border-[#6E6E6E]/35 p-6 z-50 flex flex-col gap-4 overflow-y-auto overflow-x-hidden text-[#FDFDFD] box-border">
            <Drawer.Title className="text-base font-semibold">
              {locale === "fa" ? "اشتراک و دستگاه‌ها" : "Share & Devices"} ·{" "}
              {selectedSub?.username}
            </Drawer.Title>
            {selectedSub && (
              <>
                <AppSelect
                  value={format}
                  onValueChange={choose}
                  options={[
                    ...(templates.data ?? []).map((t) => ({
                      value: "profile-" + t.id,
                      label: t.name + " · " + t.format,
                    })),
                    {
                      value: "auto",
                      label:
                        locale === "fa"
                          ? "تشخیص خودکار کلاینت"
                          : "Detect Client",
                    },
                    ...[
                      "raw",
                      "base64",
                      "clash",
                      "singbox",
                      "zurvan",
                      "xray",
                    ].map((value) => ({
                      value,
                      label:
                        value === "xray"
                          ? "Xray · Split-IP"
                          : value.toUpperCase(),
                    })),
                  ]}
                />
                <div className="flex justify-center rounded-xl bg-[#FDFDFD] p-4">
                  <QRCodeSVG
                    value={subUrl}
                    size={180}
                    bgColor="#FDFDFD"
                    fgColor="#1D1D1D"
                  />
                </div>
                <CopyableField
                  label={locale === "fa" ? "لینک اشتراک" : "Subscription URL"}
                  value={subUrl}
                />
                <CopyableField
                  label="Public User Portal"
                  value={publicPortalUrl(selectedSub.sub_token)}
                />
                {auth.data?.admin?.role === "super_admin" && (
                  <SubscriptionActivity
                    key={selectedSub.id}
                    id={selectedSub.id}
                    fa={locale === "fa"}
                  />
                )}
                <InlineAlert message={links.error?.message ?? null} />
                <div className="space-y-2 pt-2 border-t border-[#6E6E6E]/25">
                  <div className="text-xs font-medium text-[#6E6E6E]">
                    {t("Individual Inbound Share URIs")}
                  </div>
                  {selectedUris.length === 0 ? (
                    <div className="text-xs text-[#6E6E6E]">
                      {links.isPending
                        ? "…"
                        : locale === "fa"
                          ? "مسیر قابل انتشار برای این کاربر وجود ندارد."
                          : "No eligible routes for this user."}
                    </div>
                  ) : (
                    selectedUris.map((item, index) => (
                      <CopyableField
                        key={item.tag + index}
                        label={`${item.tag} (${item.protocol})`}
                        value={item.uri}
                      />
                    ))
                  )}
                </div>
              </>
            )}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </motion.div>
  );
}
