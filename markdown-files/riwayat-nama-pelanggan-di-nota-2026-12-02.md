# Nama pelanggan di nota dari Riwayat Transaksi

1. Di **Riwayat Transaksi**, cari transaksi reguler lalu klik **Ubah** di samping **Lihat Struk**.
2. Di kolom **Nama pelanggan di nota**, ketik nama atau klik **Pilih pelanggan terdaftar**. Daftar dapat dicari berdasarkan nama, nomor WhatsApp, atau perusahaan. Klik hasil pencarian untuk mengisi nama di nota.
3. Jika pelanggan belum terdaftar, klik **Tambah pelanggan baru**. Isi nama dan nomor WhatsApp bila ada, lalu klik **Simpan pelanggan baru**. Profil masuk ke daftar pelanggan dan namanya langsung mengisi kolom nota.
4. Klik **Simpan Perubahan**, lalu buka **Lihat Struk** untuk memeriksa nama sebelum mencetak ulang.

Tombol **Ubah** mengikuti izin `transaction.update`. Pencarian pelanggan memerlukan `customer.read`, sedangkan pembuatan profil memerlukan `customer.create`. Pengetikan nama di nota tersedia bagi pengguna yang dapat mengubah transaksi.

Penyimpanan nama hanya memperbarui `customerName` pada transaksi. Akun pelanggan yang tercatat, pembayaran, dan piutang tetap mengikuti transaksi semula. Kolom nama terkunci pada nota lama dengan piutang aktif yang masih dicocokkan lewat nama. Profil yang sudah disimpan tetap dapat ditemukan di menu Pelanggan walaupun pengeditan nota dibatalkan.
