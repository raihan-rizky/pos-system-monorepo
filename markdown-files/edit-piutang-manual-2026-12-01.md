# Tanggal bayar dan koreksi piutang manual

Di **Pelanggan → Piutang → Piutang Manual** atau pada detail pelanggan, buka catatan yang dituju. Pilih **Bayar Piutang Manual**. Isi nominal dan metode, lalu tentukan **Tanggal pembayaran** antara tanggal utang dan hari ini. Nilai awalnya hari ini dalam WIB.

Penerimaan memakai tanggal pilihan di **Keuangan**, **Laporan Keuangan Harian**, **ekspor bulanan**, dan **Riwayat Penerimaan**. Saldo laporan berkurang mulai tanggal bayar. Jika tanggal pilihan ada di bulan sebelumnya, penerimaan tetap masuk ke bulan sebelumnya.

Gunakan **Ubah piutang** untuk koreksi rincian atau kategori. Di **Riwayat pembayaran**, **Ubah pembayaran piutang** tersedia bagi pengguna dengan izin koreksi pembayaran. Perubahan pada riwayat juga memperbarui data laporan yang dimuat.

Tanggal efektif disimpan di `paidAt` dengan format tanggal kalender WIB. Pembayaran lama tanpa tanggal eksplisit tetap menggunakan tanggal pencatatan. Kedua lingkungan sudah menggunakan skema dari migrasi `20261121010000_manual_finance_categories`.
