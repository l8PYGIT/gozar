# نقشه راه مهندسی گذر و هسته (`Gozar` + `thehole`)

این مجموعه، نقشه راه جامع مهندسی پس از ریلیز `v0.3.0` (`c36f90a`) و کامیت `074152e` (شامل Unified Ledger Routing/Outbounds با اسکوپ نود و مایگریشن `0025_routing_outbound_node_scopes.sql`) را برای ارتقای **امنیت، مقیاس‌پذیری، سرعت، تانل ایران↔خارج، اتصال مستقیم، مخفی‌کاری (Anti-DPI) و مدیریت ناوگان** مشخص می‌کند.

تمام موارد این سند بر اساس ممیزی مستقیم سورس کد `gozar` و `../thehole` و مقایسه با نسخه‌های ۲۰۲۶ (`Xray-core v26.12.22`، `sing-box v1.15`، `Mihomo v1.19.36`، `Remnawave v3.4`، `PasarGuard v5.6`، `3X-UI v3.13`، `S-UI v1.7`، `AmneziaWG 2.0`، `TrustTunnel v1.3`، کلاینت `Happ` و محدودیت‌های Cloudflare Worker/CDN) تدوین شده‌اند.

## وضعیت فعلی (Baseline)

مواردی که همین الان در `Gozar v0.3.0` + `074152e` + `thehole` پیاده و فعال هستند (نیاز به تکرار ندارند):
- هسته Rust با بیش از ۲۰ پروتکل (`VLESS+PQ`, `XHTTP+Split-IP`, `Hysteria 1/2`, `TUIC v5`, `AnyTLS`, `Naive`, `Mieru`, `MASQUE`, `ShadowTLS`, `SS2022`, `WireGuard`, `Tailscale`, `Tor`, `DNS Tunnel`, `Meek`, `mKCP`).
- دفتر کل ضدکرش SQLite (`THEHOLE_LEDGER`)، آفلاین‌مُد نودها، Staged Rollout و Route Probe.
- پنل آفلاین (Monaco باندل‌شده)، Passkey/WebAuthn + TOTP، پین‌کردن IP/CIDR نود، چرخش کلید `edge:<node_id>`، هشدار با Cooldown، یادداشت کاربر، تاریخچه ترافیک و HWID، Mux/TLS Fragment روی Host، پیش‌نمایش چندفرمتی سابسکریپشن و Unified Routing/Outbounds با اسکوپ نود (`0025_routing_outbound_node_scopes.sql`).
- ورکر سبک کلودفلر (`worker/ingress.mjs`) به عنوان رله WebSocket متصل به VPS واقعی.

## ساختار فایل‌های نقشه راه

| موج | نسخه هدف | فایل | تمرکز اصلی | وابستگی به `thehole` |
| :--- | :--- | :--- | :--- | :--- |
| **موج ۰** | `v0.3.x` / پیش‌نیاز `v0.4.0` | [01-hardening-and-scale.md](01-hardening-and-scale.md) | رفع حفره‌های امنیتی، مخفی‌کاری پنل، Rate-Limit، بهینه‌سازی SQLite، رفع نشت حافظه، فونت آفلاین و اصلاح تمدید TLS | ندارد (فقط `gozar`) |
| **موج ۱** | `v0.4.0` | [02-protocols-and-subscriptions.md](02-protocols-and-subscriptions.md) | اکسپوز طلاهای آماده `thehole` (`no_response_fallback`، `observatory`، `reverse`) + Xray v26 / Mihomo v1.19 + Clean IP/CIDR/SNI Pool + SRR و هدرهای کلاینت + جداسازی دامنه ساب + CDN/Snippets | ندارد (فقط `gozar`) |
| **موج ۲** | `v0.5.0` | [03-fleet-agent-and-resilience.md](03-fleet-agent-and-resilience.md) | تقسیم پویا و ضد تکه‌تکه سهمیه نودها + REALITY Auto-Fallback + صف دستور ریموت `didvan-agent` + Node GeoCheck + کنترل IP Abuse کل ناوگان + بکاپ Off-Site + وب‌هوک HMAC | حداقلی (`gozar` + `didvan-agent`) |
| **موج ۳** | `thehole v0.3.0` + `Gozar v0.6.0` | [04-core-thehole-upgrades.md](04-core-thehole-upgrades.md) | باز کردن Edge Managed برای پروتکل‌های غیر-VLESS + `PROXY protocol v2` + REALITY ML-DSA-65 + AmneziaWG 2.0 (CPS) + Vision/`splice()` + TCP Brutal & UDP GSO + Per-User Mbps + Hot-Reload بدون قطعی | تغییر مشترک (`thehole` + `gozar`) |

## نمودار وابستگی و ترتیب اجرا

```mermaid
flowchart LR
    W0["Wave 0: Security & Scale Hardening (gozar)"] --> W1["Wave 1: Xray v26, SRR, Clean IP & Wired thehole Gems (gozar)"]
    W1 --> W2["Wave 2: Dynamic Quotas, Remote Agent, GeoCheck & Off-Site Backup (gozar + agent)"]
    W2 --> W3["Wave 3: Non-VLESS Managed Edge, PROXYv2, ML-DSA-65, AWG 2.0 & Brutal (thehole + gozar)"]
```

## ماتریس اولویت‌بندی (اثر واقعی در برابر هزینه)

