# Changelog

Format mengikuti [Keep a Changelog](https://keepachangelog.com/id-ID/1.1.0/), versi mengikuti [Semantic Versioning](https://semver.org/lang/id/).

## [1.1.0] - 2026-12-03

### Ditambahkan
- **Input video MP4, WebM, dan MOV** (juga MKV) lewat tombol, seret & lepas, atau tempel. Jendela *Muat video* menampilkan durasi dan resolusi, rentang mulai–selesai, pilihan fps (10–24), serta perkiraan jumlah frame dan memori sebelum decode. Frame di-decode lewat WebCodecs (mediabunny) dan langsung diperkecil saat digambar, lalu masuk ke alur yang sama dengan GIF.
- Pemrosesan frame dan encoder GIF berjalan di Web Worker, sehingga antarmuka tetap responsif. Jika Worker diblokir (misalnya oleh CSP), proses kembali ke thread utama dengan hasil yang identik.
- Batas memori: file maksimal 200 MB, sisi maksimal 16.384 px, maksimal 1.000 frame (frame dijarangkan merata tanpa mengubah total durasi), dan total ±48 juta piksel (frame diperkecil otomatis). Setiap batas disertai keterangan yang jelas.
- Uji baru `test/e2e_worker.py` (Worker, Batal, fallback CSP) dan `test/e2e_video.py` (input video ujung ke ujung).

### Diubah
- Batal ekspor sekarang menghentikan Worker seketika.
- Pesan error baru untuk video: modul gagal dimuat, file tanpa trek video, dan kodek yang tidak didukung (menyebut nama kodeknya).

## [1.0.0] - 2026-12-03

### Ditambahkan
- Penghapusan latar per frame dengan tiga metode: *Warna tepi*, *Semua serupa*, dan *Latar statis* (median antar-frame dengan batas noise per piksel). Metode, warna latar, dan toleransi dideteksi otomatis.
- Matting tepi dengan dekontaminasi warna (tanpa halo), geser tepi, feather, hapus bintik, tutup lubang.
- Pertajam yang sadar alfa, bersihkan noise dithering, skala 0,5–2×, dan mode pixel art.
- Kuas koreksi *Pertahankan* dan *Hapus* (semua frame atau satu frame) dengan urungkan.
- Pratinjau sebelum/sesudah: garis geser, berdampingan, latar kotak-kotak/putih/hitam/warna bebas, zoom sampai 4×, dan timeline sesuai durasi frame.
- Ekspor GIF (encoder dan kuantisasi palet sendiri), WebP animasi (muxer sendiri, otomatis lossy/lossless), WebM VP9 dengan alfa, dan MP4 H.264, masing-masing dengan verifikasi ulang otomatis.
- Rangkaian uji: unit (Node), ujung ke ujung (Playwright), dan pemeriksaan output independen (Pillow, ffprobe); CI dan demo di GitHub Pages.

[1.1.0]: https://github.com/HikiNarou/nobg.gif/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/HikiNarou/nobg.gif/releases/tag/v1.0.0
