# Edit Struk Utama dari Surat Jalan

## Cara pakai

1. Buka **Cetak Surat Jalan** dari Riwayat atau buka dokumen dari verifikasi gudang.
2. Pilih **Dokumen → Struk Utama**, lalu klik **Edit Struk Utama**. Gunakan ikon **Ganti barang** untuk mengganti produk pada baris yang sama. Jumlah, satuan, harga, diskon, nama barang yang dicetak, nama pelanggan, nama sales, dan catatan juga dapat diubah.
3. Klik **Simpan perubahan**. Jika ada Surat Jalan yang ikut berubah, tinjau daftarnya dan pilih **Simpan dan perbarui Surat Jalan**. Kembali ke dokumen terkait untuk melihat atau mencetak ulang.

Izin baca transaksi diperlukan untuk membuka Struk Utama. Izin ubah transaksi diperlukan untuk menyimpan. Jika perubahan memengaruhi dokumen Surat Jalan tersimpan, pengguna juga perlu izin ubah Surat Jalan.

## Pengiriman dan stok

- Surat Jalan tunggal yang sudah mencakup seluruh barang struk mengikuti seluruh perubahan. Untuk pengiriman bertahap, tambahan barang masuk ke sisa pengiriman. Saat jumlah turun, gunakan sisa yang belum dialokasikan, lalu kurangi dokumen menunggu persetujuan sebelum yang sudah disetujui.
- Dokumen yang masih memiliki barang mempertahankan nomor dan status persetujuannya. Dokumen yang kehilangan seluruh barang dibatalkan, dengan riwayat tersimpan. Dokumen yang sebelumnya ditandai dan ikut berubah masuk ke status **Perlu Tindak Lanjut**.
- Nama cetak atau penerima khusus pada Surat Jalan dipertahankan selama masih merujuk pada barang atau penerima yang sama. Harga, diskon, total, dan saldo pembayaran dihitung pada transaksi. Kolom nama pelanggan terkunci untuk piutang lama yang masih dicocokkan berdasarkan nama.
- Barang, Surat Jalan, audit dokumen, serta koreksi stok disimpan bersama. Pada transaksi baru, stok disesuaikan dari perubahan transaksi. Pada transaksi lama yang stoknya dikelola Surat Jalan, gunakan selisih barang pada dokumen disetujui dengan jurnal stok yang bisa diverifikasi.
- Jika pengguna lain menyimpan perubahan sebelum konfirmasi, muat data terbaru sebelum mencoba lagi. Saat berpindah dengan isian yang belum disimpan, editor menawarkan pilihan untuk melanjutkan atau membuang isian.

## Migrasi data

Migrasi `20261202000000_surat_jalan_receipt_revisions` menambahkan riwayat koreksi dan mengizinkan arsip baris Surat Jalan tetap tersedia bila baris transaksi sumber dihapus. Migrasi `20261202010000_transaction_receipt_document_name` menyimpan nama cetak struk final secara terpisah dari nama di faktur sementara.

Migrasi `20261202020000_surat_jalan_receipt_audit_access` membatasi akses tabel audit kepada koneksi database aplikasi.
