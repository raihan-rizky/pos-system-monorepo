# Keterangan Belanja Transfer di Excel

## Tujuan
Ekspor laporan bulanan harus menampilkan catatan belanja transfer manual yang mudah dikenali tanpa membocorkan ID internal pada kolom Keterangan.

## Cakupan
Pada bagian Via Transfer dan Pengeluaran Belanja Tercatat, tampilkan `keterangan belanja · nama penerima · Transfer`. Jika keterangan kosong, gunakan `Belanja manual · nama penerima · Transfer`. Pembelian dan pembayaran giro lain tetap menampilkan referensi yang tersedia.

## Pendekatan yang dipertimbangkan
- Menambahkan penanda dan teks keterangan belanja manual pada data laporan, lalu menyusun label yang sama di kedua bagian Excel. Ini menjaga referensi internal tetap tersedia bagi kode laporan.
- Mengganti referensi manual dengan keterangan di hulu. Ini berisiko mengubah pemetaan pemasok yang memakai referensi tersebut.
- Menghapus pola ID dari teks yang sudah dirangkai. Ini bergantung pada bentuk string dan tidak memberi jalur yang jelas untuk keterangan kosong.

## Pendekatan terpilih
Gunakan penanda transfer manual dan teks keterangan khusus untuk tampilan. Terapkan format pada kedua bagian Excel agar hasil konsisten.

## Batasan dan bukan tujuan
Perubahan hanya mengatur teks ekspor Excel bulanan. Perhitungan, data transaksi, sumber keterangan, referensi internal, alur pencatatan, bantuan, dan workflow asisten tetap di luar cakupan. Tidak diperlukan dependency baru.

## Verifikasi
Tes akan memastikan format dengan dan tanpa keterangan, konsistensi pada kedua bagian, serta label referensi pembelian biasa tetap utuh.
