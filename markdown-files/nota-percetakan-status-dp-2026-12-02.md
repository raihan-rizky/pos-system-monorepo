# Status DP pada Nota Percetakan

Tanggal: 2026-12-02

## Perubahan

- Nota transaksi berstatus `DP` menampilkan teks `Status pembayaran: DP · Belum lunas` pada header di pratinjau, PDF, dan hasil cetak.
- Daftar nota Percetakan menampilkan badge `DP` dan sisa pembayaran.
- Status berasal dari transaksi yang terhubung. Nota draft dan transaksi lunas tidak menerima label DP.

## Perhitungan sisa

Sisa ditampilkan sebagai nilai maksimum nol dari total transaksi dikurangi jumlah yang telah dibayar. Data pembayaran dan status transaksi tidak diubah.

## Dampak data

Tidak ada perubahan skema atau migrasi. Status `DP` sudah tersimpan pada transaksi.