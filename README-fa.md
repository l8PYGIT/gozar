<div dir="rtl">

<p align="center">
  <a href="https://github.com/theholecore/gozar">
    <img src=".github/assets/banner.png" alt="Gozar — کنترل‌پلین پراکسی با Rust" width="100%">
  </a>
</p>

<h1 align="center">گذر · Gozar</h1>

<p align="center">
  <strong>کنترل‌پلین امن و مدیریت ناوگان چندنودی مبتنی بر Rust برای هسته <a href="https://github.com/theholecore/thehole">thehole</a></strong>
</p>

<p align="center" dir="ltr">
  <a href="https://github.com/theholecore/gozar/releases/tag/v0.3.0">
    <img src="https://img.shields.io/github/v/release/theholecore/gozar?style=flat-square&color=007BB5&label=release" alt="Latest Release">
  </a>
  <a href="https://github.com/theholecore/gozar/actions/workflows/rustops.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/theholecore/gozar/rustops.yml?branch=master&style=flat-square&label=ci" alt="RustOps CI">
  </a>
  <a href="https://theholecore.github.io/fa/">
    <img src="https://img.shields.io/badge/docs-theholecore.github.io-007BB5?style=flat-square" alt="Official Documentation">
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/github/license/theholecore/gozar?style=flat-square&color=6E6E6E" alt="AGPL-3.0 License">
  </a>
  <a href="https://www.rust-lang.org">
    <img src="https://img.shields.io/badge/rust-edition%202024-F08700?style=flat-square&logo=rust&logoColor=white" alt="Rust Edition 2024">
  </a>
  <a href="https://github.com/theholecore/thehole">
    <img src="https://img.shields.io/badge/core-thehole%20v0.2.0-007BB5?style=flat-square" alt="Paired Core">
  </a>
  <a href="https://github.com/theholecore/gozar/stargazers">
    <img src="https://img.shields.io/github/stars/theholecore/gozar?style=flat-square&color=6E6E6E" alt="GitHub Stars">
  </a>
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>فارسی</strong> · <a href="https://theholecore.github.io/fa/">وب‌سایت و مستندات</a> · <a href="https://github.com/theholecore/gozar/releases">انتشارها</a>
</p>

<p align="center">
  <img src=".github/assets/showcase.png" alt="نمایش محیط پنل گذر — روتینگ، کاربران، پورتال فارسی و صفحه ورود" width="920">
</p>

---

## فهرست مطالب

