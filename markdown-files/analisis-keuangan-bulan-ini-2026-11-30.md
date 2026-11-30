# Analisis Keuangan Bulan Ini

## Untuk pemilik toko

1. Buka **Laporan Keuangan → Laporan Lengkap**, atau pilih **Analisis Keuangan Bulan Ini** di Pak Teladan.
2. Baca kesimpulan, badge, grafik, dan saran pada lima area. Klik judul masing-masing area untuk membuka atau melipat kartu. Browser menyimpan pilihan per akun dan toko.
3. Klik angka tebal untuk membuka popup perhitungan. Pilih kelompok sumber atau halaman berikutnya jika diperlukan. Klik nomor nota untuk melihat item saat analisis disimpan dan nota terbaru. Pilih **Kembali ke sumber angka** untuk kembali ke perhitungan.
4. Jika berizin, klik **Analisis AI Keseluruhan** untuk menganalisis kembali bulan ini. Hasil terbaru yang berhasil tersimpan dan bisa dibuka dari kedua tempat.

Analisis memakai tanggal 1 hingga tanggal yang tercantum dalam WIB. Pembanding omzet memakai jumlah hari yang sama. Laba parsial hanya mencakup biaya yang tercatat. Panel sumber memisahkan angka saat analisis disimpan dari isi nota terbaru.

Tautan **Ringkasan Keuangan 7 Minggu** di Catatan Perubahan tetap membuka ringkasan lama yang tersimpan.

## Akses, jadwal, dan penyimpanan

- Akses mengikuti RBAC Analisis AI Keuangan, halaman Laporan Keuangan, dan izin baca sumber keuangan. Pembuatan hasil memerlukan izin membuat Analisis AI Keuangan.
- Sumber angka dibatasi ke toko pengguna dan versi hasil yang diminta. Nomor nota membuka data transaksi lewat izin transaksi yang sudah ada.
- Job produksi tetap memakai timer yang sama, Senin pukul 07.00 WIB. Kode job memperbarui analisis bulan berjalan. Dev tidak memakai jadwal otomatis itu.
- Hasil analisis dan sumber angka disimpan bersama dalam tabel analisis. Nominal dihitung oleh laporan, dan satu permintaan ke 9Router mengirim ringkasan angka serta konteks analisis sebelumnya.
- Terapkan migrasi `20261130150000_monthly_financial_ai_analysis` sebelum menjalankan job atau membuat hasil baru. Batasi verifikasi VPS pada profil dan basis data yang sesuai. Cocokkan tanggal Catatan Perubahan dengan tanggal rilis WIB saat menerbitkan.
