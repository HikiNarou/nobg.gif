<div align="center">

<img src="docs/banner.png" alt="nobg.gif: hapus latar GIF dengan tepi halus, animasi tetap utuh" width="100%">

[![CI](https://github.com/HikiNarou/nobg.gif/actions/workflows/ci.yml/badge.svg)](https://github.com/HikiNarou/nobg.gif/actions/workflows/ci.yml)
[![Demo](https://img.shields.io/badge/demo-live-ff2e7e)](https://hikinarou.github.io/nobg.gif/)
[![Privasi](https://img.shields.io/badge/privasi-100%25%20di%20browser-06222e)](#privasi)
[![Ekspor](https://img.shields.io/badge/ekspor-GIF%20%C2%B7%20WebP%20%C2%B7%20WebM%20%C2%B7%20MP4-0b3040)](#format-ekspor)
[![Core](https://img.shields.io/badge/core-tanpa%20dependensi-2f7bff)](src/core.js)

**[Coba langsung »](https://hikinarou.github.io/nobg.gif/)** · [Cara kerja](#cara-kerja) · [Hasil uji](#hasil-uji) · [Pengembangan](#pengembangan)

</div>

**nobg.gif** menghapus latar belakang GIF animasi di setiap frame dengan tepi halus tanpa halo. Urutan frame, durasi tiap frame, dan loop aslinya tetap sama persis. Hasilnya bisa diekspor ke GIF transparan, WebP animasi, WebM dengan kanal alfa, atau MP4. Semua berjalan di browser: tidak ada server, tidak ada unggahan, dan tidak ada akun.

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

1. Pilih GIF, seret ke halaman, atau tempel dengan Ctrl+V. File WebP dan PNG animasi juga bisa dibuka.
2. Periksa tepi di pratinjau. Ganti latar ke hitam atau putih dan zoom 2× atau 4×.
3. Bila perlu, atur toleransi dan tepi, atau gunakan kuas koreksi.
4. Pilih format, klik **Ekspor**, lalu **Unduh**. Nama hasilnya `nama-asli-nobg.gif` (atau `.webp`/`.webm`/`.mp4`).

<a id="privasi"></a>
> **Privasi.** File Anda tidak pernah meninggalkan perangkat. Satu-satunya permintaan jaringan adalah memuat modul video [mediabunny](https://mediabunny.dev) dari jsDelivr saat Anda mengekspor WebM atau MP4.

## Cara kerja

```mermaid
flowchart LR
  A[GIF] --> B[Decoder LZW<br/>+ komposit disposal]
  B --> C{Metode}
  C -->|Warna tepi| D[Flood fill dari tepi<br/>jarak ΔE CIELAB]
  C -->|Semua serupa| E[Ambang ΔE global]
  C -->|Latar statis| F[Median antar-frame<br/>+ batas noise per piksel]
  D & E & F --> G[Bersihkan bintik<br/>& lubang kecil]
  G --> H[Matting tepi<br/>+ dekontaminasi warna]
  H --> I[Geser tepi · feather<br/>noise · skala · pertajam]
  I --> J[Encoder GIF]
  I --> K[Muxer WebP]
  I --> L[WebCodecs → WebM/MP4]
```

- **Jarak warna perseptual.** Kemiripan dengan latar diukur dengan ΔE di ruang warna CIELAB, bukan jarak RGB, sehingga toleransi bekerja konsisten di warna gelap maupun terang.
- **Matting tepi.** Untuk setiap piksel di pita tepi, warna latar lokal diambil dari tetangga latarnya, lalu dicari warna subjek terdekat yang paling menjelaskan piksel itu sebagai campuran keduanya. Proyeksi pada garis warna latar–subjek menghasilkan alfa, dan warna subjek direkonstruksi dengan `F = B + (C − B) / α`. Itulah yang menghilangkan halo. Untuk garis setipis rambut (tanpa piksel inti), pencampuran diarahkan ke warna kolinear terjauh.
- **Latar statis.** Plate latar adalah median luminansi dari maksimal 31 frame. Perbandingan dilakukan setelah blur 3×3 dan dikurangi batas noise per piksel (median jarak antar-frame), sehingga dithering dan palet GIF yang berkedip tidak meninggalkan bintik.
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

## Kompatibilitas

| | Chrome / Edge | Firefox | Safari |
|---|:---:|:---:|:---:|
| Proses + ekspor GIF | ✓ | ✓ | ✓ |
| Ekspor WebP | ✓ | ✓ | – (encoder canvas belum ada) |
| Ekspor WebM / MP4 (WebCodecs) | ✓ | ✓ (versi baru) | sebagian |
| Pemutaran WebM transparan | ✓ | ✓ | – |

Kolom Chrome diuji otomatis di CI. Kolom lain mengikuti dukungan API masing-masing browser (canvas WebP, WebCodecs). Opsi yang tidak didukung otomatis dinonaktifkan, disertai keterangannya.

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
src/app.js         antarmuka: pratinjau, kontrol, kuas, ekspor, verifikasi, unduh
src/index.html     templat + CSS; build.py menyisipkan kedua skrip ke dist/index.html
test/              uji unit (Node), uji ujung ke ujung (Playwright), pemeriksaan output (Pillow/ffprobe)
scripts/           pembuat aset README
```

Ubah file di `src/`, lalu jalankan `python3 build.py`. CI menolak push jika `dist/index.html` tidak sesuai dengan sumbernya. Uji browser memakai Chrome di PATH, atau `CHROME_PATH=/path/ke/chrome`.

## Batasan

- Latar yang ikut bergerak (kamera bergerak, video rumit) tidak dihapus otomatis. Gunakan kuas koreksi; kasus berat butuh model segmentasi AI.
- GIF hanya mengenal transparansi 1-bit. Untuk tepi semi-transparan, pakai WebP atau WebM, atau aktifkan *Lebur tepi ke warna latar tujuan* saat mengekspor GIF.
- GIF yang sangat besar (lebih dari ±48 juta piksel total di semua frame) diperkecil resolusinya saat dimuat. Jumlah frame dan durasinya tetap.

## Kredit

- [mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0): muxer MP4/WebM, dimuat saat ekspor video.
- [Inter](https://rsms.me/inter/) dan [Space Grotesk](https://github.com/floriankarsten/space-grotesk) (SIL OFL) dari Google Fonts.
