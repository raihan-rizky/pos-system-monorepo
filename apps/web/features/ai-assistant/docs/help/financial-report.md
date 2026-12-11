# Laporan Keuangan (Financial Report)

## Pemasukan dan belanja manual dari Keuangan

- **Tambah Pemasukan** di `/keuangan` mencatat pendapatan tanpa membuat transaksi penjualan. Isian: tanggal, keterangan / sumber, nominal, dan kategori RC (**ATK, Cetak, Spanduk, Print, Stempel**). Excel bulanan menempatkan seluruh nominal pada kategori yang dipilih di **RC {BULAN}**.
- **Tambah Belanja Transfer** mencatat tanggal, penerima, keterangan, nominal, kategori laporan, dan bukti opsional tanpa mengubah stok. Hubungkan pembayaran beberapa hutang jika transfernya sama; tiap bagian memakai kategori hutangnya dan sisa memakai kategori transfer. Nilainya dihitung satu kali.
- Setelah menyimpan, mengubah, atau menghapus catatan sesuai izin, **unduh ulang Excel** untuk mendapatkan rincian dan total terbaru. File yang telah diunduh tidak diperbarui otomatis.

## Lokasi dan Fungsi

Buka sidebar **Keuangan > Laporan Keuangan** (`/financial-report`) untuk melihat analisis finansial toko secara mendalam. 

### Pemasukan Harian untuk Sales
Sales dengan izin halaman dan izin harian dapat memilih satu tanggal WIB, termasuk tanggal sebelumnya. Tampilan ini hanya memuat uang yang diterima, kategori **ATK** dan **Percetakan**, subkategori, serta metode pembayaran. Laba, HPP, pengeluaran, peringkat produk atau sales, shift, dan ekspor laporan lengkap tidak dikirim ke tampilan Sales. Owner mengatur `financial-report.daily-income`, `financial-report.daily-category`, `financial-report.daily-subcategory`, dan `financial-report.daily-payment-method` secara terpisah.

Nominal yang tersedia dapat dibuka ke Riwayat. Pembayaran awal memakai tanggal nota dan pelunasan memakai tanggal bayar. Filter Harian, Mingguan, dan Bulanan mengikuti tanggal pilihan. Outstanding DP menampilkan sisa pembayaran nota DP non-Tempo hingga tanggal pilihan. Detail pemasukan manual memerlukan izin pemasukan.

### Rentang Waktu (Periode)
Anda dapat memilih rentang analisis menggunakan preset berikut:
- **Hari ini**
- **7 hari terakhir**
- **30 hari terakhir**
- **Bulan ini**
- **Rentang tanggal manual** (hingga maksimal 366 hari)

*Catatan: Laporan hanya memproses transaksi yang berstatus **COMPLETED (Lunas)** dan **DP**.*

## Metrik Utama yang Ditampilkan
1. **Omzet (Revenue):** Total nilai penjualan kotor yang tercatat.
2. **Uang Terkumpul:** Jumlah nominal pembayaran kas yang sudah benar-benar diterima (tidak termasuk piutang yang belum terbayar).
3. **Laba Kotor (Gross Profit):** Omzet dikurangi HPP (Harga Pokok Penjualan) dan Loss Stok (kehilangan barang).
4. **Margin Laba:** Persentase keuntungan kotor dibandingkan omzet.
5. **Outstanding DP:** Sisa piutang/tagihan tempo pelanggan yang belum tertagih.
6. **Loss Stok:** Nilai kerugian akibat stok barang yang hilang, rusak, atau menyusut.
7. **Pengeluaran:** Total pengeluaran manual dan Pembelian Barang pada periode terpilih.
8. **Laba Bersih (Estimasi):** Laba Kotor dikurangi seluruh Pengeluaran. Angka ini adalah estimasi operasional, bukan laba akrual formal atau bukti pembayaran supplier.

