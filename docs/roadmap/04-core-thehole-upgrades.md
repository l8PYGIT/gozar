# موج ۳ — ارتقای مشترک هسته `thehole` و پنل `Gozar` (`thehole v0.3.0` + `Gozar v0.6.0`)

در [ساخت محلی Split-IP](../split-ip.md) هسته برای هر سمت اتصال‌های XMUX را جدا مدیریت می‌کند. در نود دانلود، `peer.path` مسیر آپلود را برای درخواست داخلی تعیین می‌کند. نتایج این آزمون فقط به XHTTP روی HTTP/2 مربوط است. قابلیت‌های دیگر این موج آزمون پذیرش جدا دارند.

این موج تغییرات هماهنگ در دو مخزن `../thehole` و `gozar` را پوشش می‌دهد (به‌علاوه ۲ پچ فوری پیش‌نیاز `thehole v0.2.1` از ممیزی upstream زوروان) و روی **۴ محور سخت مهندسی شبکه** تمرکز دارد: باز کردن قفل پروتکل‌ها روی نودهای Managed، حداکثر سرعت (Zero-Copy / Brutal / GSO)، تانل حرفه‌ای ایران↔خارج (`PROXY protocol v2` / Reverse) و مخفی‌کاری ۲۰۲۶ (`ML-DSA-65` / `AmneziaWG 2.0` / Finalmaskهای جدید / `ECH`).

---

## ۳.۰) پچ‌های فوری هم‌ترازی از upstream زوروان (`thehole v0.2.1` — پیش‌نیاز کم‌ریسک)

در ممیزی کامیت‌های اخیر `Zurvan-Core/Zurvan` (`b0ca162` و `6742275`) در برابر `thehole` (`72b336c`)، ۵ اصلاحیه قبلاً در `thehole` اعمال شده‌اند اما **۲ باگ واقعی** هنوز در کد `thehole` باقی مانده‌اند و باید در اولین پچ هسته بسته شوند:

1. **پذیرش امضای `Ed25519` برای کلاینت‌های `fp=chrome` / `safari` / `edge` در مسیر Pure-Rust REALITY (`../thehole/crates/zurvan-tls/src/reality.rs:422-430`):**
   - **مشکل:** کلاینت‌های REALITY که فینگرپرینت uTLS مرورگرهای Chrome/Safari/Edge را تقلید می‌کنند، الگوریتم `ED25519` را در اکستنشن `signature_algorithms` پیام `ClientHello` تبلیغ نمی‌کنند، در حالی که گواهی موقت REALITY همیشه با کلید `Ed25519` امضا می‌شود. روی لینوکس با ورکر Go (`thehole-reality`) این مسیر دور زده می‌شود، اما روی **Windows، macOS، Android** و حالت Fallback بدون باینری Go، شرط `!offered.contains(&SignatureScheme::ED25519)` اتصال کلاینت را رد می‌کند.
   - **اصلاح:** حذف فیلتر `offered` در `RealityEd25519SigningKey::choose_scheme` و فراخوانی مستقیم `self.0.choose_scheme(&[SignatureScheme::ED25519])` + افزودن تست واحد با `ClientHello` بدون `ED25519`.
2. **معاف کردن خروجی‌های داخلی `direct` و `block` از Circuit Breaker (`../thehole/crates/zurvan-core/src/outbound.rs:150-158`):**
   - **مشکل:** متد `OutboundManager::register_shared` برای تمام خروجی‌ها از جمله `direct` و `block` نمونه `CircuitBreaker` ثبت می‌کند. اگر چند اتصال مستقیم کاربر به مقصدهای خاموش با خطای شبکه (`ZurvanError::Io`) مواجه شوند، Breaker خروجی `direct` موقتاً باز (Trip) شده و تمام ترافیک مستقیم سالم را هم مسدود می‌کند.
   - **اصلاح:** ثبت `CircuitBreaker` فقط برای `if tag != "direct" && tag != "block"` + تست واحد عدم Trip شدن خروجی `direct` پس از خطاهای متوالی اتصال.

---

## ۳.۱) باز کردن حالت Managed (`THEHOLE_LEDGER` + Edge Nodes) برای پروتکل‌های غیر-VLESS

