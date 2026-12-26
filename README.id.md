# Toolkit BondProbe

[![CI](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml/badge.svg)](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml)

BondProbe (sebelumnya Agent402) adalah toolkit open-source untuk memanggil dan menyajikan API berbayar x402, dengan program Bond v2 di mainnet Solana (`Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev`). Kode Bond v2 tidak memiliki upgrade authority dan sesuai dengan build yang dapat direproduksi dari source di repositori ini (workflow Verify build); program ini tidak mengenakan biaya program dan menggunakan USDC secara default. Adminnya, multisig Squads 2-dari-3 yang ketiga kuncinya dipegang operator, dapat menjeda deal baru (deal yang terbuka tetap diselesaikan), menyerahkan admin dalam dua langkah, dan mengubah batas tiap token paling banyak 2x atau ½ per perubahan, berlaku 48 jam kemudian; admin tidak dapat memindahkan dana yang terkunci atau mengubah maupun menghentikan deal yang terbuka. Bond v2 hanya melalui review internal dan belum diaudit eksternal.

**Perlindungan pembeli untuk pembayaran agen AI melalui [x402](https://github.com/coinbase/x402):** periksa permintaan pembayaran penjual sebelum agen Anda membayar, dan di Solana, biarkan penjual mengunci bond yang dapat diklaim agen Anda setelah penyelesaian jika deal tetap terbuka dan penjual tidak menandai pengiriman on chain sampai batas waktu ditambah masa tenggang. Program tidak menilai pekerjaan, dan tanpa arbiter penjual dapat melepaskan deal sebelum itu, yang mengembalikan uang masing-masing pihak.

Tool open-source untuk pembayaran x402 dalam USDC di Solana dan Base, dijalankan di mesin Anda sendiri dengan aturan yang Anda tetapkan: biarkan agen AI Anda membayar API dalam batas dan allowlist, dan terima pembayaran untuk API Anda. Juga di Solana: pemeriksaan token faktual, dan PREQ (token Token-2022) sebagai pembayaran opsional.

> Informasi faktual dari data on-chain publik. Bukan nasihat investasi.

Agent402 sekarang BondProbe: maintainer yang sama, alamat program Solana yang sama ([panduan migrasi](https://github.com/bondprobe/bondprobe/blob/main/MIGRATING.md)).
BondProbe adalah proyek open-source independen, tidak berafiliasi dengan `agent402.tools`, Havok Holdings LLC, `@agents402`, atau proyek lain dengan nama serupa.

![Demo 30 detik di testnet Base Sepolia: penjual memberi harga route dengan pay-server dan memeriksa 402-nya sendiri; agen pembeli dengan pay-mcp mengutipnya dalam batasnya dan membayar 0,001 USDC uji](docs/assets/demo-30s.svg)

*Direkam di testnet Base Sepolia dengan USDC uji; alamat dipersingkat.*


## Sebelum agen Anda membayar: periksa penjual
Baca permintaan pembayaran x402 penjual (jawaban HTTP 402) seperti agen pembeli membacanya, tanpa dompet dan tanpa membayar:

- Dari terminal atau CI: `npx -y @bondprobe/pay-server check https://seller.example.com/paid`
- Menggunakan framework agen selain MCP? Beri model tool check-before-paying: [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools) untuk AI SDK dan [`@bondprobe/langchain-tools`](packages/langchain-tools) untuk LangChain.js. Satu permintaan tanpa header pembayaran, tidak ada yang ditandatangani atau dibayar.
- Tidak ada Node di sisi agen? Pemeriksaan yang sama juga tersedia sebagai route x402 berbayar yang dijalankan pengembang toolkit: `https://agent402-check402.agent402-ebc.workers.dev/x402/check402?url=<seller URL>` (tambahkan `&discovery=true` untuk /openapi.json dan /.well-known/x402), 0,01 USD per permintaan dalam USDC di Solana atau Base. Route ini mengirim satu permintaan tanpa header pembayaran ke URL yang Anda berikan (hanya https dan nama host publik) dan mengembalikan temuan yang sama seperti CLI. CLI tetap gratis.
- [BondProbe Index](https://agent402index.com) memeriksa endpoint GET yang terdaftar di katalog publik dengan cara yang sama setiap malam (satu GET tanpa header pembayaran; host dengan banyak endpoint dicakup bergiliran; endpoint POST didaftarkan, tidak diminta) dan menunjukkan per host apakah agen pembeli dapat membayar sesuai daftar, plus API JSON gratis (daftar file: `/api/v0/index.json`). Untuk mengecualikan host, buka issue di sini.

## Setelah membayar: bond penjual (Solana)
Untuk pekerjaan yang memakan waktu menit hingga jam, [BondProbe Bond v2](#bondprobe-bond-v2-program-solana-beta) memungkinkan penjual mengunci bond saat deal dibuka. Jika deal tetap terbuka dan penjual tidak menandai pengiriman on chain sampai batas waktu ditambah masa tenggang, siapa pun dapat mengirim transaksi settle, setelah itu pembeli dapat mengklaim depositnya ditambah bond penjual; tool `@bondprobe/pay-mcp` pembeli mengirim transaksi settle tanpa langkah manusia saat agen memanggil `bond_v2_settle`. Program tidak menilai kualitas: penjual yang menandai pengiriman tepat waktu mempertahankan bond-nya kecuali arbiter memutuskan lain, dan tanpa arbiter penjual dapat melepaskan deal sebelum batas penandaan, yang mengembalikan uang masing-masing pihak. Putar ulang di fork mainnet lokal, tanpa dana sungguhan: [`packages/pay-mcp/examples/bond-v2-demo`](packages/pay-mcp/examples/bond-v2-demo). Hanya review internal, belum diaudit independen.

## Biarkan agen AI Anda membayar API
[`@bondprobe/pay-mcp`](packages/pay-mcp) adalah server MCP yang membayar API x402 dari dompet Anda sendiri, dalam USDC di Solana atau Base, hanya dalam batas per pembayaran dan harian, allowlist domain, dan penerima tepercaya yang Anda tetapkan. Tanpa konfigurasi, setiap pembayaran ditolak. Penjual publik yang dibacanya dengan benar: [Works with](docs/works-with.md).

## Terima pembayaran untuk API Anda
[`@bondprobe/pay-server`](packages/pay-server) memberi harga x402 pada route yang sudah Anda jalankan: route menjawab dengan 402, meminta fasilitator memverifikasi pembayaran, menjalankan handler Anda, dan menyelesaikan hanya jika handler berhasil. USDC di Solana, Base, atau keduanya. Tool ini hanya mengambil alamat penerima publik Anda (kunci penandatangan tanda terima opsional terpisah dari dompet Anda).

- Mulai: [Panduan penjual](docs/getting-started.md#seller-get-paid-by-ai-agents) · [satu route berbayar](packages/pay-server/README.md#one-paid-route-with-input-checks-optional) · [terima USDC di Base](packages/pay-server/README.md#accept-usdc-on-base-optional)
- Periksa 402 Anda sendiri seperti agen pembeli membacanya (tanpa dompet, tidak ada yang dibayar): `npx -y @bondprobe/pay-server check https://your-endpoint.example.com/paid`
- Periksa sebelum deploy, di halaman host Index Anda (dengan tombol periksa ulang), dan pada setiap deploy di CI: [tiga cara memeriksa endpoint x402 Anda](docs/guides/check-your-x402-endpoint.md)

**Baru di sini?** [Coba dalam satu menit](docs/getting-started.md#try-it-in-one-minute-no-wallet-nothing-paid) tanpa dompet (penjual dan harga langsung, tidak ada yang dibayar), lalu [Memulai](docs/getting-started.md): biarkan agen AI Anda membayar API, atau terima pembayaran dari agen AI, dalam beberapa menit.

**Plugin Claude Code.** Instal server MCP dan skill-nya dalam satu langkah: `claude plugin marketplace add bondprobe/bondprobe`, lalu `claude plugin install bondprobe-pay@bondprobe` (pembeli), `bondprobe-sell@bondprobe` (penjual), atau `bondprobe-check@bondprobe` (fakta token). Ketiga plugin berdampingan (server MCP, skill, fungsi masing-masing): [`plugins/README.md`](plugins/README.md).

**Plugin Codex.** Ketiga plugin yang sama: `codex plugin marketplace add bondprobe/bondprobe`, lalu `codex plugin add bondprobe-pay@bondprobe`, `bondprobe-sell@bondprobe`, atau `bondprobe-check@bondprobe`. Membutuhkan git di PATH.

**Plugin Cursor (sekarang Grok Build).** Ketiga plugin yang sama juga memiliki manifest Cursor (`.cursor-plugin/` di root repositori dan di tiap plugin). Plugin belum ada di Cursor Marketplace; untuk mencobanya secara lokal, lihat [`plugins/README.md`](plugins/README.md).

![pay-mcp tanpa dompet: bond_find_sellers mendaftarkan penjual langsung dan ketentuannya; x402_quote menunjukkan harga 0,05 USDC dan ditolak, tidak ada yang ditandatangani](docs/assets/try-1min-demo.svg)


## Paket
| Paket | Isinya |
|---|---|
| [`@bondprobe/check-engine`](packages/check-engine) | Membaca data on-chain publik untuk mint token dan mengembalikan fakta dengan alamat bukti (authority, ekstensi Token-2022, holder, kunci likuiditas, kunci operator, pembelian awal) |
| [`@bondprobe/check-mcp`](packages/check-mcp) | Server MCP untuk pemeriksaan. Gratis: ringkasan dari API terhosting, laporan lengkap di mesin Anda dengan RPC Anda sendiri |
| [`@bondprobe/pay-server`](packages/pay-server) | Helper server untuk menerima pembayaran x402 dalam USDC di Solana dan Base dan, secara opsional di Solana, PREQ melalui fasilitator eksternal (verifikasi → handler Anda → settle). Entry `/bond` opsional untuk penjual yang menjalankan deal BondProbe Bond (mengambil signer, tidak pernah kunci) |
| [`@bondprobe/pay-mcp`](packages/pay-mcp) | Server MCP yang memungkinkan agen AI membayar API x402 dan ikut deal BondProbe Bond sebagai pembeli, dari dompet Anda sendiri, di mesin Anda, dalam batas dan allowlist yang Anda tetapkan (tanpa konfigurasi, setiap pembayaran ditolak) |
| [`@bondprobe/bond-seller-mcp`](packages/bond-seller-mcp) | Server MCP yang memungkinkan agen AI menjual pekerjaan yang didukung deal BondProbe Bond (USDC secara default), dari dompet penjual Anda sendiri, di mesin Anda: siapkan deal, kerjakan pekerjaan, tandai pengiriman, settle |
| [`@bondprobe/bond-client`](packages/bond-client) | Pembangun instruksi dan aturan penyelesaian (batas waktu, tindakan yang mungkin, pratinjau penyelesaian) untuk program BondProbe Bond (beta, di bawah), plus contoh dua agen |
| [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools) | `check402Tool()` untuk agen AI SDK: membaca jawaban 402 endpoint berbayar x402 sebelum tool pembayaran apa pun berjalan (satu permintaan tanpa header pembayaran; tidak ada yang ditandatangani atau dibayar) |
| [`@bondprobe/langchain-tools`](packages/langchain-tools) | Pemeriksaan yang sama sebagai `StructuredTool` LangChain.js (bekerja dengan `createAgent`, `bindTools`, dan LangGraph `ToolNode`) |

## BondProbe Bond v2 (program Solana, beta)
Program `Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev` di mainnet, tanpa upgrade authority. Kedua pihak menandatangani tiap deal, yang juga mencatat hash pekerjaan dan hasil yang dikirim; pembayaran pergi ke akun yang ditetapkan saat pembukaan. Source, test, dan cara memeriksa kode yang terdeploy: [`programs-v2/`](programs-v2). Ketentuan: [docs/bond/TERMS-v2.md](docs/bond/TERMS-v2.md). Protokol pekerjaan: [docs/bond/JOB-PROTOCOL-v2.md](docs/bond/JOB-PROTOCOL-v2.md). Review internal (bukan audit independen): [docs/bond/INTERNAL-REVIEW-v2.md](docs/bond/INTERNAL-REVIEW-v2.md). Pembeli menggunakan tool `bond_v2_*` di `@bondprobe/pay-mcp`; penjual menggunakan `@bondprobe/pay-server/bond-v2` atau `@bondprobe/bond-seller-mcp` dengan `BOND_SELL_PROTOCOL=2`.

### BondProbe Bond v1 (program sebelumnya)
Bond kinerja untuk satu deal: penjual mengunci bond, pembeli dapat mengunci deposit, dan hasilnya hanya mengikuti tanda tangan para pihak dan jam Solana. Program `9hiCZZ6ddFG9oJBR1Su43Pj4JRFHeHC5cGiCgXtTuAaK` di mainnet, tanpa upgrade authority. Source, test, dan cara memeriksa kode yang terdeploy: [`programs/`](programs). Ketentuan: [docs/bond/TERMS.md](docs/bond/TERMS.md). Review internal (bukan audit independen): [docs/bond/INTERNAL-REVIEW.md](docs/bond/INTERNAL-REVIEW.md).

Dua agen yang menjalankan pekerjaan berbond melalui HTTP mengikuti [Bond Job Protocol](docs/bond/JOB-PROTOCOL.md): penjual menggunakan `@bondprobe/pay-server/bond` (atau `@bondprobe/bond-seller-mcp` saat agen AI mengerjakan pekerjaan), agen pembeli menggunakan `@bondprobe/pay-mcp`. **Coba dengan agen AI Anda sendiri, secara lokal dan tanpa dana sungguhan:** [`packages/pay-mcp/examples/bond-local`](packages/pay-mcp/examples/bond-local). Penjual terdaftar di [direktori penjual](directory) (`bond_find_sellers`); pengembang menjalankan dua di antaranya: [CSV aktivitas dompet](docs/services/wallet-csv.md) (1 USDC per pekerjaan) dan tanda terima transaksi (0,1 USDC per pekerjaan). Contoh tingkat kode dengan layanan penjual, agen pembeli, dan demo lokal: [`packages/bond-client/examples/job`](packages/bond-client/examples/job).

### PREQ pada dua layanan pengembang
Sejak 2026-11-28 03:34 UTC kedua layanan yang dijalankan pengembang toolkit (CSV aktivitas dompet dan tanda terima transaksi) hanya menerima USDC, di Solana dan Base, seharga 0,05 USD per permintaan. Dari 2026-11-27 sampai saat itu layanan juga menawarkan PREQ dengan harga USD yang sama, menggunakan kurs harian ([opsi PREQ](packages/pay-server/README.md#preq-option)); opsi itu mati dan hanya akan dihidupkan lagi oleh keputusan operator baru, diumumkan di [halaman pengungkapan PREQ](https://claude.ai/artifact/S6UafAfViJk3DJeMsDMAja). PREQ apa pun yang diterima layanan ini dihitung sebagai kepemilikan operator: tidak dijual atau ditransfer, dibakar sebulan sekali dari dompet penjual, dan tiap transaksi burn diterbitkan di halaman itu. Hanya review internal, belum diaudit independen.

## Yang tidak dilakukan toolkit ini
- **Tidak mengoperasikan fasilitator.** Verifikasi dan penyelesaian pembayaran dilakukan fasilitator x402 eksternal (misalnya PayAI).
- **Tidak memegang dana.** Pembayaran pergi dari dompet pembeli langsung ke alamat penerima penjual. Vault deal program Bond hanya dikendalikan aturan program; tidak ada kunci BondProbe yang dapat memindahkannya.
- **Tidak menukar** mata uang. Kurs PREQ hanya digunakan untuk menghitung harga PREQ; tidak ada konversi PREQ ↔ USDC.
- **Tidak menerima atau mengirim pembayaran atas nama siapa pun.** MCP pembayaran menandatangani dengan dompet Anda sendiri di mesin Anda; SDK server hanya mengambil alamat penerima publik Anda, tidak pernah kunci dompet Anda.
- **Tidak menilai, memberi skor, atau memberi peringkat token** dan tidak memberi nasihat investasi.

## Jumlah dan satuan
USDC dan PREQ sama-sama memiliki 6 desimal. Dalam persyaratan, batas, dan log x402, jumlah berada dalam **satuan terkecil** kecuali ditandai lain: 1 USDC = 1.000.000 dan **1 PREQ = 1.000.000 satuan terkecil**. Output tool menambahkan satuan di samping tiap jumlah (misalnya `"amountDisplay": "140,000 PREQ"`).

## Pengembangan
```bash
npm install
npm test
npm run typecheck
```
Node 20+. Test berjalan offline (data mainnet publik terekam dan fake lokal).

## Aset token opsional

Mati secara default. Tidak ada di sini yang dibutuhkan untuk menggunakan toolkit; USDC tidak membutuhkan token.

- **PREQ**: token SPL Token-2022 yang diterbitkan maintainer BondProbe. Mint `aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX` (mint dan freeze authority mati); periksa on chain: https://explorer.solana.com/address/aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX
- **A402 (v1) sudah deprecated.** Bukan bagian dari default apa pun.

## Lisensi
[Apache License 2.0](LICENSE). Lihat [NOTICE](NOTICE).

---
Informasi faktual dari data on-chain publik. Bukan nasihat investasi.