## Analisis Detail
- **Tren Omzet, Cost, & Laba Kotor:** Grafik perbandingan harian.
- **Metode Pembayaran:** Distribusi pembayaran yang digunakan pelanggan (Cash, Transfer, QRIS, dll).
- **Loss Stok per Kategori:** Detail kerugian barang rusak/hilang berdasarkan kategori produk.
- **Sales Teratas & Produk Terlaris:** Peringkat penjualan berdasarkan performa agen sales dan produk terpopuler.
- **Rekonsiliasi Shift:** Laporan kecocokan uang di laci kasir pada akhir shift.

## Peringatan Penting (System Alerts)
Sistem akan memunculkan peringatan jika:
- Ada produk terjual yang belum diisi nilai **HPP**-nya (karena item tanpa HPP akan menyumbang Gross Profit senilai 0).
- Ada alasan **Loss Stok** (barang rusak/hilang) yang belum diklasifikasikan dengan benar.
- Ada data lama Daftar Belanja dengan harga modal yang tidak tersedia saat approval. Nilainya dihitung Rp0 sehingga Pengeluaran dan Laba Bersih (Estimasi) dapat lebih rendah dari biaya sebenarnya.

## Ekspor Laporan Keuangan

### Excel bulanan sembilan sheet

Sheet **ANALISIS AI** memuat hasil bulanan terbaru yang sudah tersimpan untuk toko dan bulan pilihan, sesuai hak akses. Baca kesimpulan, temuan, angka pendukung, dan saran; periksa periode dan waktu analisis karena angkanya bisa berbeda dari laporan saat ini. Jika hasil atau akses belum tersedia, sheet menampilkan keterangannya. Ekspor tidak membuat analisis baru.

Klik **Ekspor** di halaman Laporan Keuangan. Pilihan awal **Laporan bulanan · Excel 9 sheet** menyediakan pilihan bulan dan tahun, termasuk bulan lampau. Periode menggunakan WIB; bulan berjalan memuat data sampai hari ini dan bulan mendatang belum dapat dipilih.

Klik **Unduh Excel** untuk mendapatkan **LAP KEU**, **BERSIH**, **nama bulan**, **RC nama bulan**, **RP nama bulan**, **PENGELUARAN BELANJA**, **PIUTANG & HUTANG**, **PANDUAN**, dan **ANALISIS AI**. Sheet Gaji dan Pengeluaran Non Teladan tidak disertakan, tetapi biaya gaji yang tercatat tetap masuk pengeluaran.

**Modal awal** memakai nilai inventaris akhir bulan sebelumnya, dan **stok akhir** memakai nilai inventaris akhir periode. Stok bersama diurai dari satuan terbesar ke terkecil memakai HPP tiap satuan dan dihitung sekali. HPP kosong dikonversi otomatis dari satuan terkecil yang memiliki HPP; stok yang masih tanpa HPP setelah konversi dihitung Rp0. Stok negatif tidak mengurangi total. Riwayat sebelum pencatatan tersedia tetap kosong, bukan nol. Hutang berasal dari catatan di halaman Keuangan dan berkurang sesuai tanggal pembayaran. Jumlah harta = modal awal + piutang − hutang − stok akhir.

Sheet **RP bulan** hanya memuat pengeluaran manual. **PENGELUARAN BELANJA** memuat transfer pembelian berdasarkan tanggal pengeluaran, transfer belanja terdahulu berdasarkan tanggal pembayaran, dan giro berdasarkan bulan jatuh tempo. Nilai penuh giro ditampilkan meskipun belum dibayar. **PIUTANG & HUTANG** memuat sisa giro dan hutang manual pada akhir periode; hutang manual yang dihubungkan ke giro tidak dihitung dua kali. Rekap kas menghitung pembayaran aktual giro pada tanggal pembayaran, bukan nilai yang dijadwalkan. Jika riwayat giro belum diketahui, nilai yang bergantung padanya belum lengkap. Piutang mencakup saldo invoice dan piutang manual pada akhir periode. Penerimaan yang belum dikenali kategorinya ditampilkan sebagai **Perlu pemetaan** dan tetap dihitung pada total. Biaya belum lengkap serta keterbatasan riwayat perubahan nominal diberi catatan dalam file.

