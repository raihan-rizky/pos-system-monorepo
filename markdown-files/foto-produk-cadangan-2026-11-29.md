# Pemulihan foto produk di Kasir dan Produk

Kasir dan tampilan kartu Produk memuat foto dari URL yang tersimpan. Jika permintaan pertama gagal, browser mencoba satu kali melalui endpoint foto di aplikasi. Jika percobaan itu juga gagal atau produk belum memiliki foto, kartu menampilkan gambar atau ikon kategori.

Endpoint cadangan menggunakan sesi pengguna, izin baca produk, dan batas toko. Endpoint mengambil objek dari bucket R2 yang dikonfigurasi untuk lingkungan tersebut. Pada produk dengan beberapa satuan, kartu memakai ID satuan pemilik foto agar foto yang dimuat sama dengan foto yang semula dipilih untuk kartu.

Untuk memeriksa perbaikan, buka Kasir dan tampilan kartu Produk. Cari barang yang sudah memiliki foto dan periksa bahwa foto tampil ketika URL utama gagal. Periksa juga bahwa produk tanpa foto tetap menampilkan kategori.