### مشکل فعلی
در `gozar/crates/didvan-server/src/sync.rs` (خطوط ۷۲ و ۱۱۰) و `RELEASE.md` (خط ۴۷)، حالت Managed و نودهای ریموت صرفاً به `vless` محدودند. این یعنی نمی‌توان `Hysteria 2`، `AnyTLS`، `TUIC v5`، `Trojan`، `Shadowsocks 2022` یا `WireGuard / AmneziaWG` را با سهمیه واقعی روی ناوگان ریموت اجرا کرد.

### تغییرات مهندسی
1. **در `thehole` (`zurvan-core` / `zurvan-proto`):**
   - اتصال لایه حسابداری و رزرو سهمیه SQLite Ledger (`meter.rs` / `policy`) به کلید هویتی یکپارچه کاربر روی سرورهای:
     - `hysteria2` (auth بر اساس `sub_token` / `user_id`)
     - `any-tls` (auth بر اساس `sub_token`)
     - `tuic` (auth بر اساس `uuid:sub_token`)
     - `trojan` (auth بر اساس `sub_token`)
     - `shadowsocks` (2022 per-user PSK)
     - `wire-guard` / `amneziawg` (auth بر اساس `peer public_key` مشتق‌شده)
   - اطمینان از اینکه انقضای Lease، ابطال فوری (Revocation) و `unsettled` bytes روی همه این پروتکل‌ها مثل VLESS دقیق و Fail-Closed عمل می‌کنند.
2. **در `gozar` (`sync.rs`):**
   - حذف فیلتر هاردکد `i.protocol == "vless"` در `node_inbounds` و `validate_managed` و جایگزینی با validator مخصوص هر پروتکل مجاز.
   - گسترش `tests/lifecycle.py` برای تست چرخه کامل سهمیه، ریووک و بازیابی روی حداقل `Hysteria 2` و `AnyTLS` در کنار `VLESS`.

---

## ۳.۲) محور سرعت (Speed Engineering)

1. **تایید و بهینه‌سازی `xtls-rprx-vision` + Zero-Copy `splice()` روی REALITY:**
   - مشکل فعلی: در `../thehole/crates/zurvan-tls/src/worker.rs`، عبور داده از Unix socket بین `zurvan` و `thehole-reality` مسیر `splice()` مستقیم و Vision Direct-Copy را می‌شکند.
   - راه‌حل:
     - پشتیبانی از ارسال FD یا اجرای Vision framing به‌گونه‌ای که پس از پایان TLS Inner Handshake (فرمان `PaddingDirect = 0x02` در `zurvan-proto/src/vless/vision.rs`)، استریم به مسیر `LinuxSpliceFastPath` (`zurvan-net/src/offload/splice.rs`) بدون کپی اضافه در userspace تحویل داده شود.
     - تست کامل و Qualify کردن Vision در `tests/lifecycle.py` با Xray `26.12.22`.
2. **پشتیبانی از `TCP Brutal` (`TCP_BRUTAL_PARAMS`) در `zurvan-net`:**
   - افزودن تنظیمات `tcp_brutal = { enabled = true, up_mbps = ..., down_mbps = ... }` در `TcpListenerOptions` و `TcpDialerOptions` (`../thehole/crates/zurvan-net/src/options.rs` و `factory.rs`).
   - اعمال `setsockopt(SOL_TCP, TCP_CONGESTION, "brutal")` + `setsockopt(IPPROTO_TCP, TCP_BRUTAL_PARAMS, ...)` روی Linux با fallback خودکار و بی‌خطا به `bbr` اگر ماژول کرنل `brutal` نصب نباشد.
   - اکسپوز در `sockopt_json` اینباند و اوت‌باند Gozar.
3. **UDP GSO / GRO و تیونینگ بافر QUIC:**
   - فعال‌سازی `UDP_SEGMENT` (GSO) و `UDP_GRO` در `zurvan-net` برای `hysteria2`، `tuic`، `masque` و `wire-guard`.
   - قابل تنظیم کردن `initial_stream_receive_window` و `initial_conn_receive_window` (هماهنگ با sing-box v1.15 و Mihomo v1.19.35).
