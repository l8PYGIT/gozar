import { useQuery } from "@tanstack/react-query";
import {
  Copy,
  FolderKanban,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { InboundEditorModal } from "@/components/inbounds/InboundEditorModal";
import { Badge, Button, Card, Input } from "@/components/ui/primitives";
import { Switch } from "@/components/ui/switch";
import { proxyApi, type InboundGroupRecord, type InboundRecord } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { EASE_OUT, STAGGER_CONTAINER, STAGGER_ITEM } from "@/lib/motion";
import { formatLabel } from "@/lib/utils";

function parseJsonObj(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(val >= 100 ? 0 : 1)} ${units[idx]}`;
}

export function InboundsPage() {
  const { data: inbounds, refetch } = useQuery({
    queryKey: ["inbounds"],
    queryFn: proxyApi.listInbounds,
  });

  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingInbound, setEditingInbound] = useState<InboundRecord | null>(null);
  const [applyBusy, setApplyBusy] = useState(false);
  const { t } = useI18n();
  const { data: groups, refetch: refetchGroups } = useQuery({
    queryKey: ["inbound-groups"],
    queryFn: proxyApi.listInboundGroups,
  });
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<InboundGroupRecord | null>(null);
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [groupInboundIds, setGroupInboundIds] = useState<Set<string>>(new Set());
  const [groupSaving, setGroupSaving] = useState(false);

  const openNewGroupModal = () => {
    setEditingGroup(null);
    setGroupName("");
    setGroupDesc("");
    setGroupInboundIds(new Set());
    setGroupModalOpen(true);
  };

  const openEditGroupModal = (g: InboundGroupRecord) => {
    setEditingGroup(g);
    setGroupName(g.name);
    setGroupDesc(g.description);
    setGroupInboundIds(new Set(g.inbound_ids));
    setGroupModalOpen(true);
  };

  const toggleGroupMember = (id: string) => {
    setGroupInboundIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    setGroupSaving(true);
    try {
      const payload = {
        name: groupName.trim(),
        description: groupDesc.trim(),
        inbound_ids: Array.from(groupInboundIds),
      };
      if (editingGroup) {
        await proxyApi.updateInboundGroup(editingGroup.id, payload);
        toast.success(payload.name);
      } else {
        await proxyApi.createInboundGroup(payload);
        toast.success(payload.name);
      }
      setGroupModalOpen(false);
      void refetchGroups();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Failed to save group"));
    } finally {
      setGroupSaving(false);
    }
  };

  const handleDeleteGroup = async (g: InboundGroupRecord) => {
    try {
      await proxyApi.deleteInboundGroup(g.id);
      toast.success(g.name);
      void refetchGroups();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Failed to delete group"));
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (inbounds ?? []).filter((ib) => {
      if (!q) return true;
      return (
        ib.tag.toLowerCase().includes(q) ||
        ib.remark.toLowerCase().includes(q) ||
        ib.protocol.toLowerCase().includes(q) ||
        String(ib.port).includes(q)
      );
    });
  }, [inbounds, search]);

  const enabledCount = (inbounds ?? []).filter((i) => i.is_enabled).length;

  const handleApplyAndReload = async () => {
    setApplyBusy(true);
    try {
      const synth = await proxyApi.synthesizeConfig();
      await proxyApi.reloadConfig(synth.config_toml, "Apply inbounds from panel");
      toast.success(t("thehole hot-reloaded with active inbounds"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Failed to apply config"));
    } finally {
      setApplyBusy(false);
    }
  };

  const handleToggleEnable = async (ib: InboundRecord) => {
    try {
      await proxyApi.updateInbound(ib.id, {
        tag: ib.tag,
        remark: ib.remark,
        protocol: ib.protocol,
        listen: ib.listen,
        port: ib.port,
        share_address_strategy: ib.share_address_strategy,
        share_host_override: ib.share_host_override,
        sub_sort_order: ib.sub_sort_order,
        traffic_limit_bytes: ib.traffic_limit_bytes,
        traffic_reset_strategy: ib.traffic_reset_strategy,
        expire_at: ib.expire_at,
        settings_json: ib.settings_json,
        tls_json: ib.tls_json,
        transport_json: ib.transport_json,
        sniff_enabled: ib.sniff_enabled,
        sniff_override_destination: ib.sniff_override_destination,
        sniff_protocols_json: ib.sniff_protocols_json,
        sockopt_json: ib.sockopt_json,
        finalmask_json: ib.finalmask_json,
        fallbacks_json: ib.fallbacks_json,
        allow_all_users: ib.allow_all_users,
        is_enabled: !ib.is_enabled,
      });
      toast.success(
        t(ib.is_enabled ? "{name} disabled" : "{name} enabled", { name: ib.remark || ib.tag }),
      );
      void refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Toggle failed"));
    }
  };

  const handleClone = async (ib: InboundRecord) => {
    const newPort = Math.floor(Math.random() * 40000 + 10000);
    try {
      await proxyApi.createInbound({
        tag: `${ib.tag}-Copy`,
        remark: `${ib.remark || ib.tag} Copy`,
        protocol: ib.protocol,
        listen: ib.listen,
        port: newPort,
        share_address_strategy: ib.share_address_strategy,
        share_host_override: ib.share_host_override,
        sub_sort_order: ib.sub_sort_order + 1,
        traffic_limit_bytes: ib.traffic_limit_bytes,
        traffic_reset_strategy: ib.traffic_reset_strategy,
        expire_at: ib.expire_at,
        settings_json: ib.settings_json,
        tls_json: ib.tls_json,
        transport_json: ib.transport_json,
        sniff_enabled: ib.sniff_enabled,
        sniff_override_destination: ib.sniff_override_destination,
        sniff_protocols_json: ib.sniff_protocols_json,
        sockopt_json: ib.sockopt_json,
        finalmask_json: ib.finalmask_json,
        fallbacks_json: ib.fallbacks_json,
        allow_all_users: ib.allow_all_users,
        is_enabled: false,
      });
      toast.success(t("Cloned '{name}' on port {port}", { name: ib.remark || ib.tag, port: newPort }));
      void refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Clone failed"));
    }
  };

  const handleDelete = async (ib: InboundRecord) => {
    try {
      await proxyApi.deleteInbound(ib.id);
      toast.success(t("Deleted '{name}'", { name: ib.remark || ib.tag }));
      void refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Delete failed"));
    }
  };

  return (
    <motion.div
      variants={STAGGER_CONTAINER}
      initial="hidden"
      animate="show"
      className="space-y-6"
    >
      <motion.div
        variants={STAGGER_ITEM}
        className="flex flex-wrap items-center justify-between gap-4"
      >
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#FDFDFD]">{t("inbounds.title")}</h1>
          <p className="text-xs text-[#6E6E6E]">
            {enabledCount} {t("inbounds.activeOf")} {(inbounds ?? []).length}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute top-1/2 start-3 h-3.5 w-3.5 -translate-y-1/2 text-[#6E6E6E]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("inbounds.search")}
              className="ps-8"
            />
          </div>
          <Button
            variant="secondary"
            onClick={() => void handleApplyAndReload()}
            disabled={applyBusy}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${applyBusy ? "animate-spin" : ""}`} />
            {t("inbounds.applySync")}
          </Button>
          <Button
            onClick={() => {
              setEditingInbound(null);
              setModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            {t("inbounds.add")}
          </Button>
        </div>
      </motion.div>

      <motion.div variants={STAGGER_ITEM}>
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FolderKanban className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
              <div>
                <h2 className="text-sm font-semibold text-[#FDFDFD]">{t("inbounds.groupsTitle")}</h2>
                <p className="text-[11px] text-[#6E6E6E]">{t("inbounds.groupsSubtitle")}</p>
              </div>
            </div>
            <Button size="sm" variant="secondary" onClick={openNewGroupModal}>
              <Plus className="h-3.5 w-3.5" /> {t("inbounds.newGroup")}
            </Button>
          </div>
          {(groups ?? []).length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#6E6E6E]/30 bg-[#161616]/60 px-4 py-3 text-xs text-[#6E6E6E]">
              {t("inbounds.noGroups")}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(groups ?? []).map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#6E6E6E]/25 bg-[#161616] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-[#FDFDFD] truncate">{g.name}</span>
                      <Badge tone="blue" className="font-mono text-[10px]">
                        {g.inbound_ids.length} {t("inbounds.countLabel")}
                      </Badge>
                    </div>
                    {g.description && (
                      <div className="text-[11px] text-[#6E6E6E] truncate mt-0.5">{g.description}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title={t("inbounds.editGroup")}
                      onClick={() => openEditGroupModal(g)}
                      className="rounded-md bg-transparent p-1.5 text-[#6E6E6E] hover:text-[#FDFDFD] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title={t("common.delete")}
                      onClick={() => void handleDeleteGroup(g)}
                      className="rounded-md bg-transparent p-1.5 text-[#F08700] hover:text-[#FDFDFD] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </motion.div>

      <motion.div variants={STAGGER_ITEM}>
        <Card className="overflow-hidden p-0">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
              <Network className="h-8 w-8 text-[#6E6E6E]" />
              <p className="text-sm font-medium text-[#FDFDFD]">{t("No Inbounds Configured")}</p>
              <p className="text-xs text-[#6E6E6E]">{t("Create your first Zurvan Build 82 inbound with TLS, REALITY, or VLESS Encryption.")}</p>
              <Button
                onClick={() => {
                  setEditingInbound(null);
                  setModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />{t("Add Inbound")}</Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-start text-xs">
                <thead>
                  <tr className="border-b border-[#6E6E6E]/25 bg-[#1D1D1D] text-[11px] font-semibold tracking-wider text-[#6E6E6E] uppercase">
                    <th className="px-4 py-3 whitespace-nowrap">{t("inbounds.colEnabled")}</th>
                    <th className="px-4 py-3 whitespace-nowrap">{t("inbounds.colRemark")}</th>
                    <th className="px-4 py-3 whitespace-nowrap">{t("inbounds.colPort")}</th>
                    <th className="px-4 py-3 whitespace-nowrap">{t("inbounds.colProtocol")}</th>
                    <th className="px-4 py-3 whitespace-nowrap">{t("inbounds.colTraffic")}</th>
                    <th className="px-4 py-3 text-end whitespace-nowrap">{t("inbounds.colActions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#6E6E6E]/15">
                  {filtered.map((ib) => {
                    const tls = parseJsonObj(ib.tls_json);
                    const tr = parseJsonObj(ib.transport_json);
                    const settings = parseJsonObj(ib.settings_json);
                    const sec =
                      typeof tls.security === "string" && tls.security !== "none"
                        ? tls.security
                        : tls.enabled
                          ? "tls"
                          : "none";
                    const net = typeof tr.type === "string" ? tr.type : "tcp";
                    const hasVlessEnc =
                      typeof settings.encryption === "string" &&
                      settings.encryption !== "none" &&
                      settings.encryption.length > 0;

                    return (
                      <tr
                        key={ib.id}
                        className="transition-colors duration-150 hover:bg-[#1D1D1D]/70"
                      >
                        <td className="px-4 py-3">
                          <Switch
                            checked={ib.is_enabled}
                            onCheckedChange={() => void handleToggleEnable(ib)}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#FDFDFD]">{ib.remark || ib.tag}</div>
                          <div className="font-mono text-[11px] text-[#6E6E6E]">
                            {ib.listen}:{ib.port}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono font-medium text-[#FDFDFD]">
                          {ib.port}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone="blue">{formatLabel(ib.protocol)}</Badge>
                            <Badge tone="grey">{formatLabel(net)}</Badge>
                            {sec !== "none" && (
                              <Badge tone={sec === "reality" ? "blue" : "grey"}>
                                {formatLabel(sec)}
                              </Badge>
                            )}
                            {hasVlessEnc && <Badge tone="blue">{t("Encrypted")}</Badge>}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-[#FDFDFD]/80">
                          {formatBytes(ib.traffic_used_bytes)} /{" "}
                          {ib.traffic_limit_bytes > 0 ? formatBytes(ib.traffic_limit_bytes) : "∞"}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              title={t("Edit Inbound")}
                              onClick={() => {
                                setEditingInbound(ib);
                                setModalOpen(true);
                              }}
                              className="rounded-md bg-transparent p-1.5 text-[#6E6E6E] transition-colors hover:text-[#FDFDFD]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title={t("Clone Inbound")}
                              onClick={() => void handleClone(ib)}
                              className="rounded-md bg-transparent p-1.5 text-[#6E6E6E] transition-colors hover:text-[#FDFDFD]"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title={t("Delete Inbound")}
                              onClick={() => void handleDelete(ib)}
                              className="rounded-md bg-transparent p-1.5 text-[#F08700] transition-colors hover:text-[#FDFDFD]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </motion.div>

      <InboundEditorModal
        open={modalOpen}
        editing={editingInbound}
        onClose={() => setModalOpen(false)}
        onSaved={() => void refetch()}
      />

      {createPortal(
        <AnimatePresence>
          {groupModalOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4"
              onClick={() => setGroupModalOpen(false)}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={{ duration: 0.18, ease: EASE_OUT }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg rounded-xl border border-[#6E6E6E]/35 bg-[#242424] p-5 text-[#FDFDFD] shadow-2xl space-y-4"
              >
                <div className="flex items-center justify-between border-b border-[#6E6E6E]/25 pb-3">
                  <h3 className="text-sm font-semibold">
                    {editingGroup ? t("inbounds.editGroup") : t("inbounds.newGroup")}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setGroupModalOpen(false)}
                    className="rounded-md bg-transparent p-1 text-[#6E6E6E] hover:text-[#FDFDFD] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <form onSubmit={handleSaveGroup} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#FDFDFD]/80">{t("inbounds.groupName")}</label>
                    <Input
                      required
                      value={groupName}
                      onChange={(e) => setGroupName(e.target.value)}
                      placeholder="All Locations / VIP"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#FDFDFD]/80">{t("inbounds.groupDesc")}</label>
                    <Input
                      value={groupDesc}
                      onChange={(e) => setGroupDesc(e.target.value)}
                      placeholder="..."
                    />
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-[#FDFDFD]/80">
                        {t("inbounds.groupMembers")} ({groupInboundIds.size})
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const all = (inbounds ?? []).map((ib) => ib.id);
                          setGroupInboundIds(
                            groupInboundIds.size === all.length ? new Set() : new Set(all),
                          );
                        }}
                        className="text-[11px] text-[#007BB5] hover:underline bg-transparent border-0 cursor-pointer"
                      >
                        {groupInboundIds.size === (inbounds ?? []).length
                          ? t("users.clearAll")
                          : t("users.selectAll")}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto rounded-lg bg-[#161616] p-2.5">
                      {(inbounds ?? []).map((ib) => {
                        const checked = groupInboundIds.has(ib.id);
                        return (
                          <div
                            key={ib.id}
                            onClick={() => toggleGroupMember(ib.id)}
                            className={`flex items-center gap-2 rounded-md px-2.5 py-2 text-xs cursor-pointer select-none transition-colors ${
                              checked
                                ? "bg-[#007BB5] text-[#FDFDFD]"
                                : "bg-[#242424] text-[#FDFDFD]/80 hover:bg-[#2C2C2C]"
                            }`}
                          >
                            <Switch
                              size="sm"
                              checked={checked}
                              onCheckedChange={() => toggleGroupMember(ib.id)}
                              onClick={(e) => e.stopPropagation()}
                            />
                            <span className="truncate font-medium">{ib.remark || ib.tag}</span>
                            <span className="ms-auto font-mono text-[10px] opacity-80">:{ib.port}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 border-t border-[#6E6E6E]/25 pt-3">
                    <Button type="button" variant="secondary" onClick={() => setGroupModalOpen(false)}>
                      {t("common.cancel")}
                    </Button>
                    <Button type="submit" disabled={groupSaving}>
                      {groupSaving ? t("users.saving") : t("common.save")}
                    </Button>
                  </div>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </motion.div>
  );
}
