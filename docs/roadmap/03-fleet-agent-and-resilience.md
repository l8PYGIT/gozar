# موج ۲ — مدیریت هوشمند ناوگان، `didvan-agent` ریموت، پایداری و اتوماسیون (`v0.5.0`)

این موج مشکلات واقعی کار با چند نود در تولید را حل می‌کند: تکه‌تکه شدن حجم کاربر بین نودها، کور بودن کنترلر نسبت به نود ریموت، فیلتر شدن ناگهانی تارگت REALITY، کثیف شدن IP خروجی نودها و نبود بکاپ خارج از سرور.

---

## ۲.۱) تقسیم پویای سهمیه بین نودها (Dynamic Quota Rebalancing / Water-Filling)

### مشکل فعلی
در `RELEASE.md` (خط ۴۷)، سهمیه حجمی کاربر به‌صورت ایستا بین نودهای اختصاص‌یافته تقسیم می‌شود. کاربری با ۵۰GB روی ۵ نود، روی هر نود فقط ۱۰GB دارد و اگر ۱۰GB را روی یک نود مصرف کند، با وجود ۴۰GB باقیمانده روی بقیه نودها قطع می‌شود.

### طراحی مهندسی
- جایگزینی تخصیص ایستای `1/N` با **برش پویا (Adaptive Rolling Slice)** هنگام صدور Lease در `crates/didvan-server/src/sync.rs` و `didvan-db/src/fleet.rs`:
  - محاسبه باقیمانده کل کاربر: `remaining = max(0, user_limit - sum_confirmed_all_nodes - sum_unsettled_all_nodes)`.
  - تخصیص سقف هر نود در Lease فعلی:
    - اگر کاربر فقط روی ۱ نود فعال است ← کل `remaining`.
    - اگر روی چند نود است ← نودهایی که در ۵ دقیقه اخیر ترافیک داشته‌اند برش بزرگ‌تری بگیرند (`min(remaining, max(slice_floor, remaining * 0.5))`) و نودهای بیکار برش آماده (مثلاً `min(remaining, slice_floor)` با کف قابل تنظیم مثلاً `512MB` یا `1GB`).
  - هم‌زمان با دریافت هر `agent/traffic/snapshot` (هر ۱۵ ثانیه)، اگر نودی به ۷۵٪ برش فعلی خود رسید و `remaining > 0` بود، بلافاصله در sync بعدی برش آن شارژ شود.
  - حفظ کامل ویژگی fail-closed: در صورت قطع ارتباط نود، سقف نود از برش صادرشده تجاوز نمی‌کند (بیشترین خطای احتمالی در قطعی هم‌زمان همه نودها محدود و کنترل‌شده است).

---

## ۲.۲) REALITY Auto-Fallback (`spare_targets`) + Validate-Before-Swap

### الف) REALITY Auto-Fallback (الهام از 3X-UI v3.12)
- افزودن آرایه `spare_targets` (لیست جفت‌های `{ dest, server_names }`) به `tls_json` اینباندهای REALITY.
- افزودن تسک دوره‌ای (قابل تنظیم، مثلاً هر ۵ دقیقه) که با همان منطق `reality_check` سلامت `dest` فعلی را روی نود محلی (و از طریق ایجنت روی نودهای ریموت) می‌سنجد.
- اگر `dest` فعلی در ۳ پروب متوالی شکست خورد (Timeout، Reset، TLS نامعتبر یا تغییر نسخه TLS < 1.3):
  - پنل به‌صورت خودکار اولین `spare_target` سالم را جایگزین می‌کند، کانفیگ را hot-reload/sync می‌کند، سابسکریپشن‌ها را آپدیت می‌کند و هشدار `reality_target_swapped` می‌فرستد.