Pembayaran piutang manual masuk kategori RC yang dipilih pada tanggal pembayarannya. Pembayaran hutang manual masuk kategori pengeluaran pada tanggal pembayaran; sisa dengan jatuh tempo otomatis lunas pada tanggal jatuh tempo. Pembayaran manual yang sudah dicatat tetap memakai tanggal aktual. Catatan lama tanpa kategori tetap termasuk total sampai pengguna mengubah kategorinya. Hak ubah rincian, pembayaran, dan alokasi dapat diatur terpisah oleh Owner.

Jika gagal, dialog menampilkan pesan dan tombol **Coba lagi** tanpa menghapus pilihan periode. Pengunduhan berikutnya dapat dilakukan setelah proses sebelumnya selesai.

### Laporan Harian siap cetak

Klik **Laporan Harian** di samping **Ekspor** atau pemilih tanggal pemasukan. Owner juga dapat membukanya di **Lihat sebagai Sales**, dengan keterangan **Dibuka sebagai Owner**. Pilih tanggal WIB. **Banyak halaman** memuat jurnal per invoice. **1 halaman** memuat ringkasan dan semua metode pembayaran, kategori, serta subkategori dalam satu lembar A4 lanskap, termasuk **Rp 0**. Klik **Cetak A4** atau **Unduh PDF**. Izin **Laporan Harian** aktif secara bawaan bagi Kasir, Owner, dan Admin. Total pemasukan mengikuti **Pemasukan Harian**. Data pengeluaran, laba, dan identitas mengikuti izin terkait.

Pemilih tata letak PDF juga tersedia saat mengekspor Jurnal transaksi.

### Jurnal transaksi dan ekspor dari chat

Pilih **Jurnal transaksi · Excel / PDF** di dialog untuk format jurnal yang sudah tersedia.
Laporan keuangan dapat diekspor ke file Excel atau PDF berdasarkan periode Harian, Mingguan, 30 hari terakhir, atau Bulanan. Jurnal memberi label pada pengeluaran dari Pembelian Barang; data otomatis lama tetap berlabel Daftar Belanja (Legacy). Panduan ekspor selengkapnya dapat dibaca di [FAQ](file:///d:/main_project/pos-system-monorepo/apps/web/features/ai-assistant/docs/help/faq.md#q21-bagaimana-cara-mengekspor-data-laporan-keuangan-ke-format-excel-atau-pdf).

Pak Teladan dapat menjalankan ekspor dengan fitur ekspor yang sama. Jika pengguna tidak menyebut periode atau format, default-nya adalah **30 hari terakhir** dan **PDF**. Permintaan seperti "analisis keuangan 30 hari" memeriksa seluruh bagian laporan—ringkasan, metode pembayaran, produk, kategori, sales, shift, loss stok, dan tren—sebelum memberikan temuan dan saran.

Ekspor dari chat tidak mengunduh file otomatis. Pak Teladan menampilkan kartu file dengan tombol **Download PDF/Excel**; setelah unduhan pertama berhasil, tombol berubah menjadi **Download ulang** dan kartu menyertakan saran berbasis laporan yang sama. Role OWNER juga memiliki quick prompt **Rekap finansial bulanan**.


## Nilai inventaris otomatis

Nilai inventaris memakai HPP tiap satuan aktif. Stok bersama diurai dari satuan terbesar ke terkecil dan setiap bagian dihitung sekali. HPP kosong dihitung otomatis melalui konversi dari satuan terkecil yang memiliki HPP. Stok yang masih tanpa HPP setelah konversi dihitung Rp0 di Excel bulanan. Jika riwayat inventaris belum ada, Excel menampilkan keterangan Belum tersedia.