- [معرفی](#معرفی)
- [تصاویر محیط پنل](#تصاویر-محیط-پنل)
- [معماری](#معماری)
- [قابلیت‌های کلیدی](#قابلیت‌های-کلیدی)
- [شروع سریع](#شروع-سریع)
- [Split-IP در ساخت توسعه](#split-ip-در-ساخت-توسعه)
- [سازگاری با هسته](#سازگاری-با-هسته)
- [ساخت و راستی‌آزمایی](#ساخت-و-راستی‌آزمایی)
- [مستندات و نقشه راه](#مستندات-و-نقشه-راه)
- [امنیت و مشارکت](#امنیت-و-مشارکت)
- [لایسنس و منبع](#لایسنس-و-منبع)

---

## معرفی

**گذر (`Gozar`)** یک کنترل‌پلین خودمیزبان و memory-safe به زبان **Rust** (`axum`، `tokio`، `sqlx` با SQLite WAL) همراه با رابط وب داخلی **React 19 + TypeScript + Vite** است. این پنل برای مدیریت کاربران، سهمیه ترافیک، ناوگان چندنودی، روتینگ و اوت‌باندهای یکپارچه، هاست‌ها، سابسکریپشن‌ها و رله اختیاری Cloudflare Worker روی هسته [**thehole**](https://github.com/theholecore/thehole) طراحی شده است.

> **مرز معماری:** گذر فقط روی کنترل دسترسی، مدیریت ناوگان، روتینگ و حسابداری تمرکز دارد. فروش، پرداخت، کیف‌پول و ربات فروشگاه باید در سرویس مستقل و از طریق Provisioning API متصل شوند.

---

## تصاویر محیط پنل

<details>
<summary>مشاهده اسکرین‌شات‌های تمام‌اندازه</summary>

| روتینگ و اوت‌باند یکپارچه (اسکوپ نود) | مدیریت کاربران و سهمیه |
| :---: | :---: |
| <img src=".github/assets/screenshot-routing.png" alt="Routing &amp; Outbounds" width="460"> | <img src=".github/assets/screenshot-users.png" alt="Clients &amp; Quotas" width="460"> |
| **پورتال عمومی فارسی (RTL)** | **صفحه ورود و Passkey** |
| <img src=".github/assets/screenshot-portal-fa.png" alt="Persian RTL Public Portal" width="460"> | <img src=".github/assets/screenshot-login.png" alt="Login Screen" width="460"> |

</details>

---

## معماری

```mermaid
flowchart LR
    U["Client Apps / Portal"] -->|"HTTPS /sub &amp; /portal"| P["Gozar Control Plane"]
    U -->|"WSS / XHTTP / REALITY"| E["Edge Nodes (thehole + gozar-agent)"]
    CF["Cloudflare Worker (optional WSS)"] -->|"Origin TLS + Header Auth"| E
    P <-->|"Lease Sync &amp; Ledger Snapshots"| E
    P --- DB[("SQLite WAL + AES-256-GCM Vault")]
    E --- LD[("THEHOLE_LEDGER (SQLite)")]
```

---

## قابلیت‌های کلیدی

### ناوگان، حسابداری و پایداری
- **دفتر کل ضدکرش SQLite (`THEHOLE_LEDGER`):** صدور مجوزهای زمان‌دار (Lease) با رزرو اتمی سهمیه، تایید مصرف واقعی، ردیابی بایت‌های `unsettled` و زنجیره سیاست (Policy Chain).
- **مدیریت نودهای ریموت (`gozar-agent`):** پین‌کردن IP/CIDR مجاز نود (`allowed_ips_json` با ثبت لاگ `agent.ip_rejected`)، چرخش یک‌کلیکی کلید `edge:<node_id>` و قطع خودکار دسترسی در صورت انقضای Lease.
- **پخش مرحله‌ای و پایش سلامت:** بازبینی Staged Rollout، پروب مسیر و دیسپچر هشدار با Cooldown (`node_offline`، `node_quota`، `user_expired`، `user_limited`، `admin_login_failed`).

### روتینگ، اوت‌باند و پروتکل‌ها
- **Ledger Routing و Outbounds با اسکوپ نود:** تعیین شفاف نود هدف (`همه نودها` یا نودهای خاص)، انتخاب چندتایی Inbound، فرم ویژوال Rule Builder بدون نیاز به JSON خام، Presetهای یک‌کلیکی و ایمپورت از لینک (`vless://` و `hy2://`).
- **پشتیبانی از بیش از ۲۰ پروتکل از طریق `thehole`:** `VLESS` (ورکر رسمی REALITY، رمزنگاری پساکوانتومی `mlkem768x25519plus`، `XHTTP` و `Split-IP`)، `VMess`، `Trojan`، `Shadowsocks 2022`، `Hysteria 1/2` (Salamander و Port Hopping)، `TUIC v5`، `AnyTLS`، `Naive`، `ShadowTLS`، `WireGuard`، `MASQUE`، تونل‌های DNS و `FinalMask`.
- **رله اختیاری Cloudflare Worker over WSS:** مدیریت کامل ورکر از داخل پنل (`worker/README.md`) متصل به یک Origin ثابت HTTPS.

### کاربران، هاست‌ها و سابسکریپشن
- **مدیریت کاربر:** یادداشت کاربر (CRUD، جستجو، بکاپ/بازیابی)، مودال ۴تب (`Subscription & QR`، `Devices (HWID)`، `Fetch History`، نمودار ترافیک `24h`/`7d`/`30d` با پاکسازی خودکار بالای ۳۵ روز)، فیلترهای هم‌زمان و خروجی امن CSV/JSON.
- **هاست‌ها و سابسکریپشن چندفرمتی:** تنظیمات Mux و TLS Fragment به‌ازای هر Host (در `xray`، `singbox` و لینک VLESS)، مرتب‌سازی اولویت با Drag &amp; Drop، ابزار پیش‌نمایش چندفرمتی و پورتال دوزبانه فارسی/انگلیسی (RTL) همراه با ۸ دیپ‌لینک کلاینت.

### امنیت و تجربه کاربری
- **احراز هویت سخت‌سازی‌شده:** هش Argon2id، Passkey/WebAuthn و TOTP 2FA، محافظت CSRF، کنترل دسترسی RBAC (شامل کلیدهای محدود `provisioning`) و گاوصندوق رمزنگاری‌شده AES-256-GCM.
- **رابط تمام‌آفلاین:** ادیتور Monaco باندل‌شده محلی (`worker-src 'self' blob:`)، پشتیبانی کامل فارسی (RTL) و انگلیسی (LTR) و بیلد code-split داخل باینری Rust.

---

## شروع سریع

### ۱. نصب از آرشیو ریلیز (Linux x86_64)

فایل‌های `gozar-v0.3.0-linux-x86_64.tar.gz` و `SHA256SUMS` را از [صفحه Releases](https://github.com/theholecore/gozar/releases/tag/v0.3.0) دریافت کنید (نیازمند glibc 2.39+):

<div dir="ltr">

```bash
sha256sum --strict -c SHA256SUMS
tar -xzf gozar-v0.3.0-linux-x86_64.tar.gz
bash gozar-v0.3.0-linux-x86_64/install.sh
```

</div>

پیش از راه‌اندازی عملیاتی، [RELEASE.md](RELEASE.md) را برای راهنمای بازیابی، تنظیم دفتر کل و محدودیت‌های qualification بخوانید.

### ۲. استقرار با Docker / RustOps

<div dir="ltr">

```bash
cp .env.example .env
docker compose up -d
```

</div>

راهنمای کامل استقرار کانتینری، شبکه خصوصی، والیوم ماندگار و نودهای ریموت در [RUSTOPS.md](RUSTOPS.md) آمده است.

---

## Split-IP در ساخت توسعه

در حالت دو نود، پورت، مسیر، Host، هویت TLS یا REALITY، پدینگ و XMUX هر سمت جدا تنظیم می‌شوند. [راهنمای فارسی](docs/split-ip-fa.md) و [نمونه‌ها و آزمون محلی](docs/split-ip.md) را ببینید. این تغییرات هنوز منتشر نشده‌اند و به ارتقای هماهنگ پنل، عامل‌ها و هسته‌ها نیاز دارند. جدول زیر مربوط به نسخه‌های قبلی است.

## سازگاری با هسته

| نسخه Gozar | شاخه | هسته سازگار `thehole` | توضیحات |
| :--- | :--- | :--- | :--- |
| [`v0.3.0`](https://github.com/theholecore/gozar/releases/tag/v0.3.0) | `master` | [`v0.2.0`](https://github.com/theholecore/thehole/releases/tag/v0.2.0) | روتینگ و اوت‌باند یکپارچه با اسکوپ نود، تنظیمات Mux/Fragment روی هاست، پیش‌نمایش چندفرمتی و پشتیبانی اختیاری Cloudflare Worker WSS. |
| [`v0.2.0`](https://github.com/theholecore/gozar/releases/tag/v0.2.0) | `master` | [`v0.2.0`](https://github.com/theholecore/thehole/releases/tag/v0.2.0) | نسخه پایه جفت‌شده با ورکر REALITY و دفتر کل SQLite. |

---

## ساخت و راستی‌آزمایی

<div dir="ltr">

```bash
export CARGO_PROFILE_RELEASE_LTO=thin CARGO_PROFILE_RELEASE_CODEGEN_UNITS=8
pnpm --dir web install --frozen-lockfile
pnpm --dir web run build
cargo build --workspace --locked --release
cargo test --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
bash packaging/package-release.sh
```

</div>

---

## مستندات و نقشه راه

وب‌سایت رسمی و مستندات کامل دوزبانه (فارسی و انگلیسی) در **[https://theholecore.github.io/fa/](https://theholecore.github.io/fa/)** در دسترس است.

| سند | توضیح |
| :--- | :--- |
| [theholecore.github.io/fa](https://theholecore.github.io/fa/) | صفحه اصلی و پورتال مستندات رسمی دوزبانه (فارسی RTL / انگلیسی) |
| [docs/getting-started.md](docs/getting-started.md) | نصب از آرشیو ریلیز، استقرار Docker/RustOps، دستورات CLI و اولین ورود |
| [docs/roadmap/README.md](docs/roadmap/README.md) | نقشه راه کامل مهندسی (موج‌های ۰ تا ۳: هاردنینگ، Xray v26/SRR/QC، ناوگان/Smart IP Limit و ارتقای `thehole`) |
| [RUSTOPS.md](RUSTOPS.md) | ساخت ایمیج، شبکه خصوصی و استقرار RustOps |
| [RELEASE.md](RELEASE.md) | راه‌اندازی managed ledger، بازیابی و محدودیت‌های تست |
| [راهنمای فارسی](docs/split-ip-fa.md) و [نمونه‌های JSON](docs/split-ip.md) | راهنمای Split-IP با XHTTP، TLS و REALITY |
| [worker/README.md](worker/README.md) | راهنمای Cloudflare Worker over WSS |
| [docs/api-reference.md](docs/api-reference.md) | مستندات REST و Provisioning API |
| [docs/configuration-env.md](docs/configuration-env.md) | مرجع متغیرهای محیطی سرور و ایجنت |
| [docs/security-auth.md](docs/security-auth.md) | احراز هویت، RBAC، Passkey، TOTP و فایروال `nftables` |

---

## امنیت و مشارکت

- **گزارش آسیب‌پذیری امنیتی:** issue عمومی باز نکنید؛ از طریق [GitHub Security Advisories](https://github.com/theholecore/gozar/security/advisories/new) محرمانه گزارش دهید ([SECURITY.md](SECURITY.md)).
- **مشارکت:** پیش از ارسال PR، فایل‌های [CONTRIBUTING.md](CONTRIBUTING.md) و [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) را مطالعه کنید.

---

## لایسنس و منبع

منتشرشده تحت لایسنس **GNU Affero General Public License v3.0** ([LICENSE](LICENSE)).

گذر یک فورک عمومی از [Didvan](https://github.com/Zurvan-Core/Didvan) برای هسته [thehole](https://github.com/theholecore/thehole) است و تحت AGPL-3.0 توسعه داده می‌شود.

</div>
