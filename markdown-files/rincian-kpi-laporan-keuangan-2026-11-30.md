# Rincian angka KPI laporan keuangan

Tanggal: 2026-11-30 (WIB)

## Ringkasan

Setiap kartu KPI di halaman Laporan Keuangan menyediakan aksi **Lihat rincian angka**. Aksi tersebut membuka bagian perhitungan yang cocok dengan KPI dan menyorotnya, sehingga pengguna dapat menelusuri sumber, basis tanggal, serta komponen total.

Rincian mengikuti rentang tanggal yang dipilih pada halaman. Label periode ditampilkan pada panel rincian, dan panel hanya ditampilkan untuk data yang sudah selesai dimuat bagi rentang aktif. Panel **Peta Arus Keuangan** memetakan basis tanggal ke KPI dan menyediakan tautan untuk langsung membuka rincian yang sesuai.

## Peta Arus Keuangan

- **Tanggal nota / pencatatan manual** membuka rincian Omzet.
- **Tanggal penerimaan** membuka rincian Terkumpul.
- **Tanggal nota & mutasi stok** membuka rincian Laba Kotor.
- **Tanggal pengeluaran & pembayaran pemasok** membuka rincian Pengeluaran.
- **Tanggal mutasi stok** membuka rincian Loss Stok.
- **Saldo akhir periode** membuka Outstanding DP dan, jika pengguna memiliki izin, Piutang.

Setiap KPI memakai basis tanggalnya sendiri, sehingga total antar kartu tidak dijumlahkan. Total pada masing-masing kartu tetap menampilkan rincian angka asal, kategori, jumlah entri, serta catatan kelengkapan yang tersedia.

## KPI yang memiliki rincian

- **Omzet**: penjualan setelah diskon serta pemasukan manual, dengan basis tanggal nota atau pencatatan pemasukan.
- **Terkumpul**: penerimaan pembayaran yang masuk pada periode, termasuk pembayaran nota lama.
- **Laba Kotor**: penjualan yang memiliki HPP dikurangi HPP tercatat dan Loss Stok; catatan data yang belum lengkap ditampilkan sebagai peringatan.
- **Pengeluaran**: pengeluaran dan pembayaran utang pemasok pada periode.
- **Outstanding DP**: saldo transaksi yang berstatus DP, dipisahkan dari piutang.
- **Piutang Tempo & Manual**: saldo akhir piutang dengan penjelasan saldo awal, tagihan baru, dan pembayaran bertanggal.
- **Loss Stok**: pergerakan stok bertanggal beserta catatan apabila nilai belum dapat dihitung karena data HPP belum tersedia.

## Perilaku antarmuka

- Setiap kartu memiliki tombol yang dapat digunakan dengan keyboard dan nama aksesibel sesuai label KPI.
- Tombol mengarahkan fokus ke kelompok rincian yang sesuai, menyorotnya sementara, lalu mengembalikan fokus ke kartu saat panel ditutup.
- Tautan dalam peta sumber tanggal membuka dan memfokuskan kelompok KPI yang sesuai.
- Pada layar kecil, rincian disusun satu kolom; layar lebih lebar memakai dua hingga tiga kolom agar angka, label, dan catatan tetap terbaca.
- Panel memakai biru dan jingga tema web, dengan warna semantik berbeda per KPI untuk membantu membedakan jenis angka tanpa mengubah nilai sumber.