4. **فعال‌سازی واقعی `kTLS` روی اتصالات TLS 1.3 خالص + DNS `serve-stale`:**
   - اتصال `zurvan-net/src/offload/ktls.rs` به مسیر `zurvan-tls` وقتی کرنل از `tls` ULP پشتیبانی می‌کند.
   - افزودن کش `serve-stale` (پاسخ فوری از کش منقضی‌شده همراه با رفرش در پس‌زمینه) در `zurvan-dns/src/cache.rs` برای حذف تاخیر DNS.

---

## ۳.۳) محور تانل ایران ↔ خارج (Tunneling Engineering)

1. **`PROXY protocol v2` (Inbound و Outbound — هماهنگ با Xray v26.12.22):**
   - **در `thehole`:**
     - پارس هدر `PROXY protocol v1/v2` در ابتدای اتصال TCP (یا به عنوان Finalmask `proxy-protocol`) با محدودیت امنیتی اکید `trusted_proxy_cidrs` (تا هیچ کلاینت خارجی نتواند IP جعل کند!).
     - جایگزینی `peer_addr` سشن با IP واقعی کاربر برای اعمال دقیق `ip_limit`، قوانین Routing بر اساس `source_ip` و گزارش‌های ترافیک.
     - امکان ارسال هدر `PROXY protocol v2` روی Outboundهای فوروارد/رله.
   - **در `gozar`:** افزودن تنظیم `proxy_protocol` + `trusted_proxy_cidrs` در Inbound/Outbound و تست با HAProxy / نود رله ایران.
2. **معماری رسمی Relay Node (ایران) ← Exit Node (خارج):**
   - ترکیب `reverse.rs` / `xhttp+reality` / `hysteria2` + `PROXY protocol v2` + `observatory` + `no_response_fallback` برای ساخت تانل دوطرفه پایدار بین دو نود تحت مدیریت Gozar با Failover خودکار به سرور خارج دوم.

---

## ۳.۴) محور مستقیم و مخفی‌کاری ۲۰۲۶ (Direct & Anti-DPI)

1. **REALITY پساکوانتومی `ML-DSA-65` (`mldsa65Seed` / `mldsa65Verify` / `pqv=`):**
   - در `thehole`:
     - اضافه کردن `mldsa65_seed` به `RealityServerConfig` و ارسال آن در JSON راه‌اندازی `thehole-reality` (`zurvan-tls/src/worker.rs:45-51`).
     - افزودن تولید جفت کلید `ML-DSA-65` به `zurvan keygen`.
   - در `gozar`:
     - دکمه یک‌کلیک تولید `mldsa65Seed` / `mldsa65Verify` در فرم REALITY (`routes/zurvan.rs::keygen_structured`).
     - صدور پارامتر `pqv=` در لینک VLESS و `mldsa65Verify` در Xray JSON (`share_uri.rs`).
2. **AmneziaWG 2.0 کامل روی `zurvan-proto/src/wireguard.rs`:**
   - پشتیبانی کامل از پارامترهای نسخه 2.0:
     - `Jc`, `Jmin`, `Jmax` (Junk packets)
     - `S1`, `S2`, **`S3` (Cookie reply padding)** و **`S4` (Data packet padding)**
     - **`H1`–`H4` به‌صورت بازه داینامیک (`min-max`)** به‌جای عدد ثابت
     - **`I1` تا `I5` (CPS — Camouflage Packet Sequence)** با presetهای آماده شبیه‌سازی QUIC Initial و DNS
   - تولید کانفیگ استاندارد `.conf` کلاینت AmneziaWG 2.0 و لینک `amnezia://` در `share_uri.rs`.
