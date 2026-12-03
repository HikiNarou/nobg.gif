<div align="center">

<img src="docs/banner.png" alt="nobg.gif: hapus latar GIF dan video dengan tepi halus, animasi tetap utuh" width="100%">

[![CI](https://github.com/HikiNarou/nobg.gif/actions/workflows/ci.yml/badge.svg)](https://github.com/HikiNarou/nobg.gif/actions/workflows/ci.yml)
[![Demo](https://img.shields.io/badge/demo-live-ff2e7e)](https://hikinarou.github.io/nobg.gif/)
[![Privasi](https://img.shields.io/badge/privasi-100%25%20di%20browser-06222e)](#privasi)
[![Input](https://img.shields.io/badge/input-GIF%20%C2%B7%20WebP%20%C2%B7%20APNG%20%C2%B7%20MP4%20%C2%B7%20WebM%20%C2%B7%20MOV-0b3040)](#dari-video)
[![Ekspor](https://img.shields.io/badge/ekspor-GIF%20%C2%B7%20WebP%20%C2%B7%20WebM%20%C2%B7%20MP4-0b3040)](#format-ekspor)
[![Core](https://img.shields.io/badge/core-tanpa%20dependensi-2f7bff)](src/core.js)

**[Coba langsung »](https://hikinarou.github.io/nobg.gif/)** · [Dari video](#dari-video) · [Cara kerja](#cara-kerja) · [Hasil uji](#hasil-uji) · [Pengembangan](#pengembangan) · [Changelog](CHANGELOG.md)

</div>

**nobg.gif** menghapus latar belakang GIF animasi di setiap frame dengan tepi halus tanpa halo. Urutan frame, durasi tiap frame, dan loop aslinya tetap sama persis. Klip video MP4, WebM, atau MOV juga bisa langsung dijadikan animasi transparan. Hasilnya bisa diekspor ke GIF transparan, WebP animasi, WebM dengan kanal alfa, atau MP4. Semua berjalan di browser: tidak ada server, tidak ada unggahan, dan tidak ada akun.

## Sebelum dan sesudah

| Asli | Hasil nobg.gif | File transparan yang diekspor |
|:---:|:---:|:---:|
| <img src="docs/demo-sebelum.gif" width="240" alt="GIF asli berlatar putih"> | <img src="docs/demo-sesudah.gif" width="240" alt="Hasil di atas latar kotak-kotak"> | <img src="docs/demo-transparan.gif" width="240" alt="GIF transparan hasil ekspor"> |
| latar putih | kotak-kotak = area transparan | ganti tema GitHub untuk melihat transparansinya |

### Tepi bersih, bukan tepi bergerigi

Penghapusan warna biasa membuang setiap piksel yang mirip warna latar. Akibatnya tepi jadi bergerigi dengan sisa halo putih, dan bagian subjek yang kebetulan berwarna sama (di sini: mata putih) ikut berlubang. nobg.gif menghitung ulang setiap piksel tepi sebagai campuran warna subjek dan latar, lalu membuang sisa warna latarnya.

<img src="docs/perbandingan-halo.png" alt="Perbandingan tepi di latar gelap: penghapusan warna biasa meninggalkan halo putih dan melubangi mata; nobg.gif bersih" width="100%">

## Fitur

- **Tiga metode yang dipilih otomatis**
  - *Warna tepi*: menghapus latar yang tersambung ke tepi gambar. Warna serupa di dalam subjek tetap aman.
  - *Semua serupa*: menghapus juga latar yang terlihat lewat celah atau lubang subjek.
  - *Latar statis*: untuk GIF dari video dengan kamera diam. Latar dihitung dari median semua frame.
- **Matting tepi dan dekontaminasi warna.** Alfa sub-piksel yang akurat, tanpa fringe putih atau hitam.
- **Perapihan.** Geser tepi, feather, hapus bintik, tutup lubang, pertajam yang sadar alfa, bersihkan noise dithering, skala 0,5–2×, dan mode pixel art.
- **Kuas koreksi.** *Pertahankan* dan *Hapus*, untuk semua frame atau satu frame saja, dengan urungkan. Coretan Pertahankan juga menjadi pembatas yang mencegah latar "bocor" lewat celah garis luar.
- **Pratinjau pembanding.** Garis geser sebelum/sesudah, tampilan berdampingan, latar kotak-kotak/putih/hitam/warna bebas, zoom sampai 4×, dan timeline yang lebar ruasnya sesuai durasi frame.
- **Verifikasi otomatis.** Setiap file yang diekspor dibaca ulang dan dicek jumlah frame, durasi, loop, dan transparansinya sebelum bisa diunduh.
- **Tidak membekukan halaman.** Pemrosesan frame dan encoder GIF berjalan di 1–4 Web Worker sesuai jumlah inti CPU, sehingga pratinjau tetap lancar dan **Batal** langsung berhenti. Jika Worker diblokir (misalnya oleh CSP), aplikasi otomatis kembali ke thread utama.
- **Aman untuk file besar.** Batas ukuran file, sisi gambar, jumlah frame, dan total piksel dicek sebelum memori besar dipakai, lalu dijelaskan dalam pesan yang jelas (lihat [Batasan](#batasan)).

### Dari video

<img src="docs/screenshot-video.png" alt="Jendela Muat video: durasi dan resolusi, waktu mulai dan selesai, pilihan fps, serta perkiraan jumlah frame dan memori" width="100%">

- **MP4, WebM, dan MOV** (juga MKV) dibuka lewat tombol, seret & lepas, atau tempel. Video dikenali dari jenis file atau dari isi awalnya (`ftyp` untuk MP4/MOV, `1A 45 DF A3` untuk WebM/MKV).
- **Pilih potongannya dulu.** Jendela kecil menampilkan durasi dan resolusi, lalu Anda memilih waktu mulai, waktu selesai, dan 10/12/15/20/24 fps (bawaan: 5 detik pertama, 15 fps). Perkiraan jumlah frame dan memori langsung diperbarui.
- **Hemat memori.** Hanya frame di rentang itu yang di-decode lewat WebCodecs, dan tiap frame langsung diperkecil saat digambar ke canvas, jadi video 4K tidak pernah disimpan dalam ukuran penuh. Kemajuan tampil per frame, dan **Batal** atau Esc berhenti tanpa mengubah file yang sedang terbuka.
- **Alur yang sama dengan GIF.** Setelah dimuat, deteksi latar otomatis, pratinjau, kuas, dan keempat format ekspor langsung bisa dipakai. Video WebM VP9 dengan kanal alfa tetap transparan.

### Format ekspor

| Format | Transparansi | Detail |
|---|---|---|
| **GIF** | 1-bit | Encoder sendiri: palet per frame atau global (32–256 warna), dithering Floyd–Steinberg opsional, frame dipangkas ke area subjek, durasi dan loop disalin persis. |
| **WebP** | penuh | Tiap frame dicoba lossy dan lossless, lalu yang lebih kecil dipakai. Frame dipangkas ke area subjek dan disusun oleh muxer RIFF sendiri. |
| **WebM** | penuh (VP9 alfa) | Lewat WebCodecs. Transparan di Chrome, Edge, dan Firefox. Bisa diputar ulang 1–10×. |
| **MP4** | – | H.264 dengan warna latar pengganti pilihan Anda (putih, hitam, chroma hijau/biru, atau bebas). |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img src="docs/screenshot.png" alt="Tampilan nobg.gif: pratinjau sebelum/sesudah dan panel pengaturan" width="100%">
</picture>

## Mulai

- **Online:** buka **https://hikinarou.github.io/nobg.gif/**.
- **Offline:** unduh [`dist/index.html`](dist/index.html) lalu buka dengan klik dua kali. Seluruh aplikasi ada di satu file HTML.

Lalu:

1. Pilih GIF atau video, seret ke halaman, atau tempel dengan Ctrl+V. File WebP dan PNG animasi juga bisa dibuka. Untuk video, pilih rentang waktu dan fps, lalu klik **Muat**.
2. Periksa tepi di pratinjau. Ganti latar ke hitam atau putih dan zoom 2× atau 4×.
3. Bila perlu, atur toleransi dan tepi, atau gunakan kuas koreksi.
4. Pilih format, klik **Ekspor**, lalu **Unduh**. Nama hasilnya `nama-asli-nobg.gif` (atau `.webp`/`.webm`/`.mp4`).

<a id="privasi"></a>
> **Privasi.** File Anda tidak pernah meninggalkan perangkat. Satu-satunya permintaan jaringan adalah memuat modul video [mediabunny](https://mediabunny.dev) dari jsDelivr saat Anda membuka video atau mengekspor WebM/MP4. Video dibaca bertahap langsung dari disk, tidak diunggah ke mana pun.

## Cara kerja

```mermaid
flowchart LR
  A[GIF] --> B[Decoder LZW<br/>+ komposit disposal]
  V[MP4 · WebM · MOV] --> W[mediabunny + WebCodecs<br/>rentang + fps, diperkecil saat decode]
  B --> C{Metode}
  W --> C
  C -->|Warna tepi| D[Flood fill dari tepi<br/>jarak ΔE CIELAB]
  C -->|Semua serupa| E[Ambang ΔE global]
  C -->|Latar statis| F[Median antar-frame<br/>+ batas noise per piksel]
  D & E & F --> G[Bersihkan bintik<br/>& lubang kecil<br/>di Web Worker]
  G --> H[Matting tepi<br/>+ dekontaminasi warna]
  H --> I[Geser tepi · feather<br/>noise · skala · pertajam]
  I --> J[Encoder GIF]
  I --> K[Muxer WebP]
  I --> L[WebCodecs → WebM/MP4]
```

- **Jarak warna perseptual.** Kemiripan dengan latar diukur dengan ΔE di ruang warna CIELAB, bukan jarak RGB, sehingga toleransi bekerja konsisten di warna gelap maupun terang.
- **Matting tepi.** Untuk setiap piksel di pita tepi, warna latar lokal diambil dari tetangga latarnya, lalu dicari warna subjek terdekat yang paling menjelaskan piksel itu sebagai campuran keduanya. Proyeksi pada garis warna latar–subjek menghasilkan alfa, dan warna subjek direkonstruksi dengan `F = B + (C − B) / α`. Itulah yang menghilangkan halo. Untuk garis setipis rambut (tanpa piksel inti), pencampuran diarahkan ke warna kolinear terjauh.
- **Latar statis.** Plate latar adalah median luminansi dari maksimal 31 frame. Perbandingan dilakukan setelah blur 3×3 dan dikurangi batas noise per piksel (median jarak antar-frame), sehingga dithering dan palet GIF yang berkedip tidak meninggalkan bintik.
- **Video ke frame.** Waktu pengambilan frame dihitung dari rentang dan fps, lalu `CanvasSink` milik mediabunny men-decode hanya frame di titik-titik itu dan menggambarnya langsung dalam ukuran akhir. Durasi tiap frame disimpan dalam sentidetik dengan pembulatan kumulatif, sehingga total durasinya tepat (5 detik pada 15 fps = 75 frame, total 5,00 dtk). Rentang yang butuh lebih dari 1.000 frame diambil merata, jadi durasinya tetap.
- **Struktur animasi.** Encoder GIF menulis ulang nilai delay asli (dalam sentidetik) dan blok NETSCAPE apa adanya. Frame dipangkas ke kotak subjek dengan *disposal 2*, sehingga komposisinya identik dengan frame penuh. WebP dan video memakai durasi efektif yang sama dengan yang ditampilkan browser (delay 0–1 cs dibaca sebagai 100 ms).

## Hasil uji

Diukur dengan rangkaian uji di [`test/`](test), yang berjalan otomatis di CI setiap kali ada push.

| Pengujian | Hasil |
|---|---|
| Galat warna di tepi terhadap ground truth (subjek anti-alias di latar putih, lewat round trip GIF) | **0,76** vs 74,6 penghapusan warna biasa |
| Sisa halo di tepi | **0,47** vs 84,1 |
| Bagian subjek yang sewarna latar (mata putih) | utuh (alfa 255) vs berlubang |
| Decoder vs Pillow, 4 mode disposal + interlaced | 0 piksel berbeda |
| Kuantisasi palet, MAE pada gambar bergradasi | **3,37** vs 3,78–5,04 kuantisasi Pillow |
| Latar statis, GIF 60 frame 480×360 ber-dithering | ±5 px sisa latar per frame (dari 172.800), 0 lubang |
| Ekspor GIF/WebP/WebM/MP4: frame, durasi, loop, alfa | diverifikasi ulang dengan Pillow dan ffprobe |
| Hasil Web Worker vs thread utama | identik per byte; halaman tetap responsif saat memproses |
| Input video H.264 (MP4/MOV), VP9 (WebM), VP9 alfa | frame, durasi, trim, fps, batas 1.000 frame, Batal, dan pesan error diuji ujung ke ujung |

## Kompatibilitas

| | Chrome / Edge | Firefox | Safari |
|---|:---:|:---:|:---:|
| Proses + ekspor GIF | ✓ | ✓ | ✓ |
| Input video (WebCodecs) | ✓ | ✓ (versi baru) | sebagian |
| Ekspor WebP | ✓ | ✓ | – (encoder canvas belum ada) |
| Ekspor WebM / MP4 (WebCodecs) | ✓ | ✓ (versi baru) | sebagian |
| Pemutaran WebM transparan | ✓ | ✓ | – |

Kolom Chrome diuji otomatis di CI. Kolom lain mengikuti dukungan API masing-masing browser (canvas WebP, WebCodecs). Opsi yang tidak didukung otomatis dinonaktifkan, disertai keterangannya. Kodek video yang bisa dibaca juga tergantung browser: Chrome dan Edge membaca H.264, VP8, VP9, dan AV1, sedangkan HEVC tergantung perangkat keras. Jika kodeknya tidak didukung, pesan error menyebut nama kodeknya.

## Pengembangan

```bash
npm install                        # mediabunny + font untuk uji dan aset dokumentasi
pip install -r requirements.txt    # Pillow, numpy, Playwright
python3 build.py                   # src/ → dist/index.html (deterministik)
npm test                           # seluruh rangkaian uji (test/run_all.sh)
python3 scripts/docs_assets.py     # buat ulang gambar di docs/
```

```
src/core.js        pemrosesan murni tanpa DOM: GIF codec, kuantisasi, matting, resample, muxer WebP
src/app.js         antarmuka: input GIF/video, pratinjau, kontrol, kuas, Web Worker, ekspor, verifikasi, unduh
src/index.html     templat + CSS; build.py menyisipkan kedua skrip ke dist/index.html
test/              uji unit (Node), uji ujung ke ujung (Playwright), pemeriksaan output (Pillow/ffprobe)
scripts/           pembuat aset README
```

Ubah file di `src/`, lalu jalankan `python3 build.py`. CI menolak push jika `dist/index.html` tidak sesuai dengan sumbernya. Uji browser memakai Chrome di PATH, atau `CHROME_PATH=/path/ke/chrome`. Uji video butuh `ffmpeg` untuk membuat klip uji. Chromium bawaan Playwright tidak punya decoder H.264, jadi pakai Chrome atau Edge agar input H.264 ikut diuji.

## Batasan

- Latar yang ikut bergerak (kamera bergerak, video rumit) tidak dihapus otomatis. Gunakan kuas koreksi; kasus berat butuh model segmentasi AI.
- GIF hanya mengenal transparansi 1-bit. Untuk tepi semi-transparan, pakai WebP atau WebM, atau aktifkan *Lebur tepi ke warna latar tujuan* saat mengekspor GIF.
- Batas memori saat memuat (konstanta di awal `src/app.js`), semuanya dicek sebelum memori besar dipakai:
  - File gambar lebih dari 200 MB ditolak sebelum dibaca.
  - Lebar atau tinggi lebih dari 16.384 px ditolak.
  - Animasi lebih dari 1.000 frame hanya menyimpan setiap frame ke-N. Durasi frame yang dilewati digabung ke frame sebelumnya, jadi durasi total tetap.
  - Animasi yang sangat besar (lebih dari ±48 juta piksel total di semua frame) diperkecil resolusinya saat dimuat. Durasinya tetap.
- Input video:
  - Butuh WebCodecs dan koneksi ke jsDelivr untuk modul mediabunny. Tanpa keduanya, pesan error menjelaskan penyebabnya dan file yang sedang terbuka tetap aman.
  - Format selain MP4, WebM, MOV, dan MKV (misalnya AVI, WMV, FLV) tidak didukung. Audio diabaikan, dan hasilnya selalu diputar berulang.
  - Batas 200 MB tidak berlaku karena video dibaca bertahap, tetapi batas 1.000 frame dan ±48 juta piksel tetap berlaku.
- Membaca file, menghitung *Latar statis*, dan ekspor WebP/WebM/MP4 berjalan di thread utama. Saat ekspor GIF, frame hasil disalin sementara ke Worker encoder, jadi pemakaian memori naik selama ekspor.

## Kredit

- [mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0): pembaca video MP4/WebM/MOV dan muxer MP4/WebM, dimuat saat membuka atau mengekspor video.
- [Inter](https://rsms.me/inter/) dan [Space Grotesk](https://github.com/floriankarsten/space-grotesk) (SIL OFL) dari Google Fonts.
