# Aktivitas di Riwayat Transaksi

Desain disetujui pada 4 Desember 2026 (WIB).

## Alur pengguna

Di **Operasi → Riwayat**, tab **Aktivitas** berada di samping **Transaksi**, di bawah judul halaman. **Transaksi** menjadi tampilan awal. Pengguna yang punya izin dapat langsung membuka `/history?tab=aktivitas`.

Aktivitas menampilkan kejadian dari toko aktif, mulai dari yang terbaru. Setiap entri memuat waktu WIB, jenis aktivitas, sumber, pelaku, nomor invoice atau draft yang tersedia saat kejadian, dan ringkasan perubahan. Proses otomatis tanpa pengguna yang terverifikasi tampil sebagai **Sistem**. Pengguna dapat mencari nomor invoice dan menyaring menurut jenis aktivitas, pelaku, atau rentang tanggal kejadian. Tanggal filter mengikuti hari kalender WIB.

Pilih entri untuk membuka **Timeline invoice**. Timeline menampilkan semua aktivitas invoice yang masih berlaku, termasuk kejadian di luar filter feed. Timeline memakai ID transaksi yang stabil sehingga perubahan nomor invoice dan penghapusan transaksi tidak memutus riwayat. Saat timeline ditutup, filter dan posisi feed dipulihkan. Gunakan komponen navigasi dan dialog aplikasi agar tab, filter, dan timeline dapat diakses dengan keyboard dan di layar kecil.

Feed dan timeline yang terbuka diperbarui setelah aktivitas tersimpan di toko aktif. Saat koneksi langsung terputus, aplikasi menampilkan **Menyambungkan kembali** dan memeriksa ulang daftar saat koneksi pulih. Animasi masuk yang singkat mengikuti warna sumber aktivitas dan menghormati pengaturan Kurangi Gerakan pada perangkat.

Bedakan keadaan memuat, kosong, hasil filter kosong, dan gagal memuat. Saat gagal, tampilkan aksi **Coba lagi** dan pertahankan filter. Feed mulai terisi setelah fitur dirilis. Invoice dari sebelum rilis bisa memperoleh timeline ketika muncul aktivitas baru.

## Aktivitas yang dicatat

Catat perubahan bisnis yang berhasil dan memiliki tautan transaksi yang dapat diverifikasi di server. Gunakan sumber dan jenis yang stabil agar setiap kelompok berikut bisa disaring. Saat perubahan menyangkut beberapa invoice, catat dampaknya pada masing-masing invoice.

| Sumber | Aktivitas yang masuk |
| --- | --- |
| Transaksi | Pembuatan dari POS dan sinkronisasi offline, pembuatan dan perubahan draft atau penawaran, pengajuan dan persetujuan otomatis atau manual, penolakan, pembatalan draft, edit pelanggan atau sales, barang, satuan, kuantitas, harga, diskon, pajak atau catatan, perubahan status, void, pemulihan void, refund, dan hapus. |
| Pembayaran | Pembayaran awal, pembayaran campuran, DP, cicilan dan pelunasan melalui Riwayat maupun menu Pelanggan, pembayaran piutang yang terhubung ke invoice, serta perubahan nominal, metode, status, atau pembatalan pembayaran. |
| Invoice dan nota | Perubahan tanggal dan nomor invoice, perubahan tampilan nama pelanggan atau barang pada nota, dan koreksi struk utama atau nota percetakan. |
| Surat Jalan | Buat, ubah, setujui, tolak, batalkan, verifikasi, serta revisi surat jalan akibat koreksi struk atau barang, selama dokumen tertaut ke transaksi. |
| Stok | Pengurangan, pengembalian, dan koreksi stok dengan relasi transaksi yang terverifikasi, termasuk pergerakan yang berasal dari dokumen pengiriman dan penyesuaian terkait. |
| Produksi | Perubahan status pesanan, koreksi produksi, dan aktivitas pengambilan atau notifikasi yang tercatat pada pesanan tertaut invoice. |

Di rencana implementasi, petakan setiap jenis aktivitas ke jalur tulis yang benar-benar ada. Mulai dari API transaksi dan draft, sinkronisasi offline, pembayaran di transaksi dan Pelanggan, perubahan nota dan invoice, Surat Jalan, stok, dan job order. Jika dua layar memanggil layanan yang sama, satu perubahan menghasilkan satu aktivitas dengan jenis yang sama. Satu edit yang mengubah sejumlah barang menggunakan satu ringkasan edit. Efek bisnis yang berbeda, seperti koreksi stok atau revisi Surat Jalan akibat edit itu, mempunyai entri tersendiri pada sumbernya.

## Penyimpanan dan pencatatan

Gunakan satu tabel aktivitas yang dapat dibaca untuk feed dan timeline. Simpan ID aktivitas, ID toko, ID transaksi, nomor dokumen saat kejadian, sumber dan jenis, waktu pencatatan, waktu kedaluwarsa, identitas pelaku, kunci deduplikasi, dan metadata ringkasan terstruktur. Simpan ID transaksi sebagai referensi historis agar penghapusan transaksi, barang, atau pengguna tidak menghapus entri yang masih berlaku. Render label dan ringkasan dari metadata yang dipilih per jenis aktivitas. Ringkasan cukup memuat perubahan yang relevan, misalnya status lama dan baru atau jumlah barang yang berubah. Hindari menyalin payload mentah, isi bukti bayar, atau kredensial.