3. **پلاگین‌های جدید Finalmask سمت سرور (`zurvan-transport/src/finalmask.rs`):**
   - `header-custom` (TCP/UDP با DROP امن بسته‌های بیش از اندازه مطابق Xray PR #7723)
   - `noise` (UDP noise با الگوی تصادفی و reset timer)
   - `sudoku v2` (`tsudoku` هماهنگ با Mihomo v1.19.36)
   - `xdns` (DNS/DoH Finalmask با مدیریت صحیح بستن کانکشن H2 مطابق Xray PR #7717)
   - `turn` (UDP TURN Relay Finalmask از Xray v26.12.22)
4. **به‌روزرسانی uTLS و هدرهای مرورگر (چرخه ۲ هفته‌ای Chrome/Firefox — Xray PR #7259 و #7725):**
   - به‌روزرسانی `zurvan-tls/src/fingerprint.rs` و `utls.rs` به پروفایل‌های Chrome 155+ و Firefox/Edge جدید برای عبور از فیلترهای مبتنی بر اثرانگشت مرورگرهای قدیمی (مثل TSPU).
5. **Server-side ECH (`echServerKeys`) + بهبود NaiveProxy (`UoT` و `connection_rotation_interval`):**
   - تولید و بارگذاری کلید ECH در `zurvan-tls` و keygen در Gozar.
   - افزودن چرخش دوره‌ای کانکشن (`connection_rotation_interval`: ۱۰ دقیقه موبایل / ۳۰ دقیقه دسکتاپ، الهام از sing-box v1.15) و UoT روی NaiveProxy.
6. **ارزیابی و یکپارچه‌سازی آینده‌نگر `TrustTunnel` (Apache-2.0، Rust):**
   - بررسی افزودن inbound/outbound سازگار با `TrustTunnel` (`HTTP/2` + `HTTP/3/QUIC` با تقلید کامل ترافیک مرورگر) به عنوان پروتکل بومی Rust در `zurvan-proto` به عنوان جایگزین فوق‌مقاوم در برابر DPI.

---

## ۳.۵) کنترل سرعت کاربر، آمار زنده و Hot-Reload بدون قطعی

1. **محدودکننده سرعت به ازای کاربر (Per-User Bandwidth Throttling / Mbps Limit):**
   - افزودن `speed_limit_kbps` (یا `down_mbps`/`up_mbps`) به `Grant` و Token Bucket مشترک per-user در `zurvan-core/src/meter.rs`.
   - جلوگیری از اشباع پورت نود توسط یک کاربر پرمصرف بدون قطع کردن اتصال او.
2. **سرعت لحظه‌ای کاربر + تفکیک ترافیک Outbound در REST API هسته:**
   - افزودن نرخ لحظه‌ای `rx_bps` / `tx_bps` برای هر کاربر و شمارنده‌های per-outbound (`direct`, `warp`, `relay`) در پاسخ `/stats` هسته و نمایش در `UsersPage` و `OverviewPage`.
3. **Hot-Reload بدون قطع کانکشن برای Routing / DNS / Outbounds (الهام از PasarGuard v5.5 و S-UI v1.7):**
   - استفاده از `ArcSwap` جداگانه برای جدول Routing، تنظیمات DNS و رجیستری Outboundها در `zurvan-core/src/lifecycle.rs` تا تغییرات روتینگ و DNS بدون ری‌استارت Listenerها و بدون افتادن کاربران آنلاین اعمال شود.

---

## معیارهای پذیرش و تست

- `cargo clippy --workspace --all-targets -- -D warnings` و `cargo test --workspace` در هر دو مخزن `thehole` و `gozar`.
- تست‌های واحد پچ `thehole v0.2.1`:
  - هندشیک موفق Pure-Rust `RealityServer` با کلاینت `fp=chrome` که `ED25519` را در `signature_algorithms` ارسال نمی‌کند.
  - باز ماندن خروجی `direct` پس از خطاهای متوالی `Io` بدون ثبت یا Trip شدن `CircuitBreaker`.
- اجرای تست ایزوله `tests/lifecycle.py` با `GOZAR_XRAY` (نسخه `26.12.22`) برای:
  - VLESS + REALITY + ML-DSA-65 + `xtls-rprx-vision` + `splice()`
  - Hysteria 2 و AnyTLS در حالت Managed Ledger (سهمیه، ریووک، بازیابی)
  - `PROXY protocol v2` (تایید ثبت IP واقعی کلاینت و مسدودسازی spoof از IP نامعتمد)
  - AmneziaWG 2.0 (هندشیک موفق با `I1–I3`، `S3/S4` و بازه `H1–H4`)
  - Hot-Reload قوانین Routing هنگام برقرار بودن جریان دانلود بدون قطع اتصال.
