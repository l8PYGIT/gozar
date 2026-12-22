import { Command } from "cmdk";
import {
  BookOpen,
  Cpu,
  Globe,
  KeyRound,
  LayoutDashboard,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { useI18n, type Locale } from "@/lib/i18n";
import { EASE_OUT } from "@/lib/motion";

export function CommandPalette({
  open,
  onOpenChange,
  onNavigate,
  onRunKeygen,
  onRestartCore,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: (path: string) => void;
  onRunKeygen: () => void;
  onRestartCore: () => void;
}) {
  const { t, setLocale } = useI18n();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === "Escape" && open) {
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const pick = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14, ease: EASE_OUT }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-[#161616]/80 backdrop-blur-sm pt-[14vh] px-4"
          onClick={() => onOpenChange(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={{ duration: 0.16, ease: EASE_OUT }}
            className="w-full max-w-lg overflow-hidden rounded-xl border border-[#6E6E6E]/45 bg-[#242424] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Command label="Global Command Menu">
              <div className="flex items-center border-b border-[#6E6E6E]/30 px-3.5">
                <Terminal className="h-4 w-4 text-[#007BB5] me-2.5 shrink-0" strokeWidth={1.75} />
                <Command.Input
                  autoFocus
                  placeholder={t("cmd.placeholder")}
                  className="h-12 w-full bg-transparent text-sm text-[#FDFDFD] placeholder:text-[#6E6E6E] focus:outline-none"
                />
              </div>
              <Command.List className="max-h-80 overflow-y-auto p-2 text-sm">
                <Command.Empty className="py-6 text-center text-xs text-[#6E6E6E]">{t("No matching command.")}</Command.Empty>

                <Command.Group heading="Navigation" className="text-[11px] font-medium text-[#6E6E6E] px-2 py-1">
                  <Command.Item
                    onSelect={() => pick(() => onNavigate("/"))}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[#FDFDFD] aria-selected:bg-[#007BB5]/20 aria-selected:text-[#FDFDFD] cursor-pointer"
                  >
                    <LayoutDashboard className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
                    {t("nav.overview")}
                  </Command.Item>
                  <Command.Item
                    onSelect={() => pick(() => onNavigate("/zurvan"))}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[#FDFDFD] aria-selected:bg-[#007BB5]/20 aria-selected:text-[#FDFDFD] cursor-pointer"
                  >
                    <Cpu className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
                    {t("nav.zurvan")}
                  </Command.Item>
                  <Command.Item
                    onSelect={() => pick(() => onNavigate("/settings"))}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[#FDFDFD] aria-selected:bg-[#007BB5]/20 aria-selected:text-[#FDFDFD] cursor-pointer"
                  >
                    <Globe className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
                    {t("nav.panelSettings")}
                  </Command.Item>
                  <Command.Item
                    onSelect={() => pick(() => onNavigate("/security"))}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[#FDFDFD] aria-selected:bg-[#007BB5]/20 aria-selected:text-[#FDFDFD] cursor-pointer"
                  >
                    <ShieldCheck className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
                    {t("nav.security")}
                  </Command.Item>
                  <Command.Item
                    onSelect={() => pick(() => onNavigate("/api-keys"))}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[#FDFDFD] aria-selected:bg-[#007BB5]/20 aria-selected:text-[#FDFDFD] cursor-pointer"
                  >
                    <KeyRound className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />
                    {t("nav.apiKeys")}
                  </Command.Item>
                  <Command.Item
                    onSelect={() => pick(() => onNavigate("/api-docs"))}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[#FDFDFD] aria-selected:bg-[#007BB5]/20 aria-selected:text-[#FDFDFD] cursor-pointer"
                  >
                    <BookOpen className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />{t("API Docs")}</Command.Item>
                </Command.Group>

                <Command.Group heading="thehole" className="text-[11px] font-medium text-[#6E6E6E] px-2 py-1 mt-1">
                  <Command.Item
                    onSelect={() => pick(onRunKeygen)}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[#FDFDFD] aria-selected:bg-[#007BB5]/20 cursor-pointer"
                  >
                    <KeyRound className="h-4 w-4 text-[#007BB5]" strokeWidth={1.75} />{t("Run zurvan keygen")}</Command.Item>
                  <Command.Item
                    onSelect={() => pick(onRestartCore)}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[#FDFDFD] aria-selected:bg-[#F08700]/20 cursor-pointer"
                  >
                    <RefreshCw className="h-4 w-4 text-[#F08700]" strokeWidth={1.75} />{t("Restart thehole")}</Command.Item>
                </Command.Group>

                <Command.Group heading="Language" className="text-[11px] font-medium text-[#6E6E6E] px-2 py-1 mt-1">
                  {(["en", "fa", "ru", "zh"] as Locale[]).map((loc) => (
                    <Command.Item
                      key={loc}
                      onSelect={() => pick(() => setLocale(loc))}
                      className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[#FDFDFD] aria-selected:bg-[#007BB5]/20 cursor-pointer"
                    >
                      <Globe className="h-4 w-4 text-[#6E6E6E]" strokeWidth={1.75} />
                      Switch Language: {loc.toUpperCase()} {loc === "fa" ? "(RTL)" : "(LTR)"}
                    </Command.Item>
                  ))}
                </Command.Group>
              </Command.List>
            </Command>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