### ب) Validate-Before-Swap + Rollback خودکار + بستن یک‌کلیک SSRF
- در `sync.rs` و `routes/zurvan.rs`:
  - قبل از جایگزین کردن فایل کانفیگ و ری‌استارت/ریلود هسته، اجرای `zurvan check --config <temp_path>` و بررسی عدم تداخل پورت.
  - اگر ریلود یا healthcheck پس از ریلود شکست خورد، بازگشت خودکار به آخرین `config_revision` سالم و ثبت رویداد `core.reload_rollback` در `audit_logs`.
- افزودن کلید یک‌کلیک (و پیش‌فرض برای نصب جدید) **Block Private / Loopback / CGNAT / Cloud Metadata** (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`, `169.254.0.0/16`, `::1/128`, `fc00::/7`, `fe80::/10`) روی قوانین Routing.

---

## ۲.۳) صف دستور ریموت و تله‌متری پیشرفته در `didvan-agent`

### مشکل فعلی
در `crates/didvan-agent/src/main.rs`، ایجنت فقط `heartbeat`، `traffic/snapshot` و `sync` می‌زند و کنترلر هیچ دیدی به لاگ، کانکشن‌های فعال، ری‌استارت هسته، آپدیت geofile یا وضعیت کرنل نود ریموت ندارد.

### تغییرات مهندسی
1. **صف دستور سبک داخل `AgentSyncResponse` (`pending_commands`):**
   - دستورات پشتیبانی‌شده با `command_id` و بازگرداندن نتیجه در heartbeat/ack بعدی:
     - `restart_core`
     - `kill_session { session_id }`
     - `refresh_geofiles { urls }`
     - `run_geocheck`
     - `fetch_logs { lines }`
     - `list_connections`
     - `update_tls_cert { domain, cert_pem_enc, key_pem_enc }` (توزیع امن گواهی‌های تمدیدشده به نودها)
2. **گزارش سلامت سیستم‌عامل نود (Node Kernel & Clock Doctor) در Heartbeat:**
   - افزودن فیلدهای سبک به `AgentHeartbeatRequest`:
     - `node_unix_ts` ← کنترلر اختلاف ساعت (`abs(controller_ts - node_unix_ts)`) را محاسبه می‌کند و اگر بیش از **۱۰ ثانیه** بود هشدار Critical `node_clock_drift` می‌دهد (حیاتی برای REALITY و انقضای Lease!).
     - `tcp_cc` (مثلاً `bbr` یا `cubic`)، `qdisc` (`fq`)، `ktls_loaded` (`bool`)، `ulimit_nofile`، `rmem_max`، `wmem_max` و `core_version`.
   - نمایش وضعیت سلامت کرنل و پیشنهاد یک‌خطی `sysctl` در کارت نود در UI.

---

## ۲.۴) Node GeoCheck (پروب تمیزی IP و سرویس‌های تحریمی)

الهام از `remnawave/geocheck`:
- اجرای پروب دوره‌ای (مثلاً هر ۶ ساعت یا دستی از UI نود) روی هسته محلی و از طریق دستور `run_geocheck` روی نودهای ریموت:
  - بررسی دسترسی و وضعیت بلاک/کپچا برای: **OpenAI/ChatGPT**، **Google/Gemini**، **Cloudflare Trace/Score**، **YouTube**، **Netflix** و **ASN / IP Type (Datacenter vs Residential)**.
- ذخیره آخرین نتیجه در جدول `node_geochecks` و نمایش تمیز روی کارت هر نود.
- در صورت کثیف شدن IP نود برای OpenAI/Google، نمایش پیشنهاد مستقیم ساخت/اتصال قانون Routing به Outbound `warp-exit` برای همان نود.

---

## ۲.۵) کنترل اشتراک‌گذاری اکانت در کل ناوگان (Fleet IP-Abuse) و هشدار Spike

1. **Fleet-Wide Active IP Aggregation:**
   - ایجنت‌ها در heartbeat، لیست هش‌شده/خلاصه `(user_id -> unique_client_ips)` فعال در ۵ دقیقه اخیر را گزارش دهند.
   - کنترلر مجموع IPهای هم‌زمان یک کاربر را در کل نودها تجمیع کند.
   - اگر تعداد IPهای هم‌زمان از `user.ip_limit` (با حاشیه تحمل کوتاه برای تعویض آنتن موبایل، مثلاً ۲ پنجره متوالی) عبور کرد:
     - ثبت هشدار `user_ip_abuse` با Cooldown
     - گزینه قابل تنظیم: فقط هشدار | ارسال دستور `kill_session` روی سشن‌های قدیمی‌تر | تعلیق موقت.
2. **هشدار مصرف ناگهانی (Traffic Spike / Burst Alert):**
   - تنظیم آستانه در پنل (مثلاً مصرف بیش از `X` گیگابایت توسط یک کاربر در ۱۰ دقیقه).
   - تریگر هشدار `user_traffic_spike` جهت شناسایی سریع لینک‌های لورفته.

---

## ۲.۶) بکاپ خودکار خارج از سرور (Off-Site Backup)، Geofile خودکار و وب‌هوک HMAC

1. **Off-Site Encrypted Backup:**
   - پس از تولید بکاپ محلی با `SQLite VACUUM INTO` و رمزنگاری با کلید vault، آپلود خودکار به مقصدهای قابل انتخاب در `SystemPage`:
     - **S3-Compatible / Cloudflare R2** (بدون وابستگی سنگین، با امضای SigV4 مستقیم روی `reqwest`)
     - **Telegram Bot `sendDocument`** به چت/کانال خصوصی ادمین (با چک سقف ۵۰MB تلگرام)
   - همراه با retention تعداد بکاپ‌های نگهداری‌شده و تست یک‌کلیکی اتصال.
2. **زمان‌بندی آپدیت خودکار GeoSite / GeoIP:**
   - پشتیبانی از URLهای قابل تنظیم (شامل لیست‌های به‌روز ایران مثل `Iran-v2ray-rules`) با کرون هفتگی/روزانه + ارسال فرمان `refresh_geofiles` به همه نودهای آنلاین.
3. **Outbound Webhooks با امضای HMAC-SHA256:**
   - برای اتصال تمیز ربات فروش یا پنل بیلینگ خارجی بدون آلوده کردن Gozar:
     - رویدادها: `user.created`, `user.expired`, `user.limited`, `user.near_expiry`, `user.ip_abuse`, `user.traffic_spike`, `node.offline`, `node.recovered`, `node.quota_warning`, `reality.swapped`.
     - هدرهای امضا: `X-Gozar-Event`, `X-Gozar-Timestamp`, `X-Gozar-Signature: sha256=<hmac>`.
     - صف ارسال با Retry نمایی (۳ تلاش) و لاگ وضعیت آخرین ارسال.
4. **ارتقای `/api/v1/system/version`:**
   - افزودن `git_sha` و `build_timestamp` در زمان کامپایل (`build.rs`) + اندپوینت اختیاری بررسی آخرین ریلیز GitHub (با کش ۶ ساعته، بدون شکست در محیط آفلاین).

---

## معیارهای پذیرش و تست

- تست‌های واحد برای الگوریتم Dynamic Quota Rebalancing (کاربر روی ۵ نود بتواند ۱۰۰٪ سهمیه را روی ۱ نود مصرف کند بدون تجاوز از سقف کل).
- تست یکپارچه برای `AgentSyncResponse.pending_commands` و گزارش اختلاف ساعت NTP (>۱۰ ثانیه ← تولید هشدار `node_clock_drift`).
- تست واحد برای امضای `X-Gozar-Signature` وب‌هوک HMAC و تست Retry در صورت `500`.
- تست یکپارچه برای REALITY Auto-Fallback با یک سرور mock محلی که عمداً fail می‌شود و جابه‌جایی به `spare_targets[0]` را تایید می‌کند.
