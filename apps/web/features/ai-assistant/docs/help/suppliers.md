# Supplier

## Lokasi dan tab

Buka sidebar **Katalog > Supplier** (`/suppliers`). Halaman ini memiliki empat tab. Tautan lama `?tab=goods-purchases` membuka Daftar Belanja.

- **Supplier**: daftar supplier, total pembelian, jumlah restock, supplier aktif, dan top supplier.
- **Rekap Stock In**: hanya menampilkan restock supplier yang sudah disetujui.
- **Daftar Belanja**: pengajuan, satu persetujuan jumlah dan harga, Pembelian Barang terkait, serta riwayatnya.
- **Penerimaan Barang**: mencatat barang yang benar-benar datang dari pembelian yang sudah disetujui.

## Mengelola supplier

Pada tab Supplier, cari berdasarkan nama, kontak, atau telepon; filter berdasarkan tipe; dan aktifkan **Tampilkan nonaktif** bila perlu. Tipe supplier yang tersedia adalah DISTRIBUTOR, MARKETPLACE, INDIVIDUAL, MANUFACTURER, dan OTHER.

Gunakan **Tambah Supplier** atau **Import Supplier** bila memiliki permission create. Nama dan tipe wajib diisi; phone, kontak, alamat, dan catatan bersifat opsional. Supplier dapat diedit, dinonaktifkan, atau diaktifkan kembali sesuai permission update. Menonaktifkan supplier mempertahankan histori, bukan menghapus data.

Klik kartu supplier untuk melihat profil dan histori Stock In yang sudah disetujui. Detail menampilkan bundle/log terbaru, kuantitas, total biaya jika tersedia, pengaju, approver, dan item produk. **Rekap Stock In** tidak boleh dihitung dari permohonan berstatus Diajukan, pending, ditolak, atau dibatalkan.

Semua halaman dan aksi supplier mengikuti permission resource `supplier` dan akses halaman RBAC.

## Membuat Daftar Belanja

Pilih supplier, cari barang, isi jumlah kebutuhan, dan tambahkan catatan bila perlu. Setelah barang masuk daftar, pilih **Satuan** lain dari varian dalam grup stok yang sama. Angka jumlah tidak dikonversi: **12 pcs menjadi 12 dus**. Nama satuan dan stok mengikuti varian yang dipilih. Varian yang sudah ada di daftar tidak bisa dipilih dua kali.

Simpan daftar dengan status **Diajukan**. Pemegang izin `supplier.shopping_request.edit:update` dapat mengubah supplier, produk, satuan, jumlah, dan catatan sebelum item diputuskan. Gunakan **Tindakan lainnya** pada kartu untuk mengedit, membatalkan, atau mencetak. Pembuatan belum membuat Pengeluaran dan tidak mengubah stok.

## Satu persetujuan jumlah dan harga

Pemegang izin `supplier.goods_purchase.approve:update` memilih **Tinjau & Setujui** pada daftar baru. Dalam satu modal, periksa **Jumlah**, **Satuan**, dan **Harga Beli** aktual untuk setiap barang. Harga awal mengikuti HPP master varian terpilih; periksa manual bila HPP belum tersedia. Mengganti satuan mempertahankan angka jumlah dan memuat harga awal varian baru. Jumlah nol berarti barang tidak disetujui. Barang tambahan dan pilihan pembaruan HPP tersedia dalam modal yang sama. Jumlah melebihi kebutuhan perlu konfirmasi.

Klik **Setujui dan Catat Pembelian** sekali. Sistem menyetujui Daftar Belanja, membuat Pembelian Barang berstatus disetujui, menerapkan pembaruan HPP yang dipilih, dan mencatat tepat satu Pengeluaran kategori Bahan dalam satu transaksi. Pemegang izin `supplier.goods_purchase.reject:update` dapat menolak seluruh daftar dengan alasan; penolakan tidak membuat pembelian atau Pengeluaran.

Persetujuan tidak mengubah stok. Setelah barang datang, pilih **Catat Penerimaan** pada kartu pembelian yang disetujui. Riwayat dan perbandingan penerimaan ada di **Tindakan lainnya**. Stok baru bertambah ketika penerimaan disetujui.

## Koreksi daftar yang sudah diproses