Penulis aktivitas menerima klien transaksi database milik pemanggil. Catatan aktivitas, perubahan bisnis, dan log sumber yang terkait berhasil atau batal bersama. Tentukan pelaku dari sesi server atau identitas yang telah diverifikasi oleh proses sinkronisasi. Untuk pembayaran dan koreksi terjadwal, catat perubahan setelah hasilnya tersimpan. Gunakan identitas kejadian dari jalur bisnis untuk membedakan percobaan ulang dari aksi sah berikutnya. Kunci unik dan guard perubahan status atau data mencegah entri ganda pada percobaan ulang dan operasi bersamaan. Percobaan yang gagal, pratinjau, serta penyimpanan tanpa perubahan tidak menambah aktivitas.

Feed dan timeline membaca tabel yang sama. Query dibatasi oleh toko aktif dari sesi, waktu kedaluwarsa, serta ID transaksi untuk timeline. Urutkan berdasarkan waktu kejadian dengan ID sebagai pembeda dan gunakan paginasi yang stabil pada keduanya. Siapkan indeks untuk feed per toko, timeline per transaksi dalam toko, dan pembersihan baris kedaluwarsa. Cari nomor dokumen yang tercatat pada entri, sehingga nomor lama masih dapat ditemukan selama entri terkait tersedia.

## Akses dan keamanan data

Tambahkan izin **Lihat aktivitas transaksi** di katalog RBAC dengan `scope=resource`, `target=transaction.activity`, dan `action=read`. Default akses tersedia untuk **Owner**. Admin, Kasir, Sales, dan Gudang memperoleh akses hanya jika izin diberikan melalui pengaturan RBAC. Sinkronkan metadata, default, seed, dan migrasi permission. Pada database yang sudah terisi, inisialisasi izin yang belum ada sesuai default dan hormati pengaturan yang tersimpan.

Sembunyikan tab, aksi buka timeline, dan data aktivitas ketika izin belum terverifikasi atau ditolak. Tautan langsung ke tab membuka tampilan Transaksi jika pengguna memiliki akses Riwayat dan izin Aktivitas ditolak. Endpoint feed dan timeline memeriksa izin aktivitas dan akses halaman Riwayat di server pada setiap permintaan. Toko aktif berasal dari identitas yang diautentikasi. ID transaksi, filter, dan cursor dari browser tidak menentukan cakupan toko. Permintaan tanpa izin menerima respons penolakan standar. Permintaan timeline di luar toko diperlakukan sama seperti ID yang tidak ditemukan. Hak melihat aktivitas tidak memberi hak mengubah transaksi atau membuka dokumen yang memiliki aturan akses tersendiri.

## Retensi dan rilis

Aktivitas kedaluwarsa dua bulan kalender setelah waktu dicatat di server, memakai Asia/Jakarta dan jam lokal yang sama. Jika bulan tujuan lebih pendek, gunakan hari terakhir bulan itu. Aktivitas 31 Juli pukul 10.00 WIB kedaluwarsa pada 30 September pukul 10.00 WIB. Tanggal invoice yang bisa dimundurkan dan tanggal transaksi offline pada perangkat tidak mengubah batas ini.

Feed dan timeline segera mengecualikan entri ketika waktu kedaluwarsa tercapai. Job pg_cron `pos-transaction-activity-retention` berjalan setiap pukul 00.10 WIB di database dev dan produksi pada `pos-vps`. Fungsi `public.pos_purge_transaction_activities()` menghapus baris kedaluwarsa dari tabel aktivitas dalam batch terbatas. Pembersihan dapat dijalankan ulang dengan aman. Kegagalan tercatat di `cron.job_run_details`. Log sumber mengikuti kebijakan fitur asalnya.

Migrasi membuat tabel aktivitas kosong dan menginisialisasi RBAC. Setelah pencatatan aktif, event baru pada invoice lama maupun baru memakai alur yang sama. Setelah POS CI menghasilkan artefak untuk SHA branch tujuan, alat cutover di `pos-vps` memverifikasi riwayat migrasi dan artefak, memakai profil lingkungan tujuan, lalu memasang migrasi dan mengonfirmasi jadwal retensi sebelum aktivasi. Canary memeriksa kesiapan kandidat dengan skema baru. Saat dirilis, perbarui halaman Bantuan, katalog alur AI Assistant, dokumentasi fitur, dan Catatan Perubahan dengan tanggal rilis aktual di WIB.

## Kriteria penerimaan

- Uji minimal satu alur tulis nyata untuk setiap jenis aktivitas yang tersedia, termasuk jalur alternatif yang mengubah data yang sama dari POS, sinkronisasi offline, Riwayat, dan Pelanggan. Uji aksi lintas modul yang menghasilkan entri dokumen, stok, atau produksi pada invoice yang benar.
- Uji rollback operasi bisnis dan kegagalan penulisan aktivitas. Uji percobaan ulang dan mutasi konkuren, serta dua perubahan yang sah pada invoice yang sama. Verifikasi transaksi yang dihapus masih mempunyai timeline sampai entri kedaluwarsa.
- Uji Owner pada database baru dan database yang dimigrasikan, penolakan default role lain, pemberian izin, pencabutan izin, tab tersembunyi, tautan langsung, akses kedua API, dan isolasi toko pada pencarian, filter, cursor, serta ID transaksi.
- Uji retensi sebelum, tepat pada, dan setelah batas kedaluwarsa, termasuk akhir bulan, tahun kabisat, serta transaksi lama yang diedit sesudah rilis. Uji pembersihan pada log aktivitas dan verifikasi tabel audit sumber tetap utuh.
- Uji urutan stabil saat waktu sama, paginasi, filter tanggal WIB, pencarian nomor sebelum dan sesudah perubahan, serta perilaku UI saat memuat, kosong, gagal, atau mencoba ulang. Periksa tampilan desktop, perangkat kecil, dan navigasi keyboard.
