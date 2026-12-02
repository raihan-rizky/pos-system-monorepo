# Edit Struk Utama dari Surat Jalan

Tanggal desain 2 Desember 2026 (WIB).

## Alur pengguna

1. Di jendela Surat Jalan, pilih **Struk Utama** dari dropdown **Dokumen** untuk membuka struk transaksi yang sama.
2. Pilih **Edit Struk Utama** untuk menambah, mengganti, atau menghapus barang serta mengubah jumlah, satuan, nama cetak, harga, diskon, dan rincian transaksi yang didukung. Gunakan editor transaksi dan aturan pembayaran yang sudah berlaku.
3. Tinjau ringkasan dokumen yang akan berubah, lalu pilih **Simpan**. Struk langsung menampilkan hasil simpan. Pilih Surat Jalan di dropdown yang sama untuk melihat atau mencetak ulang versi terbaru.

Gunakan pilihan dokumen yang sama pada entri Riwayat dan entri verifikasi gudang yang membuka jendela ini. Gunakan dialog perubahan belum disimpan saat berpindah dokumen. Pertahankan isian ketika simpan gagal, tampilkan alasan berbahasa Indonesia, dan cegah pengiriman ganda saat permintaan berlangsung.

## Pembagian jumlah

- Surat Jalan baru memakai sisa barang dari versi struk terbaru.
- Surat Jalan yang menunggu persetujuan dan yang sudah disetujui mengikuti perubahan data barang yang tercantum. Pertahankan nomor dokumen dan informasi persetujuan pada dokumen yang masih memiliki barang. Catat revisi agar koreksi dapat ditelusuri. Cetak ulang menampilkan versi terbaru.
- Jika tepat satu Surat Jalan aktif sudah memuat seluruh barang dan jumlah struk, dokumen itu mengikuti seluruh daftar barang terbaru, termasuk barang tambahan dan kenaikan jumlah.
- Untuk pengiriman bertahap, tambahan barang dan kenaikan jumlah masuk ke sisa pengiriman. Kurangi jumlah yang belum dialokasikan terlebih dahulu. Jika alokasi harus dikurangi, sesuaikan dokumen yang menunggu persetujuan sebelum dokumen yang sudah disetujui, dimulai dari dokumen terbaru di tiap status. Jumlah semua dokumen aktif tidak boleh melebihi jumlah struk pada satuan yang sama.
- Gunakan identitas baris transaksi yang stabil untuk mencocokkan barang. Penggantian barang atau satuan melalui baris yang sama memperbarui dokumen yang memuat baris itu. Gunakan konversi stok yang tervalidasi saat satuan berubah. Baris yang dihapus keluar dari alokasi aktif.
- Nama barang dan penerima yang mengikuti struk diperbarui saat nilai sumber berubah. Nama cetak atau penerima yang dikustomisasi khusus untuk suatu dokumen dipertahankan selama barangnya tetap sama. Keterangan pengiriman dan identitas persetujuan tetap merekam data dokumennya.
- Bila seluruh barang pada sebuah dokumen terhapus, batalkan dokumennya dan tampilkan alasan koreksi struk. Pertahankan riwayat dokumen, termasuk dokumen yang sudah dibatalkan atau ditolak. Relasi baris dalam dokumen historis dapat dilepas ketika baris sumber dihapus, menggunakan data barang dan jumlah yang sudah tersimpan pada Surat Jalan.

Contoh pengiriman bertahap dengan jumlah awal 10 dus. Sebanyak 6 dus sudah disetujui, 3 dus menunggu persetujuan, dan 1 dus belum dijadwalkan. Jika jumlah struk menjadi 8 dus, Surat Jalan yang menunggu persetujuan menjadi 2 dus. Jika jumlah struk menjadi 5 dus, Surat Jalan yang menunggu persetujuan dibatalkan dan Surat Jalan yang sudah disetujui menjadi 5 dus.

## Penyimpanan dan izin

- Gunakan satu transaksi database untuk menyimpan edit struk, memperbarui Surat Jalan yang terkait, dan mencatat perubahan stok serta audit. Gunakan logika validasi barang, perhitungan total/pajak, pembayaran, dan piutang dari editor transaksi saat ini. Gunakan alur yang sama saat edit dari Riwayat agar kedua pintu masuk menerapkan aturan yang sama.
- Kunci transaksi induk sebelum membaca ulang dokumen dan baris sumber. Simpan dari versi yang dilihat pengguna dan gunakan urutan kunci yang sama dengan pembuatan, edit, dan persetujuan Surat Jalan. Muat ulang ringkasan jika dokumen atau transaksi berubah sejak pratinjau.
- Untuk stok yang dicatat oleh transaksi, sesuaikan selisih stok penjualan satu kali. Untuk transaksi lama dengan pengurangan stok melalui Surat Jalan, catat koreksi stok pada dokumen yang sudah disetujui berdasarkan selisih satuan dasar dan jurnal stok tersimpan. Tolak penyimpanan secara menyeluruh jika data historis, konversi, atau stok tidak dapat divalidasi.
- Terapkan izin baca transaksi untuk membuka Struk Utama dan izin ubah transaksi untuk mengeditnya. Bila penyimpanan mengubah Surat Jalan tersimpan, periksa juga izin ubah Surat Jalan di server. Terapkan pembatasan toko, status transaksi, dan izin koreksi piutang yang berlaku. Gunakan izin yang sudah ada pada UI dan API.
- Catat siapa yang mengubah struk, waktu perubahan, dan kondisi sebelum serta sesudah koreksi Surat Jalan. Jika isi pengiriman berubah setelah diverifikasi gudang, tampilkan dokumen sebagai perlu tindak lanjut sambil menyimpan riwayat tanda sebelumnya.
- Setelah simpan, perbarui data struk, daftar dokumen Surat Jalan, progres pengiriman, dan tampilan transaksi terkait dari respons server.

## Pengujian

- Uji perpindahan antar dokumen, proteksi perubahan yang belum disimpan, kegagalan simpan, akses hanya baca, serta cetak ulang sesudah koreksi.
- Uji Surat Jalan tunggal dan pengiriman bertahap dengan status menunggu persetujuan dan sudah disetujui. Cakup penambahan, penghapusan, penggantian barang, perubahan satuan, nama cetak, dan pembatalan dokumen yang kehilangan semua baris.
- Uji kedua sumber pengurangan stok, koreksi piutang, riwayat audit, perubahan bersamaan dengan persetujuan, akses lintas toko, dan rollback sewaktu simpan gagal.
- Perbarui Bantuan, katalog alur AI Assistant, dokumentasi fitur, dan Catatan Perubahan saat fitur siap dirilis.