Owner atau role dengan izin `supplier.shopping_request.correct_processed:update` dapat membuka **Tindakan lainnya > Ubah pembayaran** pada pembelian yang disetujui, sebelum, selama, atau setelah penerimaan. Dari **Keuangan > Hutang Pemasok > Giro Pembelian**, pilih **Periksa jadwal** atau **Ubah pembayaran**. Pilih **Edit daftar** untuk mengoreksi data, barang, jumlah diterima, atau harga. Arsip dibatalkan tetap terkunci. Pilihan HPP dan harga jual katalog tersedia secara terpisah.

Di **Jadwal pembayaran**, isi **Tanggal bayar Transfer** untuk setiap tahap Transfer dan jatuh tempo untuk setiap tahap Giro. **Total jadwal** harus sama dengan total pembelian. **Ikuti jadwal pembayaran** aktif saat pertama kali dibuka dan pilihannya tersimpan per invoice. Saat opsi dicentang, setiap tahap dengan nominal di atas nol menghasilkan satu catatan dengan metode, nominal, dan tanggal yang sama.

Untuk mencatat secara manual, lepas centang **Ikuti jadwal pembayaran**. Pilih **Tambah pembayaran** atau **Ubah** di **Pembayaran tercatat**, lalu isi metode, nominal, dan tanggal bayar. Anda bisa mengoreksi pembayaran saat penerimaan masih menunggu. Selesaikan penerimaan sebelum mengoreksi barang terkait.

Isi alasan, pilih **Tinjau dampak**, lalu bandingkan nilai **Sebelum** dan **Sesudah**. Periksa total, nominal dan tanggal pembayaran, dampak stok, periode laporan, serta peringatan kelebihan pembayaran. Gunakan **Kembali mengedit** bila perlu, tinjau ulang, lalu pilih **Simpan perubahan**. Jika gagal, isian dan tinjauan tetap tersedia. Jika data berubah, pilih **Muat data terbaru**. Pada **Edit daftar**, salin perubahan penting lalu konfirmasikan **Lanjut muat data terbaru**. Data daftar, barang, dan pilihan katalog akan dimuat ulang. Alasan tetap tersedia dan jadwal yang berbenturan dapat diperiksa kembali. Badge **Diubah** atau **Stok berubah** membuka riwayat koreksi, termasuk catatan pembayaran sebelumnya. Laporan Keuangan Excel memasukkan Transfer ke bulan tanggal bayar (WIB).

## Belanja terdahulu

Di **Daftar Belanja**, pilih **Catat Belanja Terdahulu** untuk pembelian dari bulan sebelumnya. Isi tanggal pembelian, metode Giro atau Transfer, tanggal jatuh tempo, nomor, nominal, serta pembayaran yang sudah dilakukan beserta tanggalnya. Catatan ini tidak mengubah stok. Gunakan filter jenis catatan atau status pembayaran dan buka **Riwayat pembayaran** untuk mencatat pembayaran berikutnya.

Pembayaran pada atau sebelum jatuh tempo masuk ke Keuangan pada tanggal pembayaran. Sisa pada jatuh tempo masuk otomatis pada tanggal tersebut; pembayaran setelah jatuh tempo mengurangi tagihan tanpa mencatat pengeluaran kedua. Pembuatan memerlukan `supplier:create` dan `expense:create`; pembayaran berikutnya memerlukan `supplier:read` dan `expense:update`.

## Dokumen lama

Daftar dan Pembelian Barang lama tetap terlihat di Daftar Belanja. Pembelian lama yang masih menunggu bisa diproses dengan alur review lama dari kartunya. Daftar lama yang sudah disetujui tanpa pembelian menampilkan **Lengkapi Pembelian Lama**; jika ada Pengeluaran lama, sistem menggantinya saat pembelian baru selesai agar tidak dihitung dua kali. Permohonan lama yang sedang diputuskan per item tetap memakai tindakan dan izin lamanya.

## Kemampuan Pak Teladan

Pak Teladan saat ini hanya memiliki dokumentasi cara memakai fitur Supplier. Ia tidak memiliki tool live untuk daftar supplier, top supplier, nilai pembelian, restock, histori Stock In, Daftar Belanja, atau Pembelian Barang, dan tidak dapat membuat atau mengubah supplier. Untuk angka atau ranking supplier, arahkan pengguna ke halaman Supplier dan jangan mengarang data.
