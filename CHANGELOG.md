# Changelog

Format mengikuti [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/), versi mengikuti [Semantic Versioning](https://semver.org/lang/id/).

## [1.0.0] - 2026-12-03

### Ditambahkan
- Penghapusan latar per frame dengan tiga metode: *Warna tepi*, *Semua serupa*, dan *Latar statis* (median antar-frame dengan batas noise per piksel). Metode, warna latar, dan toleransi dideteksi otomatis.
- Matting tepi dengan dekontaminasi warna (tanpa halo), geser tepi, feather, hapus bintik, tutup lubang.
- Pertajam yang sadar alfa, bersihkan noise dithering, skala 0,5–2×, dan mode pixel art.
- Kuas koreksi *Pertahankan* dan *Hapus* (semua frame atau satu frame) dengan urungkan.
- Pratinjau sebelum/sesudah: garis geser, berdampingan, latar kotak-kotak/putih/hitam/warna bebas, zoom sampai 4×, dan timeline sesuai durasi frame.
- Ekspor GIF (encoder dan kuantisasi palet sendiri), WebP animasi (muxer sendiri, otomatis lossy/lossless), WebM VP9 dengan alfa, dan MP4 H.264, masing-masing dengan verifikasi ulang otomatis.
- Rangkaian uji: unit (Node), ujung ke ujung (Playwright), dan pemeriksaan output independen (Pillow, ffprobe); CI dan demo di GitHub Pages.

[1.0.0]: https://github.com/HikiNarou/nobg.gif/commits/main