| اولویت | قابلیت | موج | اثر عملی | هزینه |
| :--- | :--- | :--- | :--- | :--- |
| **P0** | قفل `/metrics` + رفع لو رفتن `/api/v1` با `panel_path` + رفع `ip_allowlist` پشت پروکسی | ۰ | بحرانی (امنیت و مخفی‌کاری) | کم |
| **P0** | Rate-Limit + کش/`ETag` روی `/sub/*` + حذف `fsync` per-fetch + رفع نشت `DashMap` | ۰ | بحرانی (مقیاس‌پذیری) | کم |
| **P0** | باندل آفلاین `Geist`/`Geist Mono`/`Vazirmatn` + حذف ردپای هاردکد `Didvan` | ۰ | بالا (ایران/مخفی‌کاری) | کم |
| **P1** | خروجی `streamSettings.finalmask` + `fm=` + XUDP + `h2Params`/`x_padding` + ECH کامل + Hy2 JSON + Mihomo مدرن | ۱ | بسیار بالا | متوسط |
| **P1** | اکسپوز `no_response_fallback` (replay بسته اول) + `observatory` + `reverse` از `thehole` | ۱ | بسیار بالا (مقاومت DPI) | کم |
| **P1** | Clean IP/CIDR Pool + SNI Pool + Disabled Host برای Split-IP + CDN-Direct / Multi-Worker | ۱ | بسیار بالا (ایران) | متوسط |
| **P1** | SRR (قوانین پاسخ سابسکریپشن) + هدرهای `routing` / `ping-type` / `hide-settings` + جداسازی دامنه ساب | ۱ | بالا | متوسط |
| **P1** | باز کردن Managed Edge برای Hysteria 2 / AnyTLS / TUIC / WireGuard | ۳ | بسیار بالا (معماری) | بالا |
| **P1** | تقسیم پویای سهمیه بین نودها (Dynamic Water-Filling Lease) | ۲ | بسیار بالا (UX واقعی) | متوسط |
| **P1** | `PROXY protocol v2` + REALITY ML-DSA-65 + REALITY Auto-Fallback (`spare_targets`) | ۲ و ۳ | بسیار بالا (تانل و stealth) | متوسط |
| **P2** | AmneziaWG 2.0 (`I1–I5` CPS + `S3/S4` + `H1–H4` range) + TCP Brutal + UDP GSO + Vision/`splice()` | ۳ | بالا (سرعت و موبایل) | بالا |
| **P2** | صف دستور ریموت در `didvan-agent` + Node GeoCheck + چک NTP/BBR/kTLS + بکاپ Off-Site (R2/S3/Telegram) | ۲ | بالا (عملیات ناوگان) | متوسط |
| **P2** | Per-User Mbps Limit + Fleet IP-Abuse Control + HMAC Webhooks + Hot-Reload بدون قطعی | ۲ و ۳ | بالا | متوسط |

## خط قرمزها — چیزهایی که عمداً اضافه نمی‌شوند (Anti-Bloat)

برای جلوگیری از سنگین شدن، افت امنیت و تکرار اشتباهات پنل‌های دیگر، این موارد خارج از محدوده پروژه می‌مانند:
1. **سیستم فروش، کیف‌پول، درگاه پرداخت و ربات تلگرام سنگین داخل پنل:** خلاف معماری Clean Control Plane است؛ Provisioning API + HMAC Webhooks جایگزین تمیز و امن آن است.
2. **پیاده‌سازی `XDRIVE` (تانل روی Google Drive / S3) داخل `thehole`:** هزینه نگهداری بالا، وابستگی شکننده به APIهای بیرونی و ریسک مسدودسازی اکانت؛ فقط در قطعی کامل ۱۰۰٪ اینترنت توجیه دارد.
3. **موتور اسکریپت `Lua` داخل Finalmask:** سطح حمله بالا و سربار پردازشی؛ فیلترهای ساخت‌یافته (`fragment`, `noise`, `header-custom`, `sudoku v2`, `xdns`, `turn`) امن‌تر و سریع‌ترند.
4. **بازنویسی تانل‌های خام سرور-به-سرور (`Backhaul` / `Paqet` / `Waterwall`) داخل `thehole`:** راه درست، سازگاری کامل با آن‌ها از طریق `PROXY protocol v2` + `Reverse Tunnel` + `Relay Chain` است.
5. **پروتکل‌های قدیمی و کم‌بازده (`OpenVPN`, `MTProto`) داخل هسته.**
6. **اصلاحیه MPTCP پیش‌فرض Xray `v26.10.31`:** آن آسیب‌پذیری مربوط به Go 1.24+ بود؛ `thehole` با Rust/tokio است و MPTCP را به‌صورت پیش‌فرض فعال نمی‌کند.

## قوانین مشترک اجرای تمام موج‌ها

- رعایت کامل `AGENTS.md`: ممنوعیت اکید هرگونه کامنت در کد، Rust Edition 2024 با `deny(unsafe_code)` (جز ماژول‌های syscall مجاز هسته)، `deny(unwrap_used)`، `deny(expect_used)`، `deny(panic)`.
- پیش از هر کامیت و پایان هر موج:
  - `pnpm --dir web run build`
  - `cargo clippy --offline --workspace --all-targets -- -D warnings`
  - `cargo test --offline --workspace`
  - ممیزی صفر کامنت روی diff و تست End-to-End (از جمله مسیر واقعی API و مرورگر برای تغییرات UI).
