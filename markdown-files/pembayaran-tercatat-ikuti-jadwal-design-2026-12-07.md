# Pembayaran tercatat mengikuti jadwal

## Perilaku yang disetujui

Pada **Ubah pembayaran** dan **Periksa jadwal**, bagian **Jadwal pembayaran** menyediakan **Tanggal bayar Transfer** untuk setiap tahap Transfer. Tanggal Giro menggunakan jatuh tempo tahap Giro. Saat **Ikuti jadwal pembayaran** dicentang, setiap tahap bernominal positif menghasilkan satu catatan dengan metode, nominal, dan tanggal tahap tersebut. Pratinjau memperlihatkan hasil sebelum pengguna menyimpan melalui koreksi pembelian.

Centang tampil aktif di **Ubah pembayaran** dan **Periksa jadwal** saat pengaturan invoice belum pernah disimpan. Pilihan yang disimpan berlaku setiap kali invoice dibuka kembali. Pengguna juga dapat mengaktifkannya secara sengaja saat mengedit detail daftar lama. Jika centang dilepas, pengguna dapat **Tambah pembayaran** dengan memilih Transfer atau Giro, mengisi nominal dan tanggal bayar, lalu meninjau dampak sebelum menyimpan. Catatan yang sudah tersimpan dapat diedit dalam mode manual.

Tanggal bayar efektif dalam WIB menentukan periode transfer di Laporan Keuangan Excel. Transfer Rp26.850.000 pada 18 November masuk ke November. Jika tanggal pada jadwal disimpan sebagai 1 Desember, transfer masuk ke Desember dan saldo November dihitung ulang. Giro bertanggal Desember masih menjadi bagian saldo pada akhir November.

## Pendekatan

Pendekatan yang dipilih menyimpan hasil sinkronisasi melalui transaksi koreksi yang sama dengan jadwal pembayaran. Cara ini memberi laporan tanggal bayar yang konsisten dan menyimpan perubahan dalam riwayat koreksi. Pendekatan menghitung dari jadwal saat membaca laporan juga dipertimbangkan. Pendekatan tersebut memerlukan perubahan pada setiap pembaca pembayaran dan konversi data saat mode dilepas.

## Aturan penyimpanan

- Pengaturan sinkronisasi per invoice dan tanggal Transfer per baris jadwal disimpan secara aditif. Tanggal Transfer dapat diisi dari catatan lama jika hanya ada satu tanggal yang relevan. Tahap Transfer bernominal positif perlu tanggal yang valid sebelum disinkronkan.
- Simpan pembayaran manual atau hasil jadwal bersama riwayat koreksi, dengan identitas pembayaran yang konsisten ketika penyimpanan dicoba ulang. Saldo, kartu dengan jadwal Giro, dan Excel menggunakan alokasi pembayaran efektif untuk menghindari penghitungan ganda. Riwayat pembayaran yang belum punya jadwal dapat dibuka dari **Ubah pembayaran** di Supplier.
- Jika penerimaan barang mengubah nominal jadwal yang sedang diikuti, simpan penyesuaian pembayaran di audit yang dibuat sistem dalam transaksi yang sama.
- Gunakan izin koreksi pembelian yang sama untuk meninjau dan menyimpan. Server memeriksa toko, versi, tanggal, jumlah, dan sumber pembayaran. Riwayat pembayaran sebelum koreksi tetap tersedia dalam audit.
- Koreksi layanan, bantuan di aplikasi, katalog prosedur AI, dan catatan perubahan diperbarui bersama perubahan fitur.
