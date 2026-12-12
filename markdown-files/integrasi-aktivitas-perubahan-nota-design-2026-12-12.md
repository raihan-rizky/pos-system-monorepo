# Integrasi Aktivitas dan Perubahan Nota

Tanggal: 2026-12-12 (Asia/Jakarta / WIB).
Status: disetujui melalui instruksi implementasi penuh; implementasi sedang berjalan di branch `codex/receipt-preview`. Kemajuan aktual dicatat dalam `integrasi-aktivitas-perubahan-nota-execution-2026-12-12.md`.

## Tujuan dan keputusan pengguna

Pengguna memilih opsi 2: Aktivitas menjadi pintu masuk untuk memantau revisi nota dari semua pengguna yang sudah berhak mengedit nota. Pengguna dapat menyaring bagian yang berubah, melihat ringkasan perubahan dan selisih total, membuka revisi yang tepat, lalu kembali dengan filter tetap terpasang. Pengguna juga menyetujui pembuatan mockup interaktif dengan data contoh.

Tambahan permintaan pengguna: pengguna dapat melihat pratinjau struk dalam bentuk faktur yang sudah digunakan aplikasi, sekaligus melihat pratinjau perubahan langsung pada struk tersebut. Pengguna kemudian meminta implementasi penuh, push ke dev dan main, serta pemantauan deployment Coolify sampai berhasil. Instruksi lanjutan ini mengizinkan pelaksanaan dan rilis; tidak perlu meminta persetujuan rencana lagi.

Keberhasilan berarti Owner bisa menemukan siapa yang mengubah nota dan apa dampaknya tanpa membuka setiap nota satu per satu. Kemampuan melihat riwayat tidak memberikan hak mengedit transaksi.

Keputusan teknis dan batas cakupan di bawah adalah dasar implementasi yang dipilih. Catatan penelusuran di bagian akhir menggambarkan kondisi pada tahap desain; status implementasi terkini berada dalam catatan pelaksanaan.

## Pendekatan yang dipertimbangkan

| Pendekatan | Manfaat | Konsekuensi |
| --- | --- | --- |
| 1. Integrasi sederhana, tetap Sales | Filter khusus, tautan revisi, dan navigasi kembali memakai audit yang ada | Perubahan oleh pengguna lain tetap tidak tercakup |
| 2. Integrasi dengan pencatatan semua pengguna yang berhak | Memperkuat Aktivitas dan halaman revisi yang ada; dapat menyaring isi yang berubah | Perlu memperluas penulis audit, metadata aktivitas, query, serta pengujian izin dan migrasi |
| 3. Pusat pemeriksaan perubahan nota | Daftar lintas nota tersendiri, ringkasan agregat, dan pemeriksaan berurutan | Menambah halaman dan pola navigasi baru, dengan cakupan lebih besar |

Pengguna memilih **pendekatan 2**. Pekerjaan ini merupakan peningkatan lintas frontend dan backend, bukan sekadar penambahan tombol.

## Kondisi kode sekarang

- `transaction-activity` memiliki feed, filter nomor invoice, sumber/jenis, pelaku, tanggal WIB, timeline per ID transaksi, paginasi, pembaruan langsung, dan retensi dua bulan kalender.
- Metadata aktivitas belum membawa ID revisi nota, kategori perubahan, atau pasangan total khusus revisi. State filter masih berada di komponen; halaman hanya menerima pencarian awal dari URL.
- `recordReceiptChange` menyimpan snapshot sebelum/sesudah dalam transaksi database yang sama dengan perubahan bisnis. Predicate saat ini hanya menerima actor Sales dengan status sebelum perubahan `COMPLETED` atau `DP`.
- Audit sudah dipanggil dari perubahan rincian transaksi, item/struk utama, pajak, pembayaran piutang per nota, dan pembayaran piutang dari profil pelanggan. Jalur percetakan yang memakai editor item juga perlu diverifikasi saat implementasi.
- Halaman dan API `receipt-changes` memerlukan role Owner. Notifikasi perubahan Sales menuju URL revisi tertentu. Tombol kembali pada halaman revisi masih menuju `/history`.
- Beberapa label halaman perbandingan menyebut perubahan Sales pertama. Snapshot pertama adalah keadaan sebelum revisi pertama yang tercatat; tidak selalu keadaan ketika transaksi pertama dibuat.
- `ReceiptModal` memakai `RegularReceiptPreview` untuk faktur biasa dan mempunyai hook penyimpanan pajak serta aksi cetak. Nota percetakan memakai `PrintingReceiptModal`/`PrintingReceiptView`; view percetakan sudah memiliki penanda `data-receipt-field`. `ReceiptSnapshot` pada halaman audit saat ini merupakan daftar rincian, belum memakai bentuk faktur cetak tersebut.

## Cakupan dan batas

### Termasuk

- Mencatat revisi nyata dari setiap pengguna terautentikasi yang lolos izin edit pada endpoint asal, termasuk Owner, Admin, Kasir, dan Sales bila role tersebut memiliki izin terkait.
- Mempertahankan batas nota diproses yang sudah ada: status **sebelum perubahan** `COMPLETED` atau `DP`. Tempo yang memakai status `COMPLETED` termasuk.
- Filter khusus Perubahan nota, filter bagian yang berubah, ringkasan perubahan, total sebelum/sesudah dan selisihnya, tautan langsung ke revisi, serta pemulihan konteks Aktivitas.
- Pratinjau struk dari Aktivitas dan halaman revisi, pilihan Sebelum/Sesudah, penanda perubahan di bidang/baris struk, dan ringkasan perubahan yang terhubung ke penanda.
- Pada jendela Lihat Struk yang sudah ada, sediakan akses Perubahan nota bagi pembaca audit yang berhak; pengguna dapat beralih dari nota terkini ke pratinjau revisi di tempat yang sama.
- Memanfaatkan revisi Sales lama yang benar-benar tersimpan dan masih berada dalam retensi aktivitas.
- Memperbarui teks Perubahan nota agar sesuai dengan cakupan semua pengguna, Bantuan, katalog workflow AI Assistant, dokumentasi, dan Catatan Perubahan saat implementasi.

### Tidak termasuk

- Pemberian izin edit atau izin baca audit baru kepada role lain; perluasan status draf/menunggu menjadi audit revisi nota.
- Halaman audit lintas nota baru, persetujuan revisi, pembatalan revisi, ekspor, indikator sudah dibaca, atau statistik total naik/turun sebagai filter tambahan.
- Rekonstruksi revisi yang tidak pernah tersimpan, perubahan masa retensi, atau pengubahan tanggal kejadian historis.
- Perubahan kebijakan notifikasi: notifikasi yang sekarang khusus perubahan Sales tetap khusus Sales. Perluasan pencatatan tidak otomatis menambah notifikasi untuk setiap edit pengguna lain.
- Push, publish, deploy, atau penerapan migrasi ke database produksi tanpa instruksi pengguna.

## Pengalaman pengguna

### Aktivitas

Susunan halaman utama dipertahankan: filter di atas, navigasi tujuh hari, daftar aktivitas, dan timeline invoice di sisi kanan pada desktop. Pada layar kecil, timeline tetap memakai dialog yang dapat ditutup dengan keyboard dan mengembalikan fokus ke pemicunya.

Dropdown Jenis aktivitas memiliki pilihan **Perubahan nota** yang selalu tersedia bagi Owner yang memiliki akses Aktivitas, meskipun belum ada data. Ini adalah sumber aktivitas tersendiri dengan penanda visual dan teks yang konsisten.

Saat Perubahan nota dipilih, tampilkan kontrol **Bagian yang berubah** di bawah filter utama. Gunakan satu pilihan pada satu waktu, dengan nilai awal **Semua bagian**. Ini memperkecil kerumitan interaksi dan query. Filter bagian, nomor invoice, pelaku, serta rentang tanggal digabungkan dengan AND. Satu revisi yang mengubah beberapa kategori cocok dengan setiap kategori terkait, tetapi tetap menghasilkan satu baris.

Saat berpindah ke sumber lain, filter bagian dibersihkan agar tidak menjadi filter tersembunyi. Hapus filter mengembalikan seluruh filter ke nilai awal. Ganti filter mereset cursor feed; timeline invoice tetap menunjukkan seluruh aktivitas invoice yang boleh dilihat, terlepas dari filter feed.

Baris revisi memuat waktu WIB, nomor nota saat kejadian, nama pelaku yang tersimpan, label **Nota diperbarui**, ringkasan bagian yang berubah, dan **Total naik Rp …**, **Total turun Rp …**, atau **Total tetap**. Jangan menggunakan warna sebagai satu-satunya pembeda. Jumlah yang ditampilkan di header adalah jumlah aktivitas yang sudah dimuat, bukan klaim jumlah keseluruhan database.

### Kategori bagian

| Kunci stabil | Label pengguna | Aturan |
| --- | --- | --- |
| `products` | Produk & jumlah | Penambahan/penghapusan item, jumlah, satuan, identitas/deskripsi item, bahan, ukuran, atau catatan layanan |
| `pricing` | Harga & diskon | Harga satuan/terapan/asli atau diskon item/transaksi berubah; kenaikan total akibat jumlah saja tidak otomatis disebut perubahan harga |
| `payments` | Pembayaran | Metode, jumlah dibayar, kembalian, rincian pembayaran/piutang, atau status pembayaran dalam snapshot berubah |
| `customer` | Pelanggan | Identitas atau nama pelanggan berubah |
| `note` | Catatan | Catatan transaksi berubah |
| `tax` | Pajak | Tarif, metode, atau jumlah pajak berubah |
| `document` | Rincian nota | Nomor/tanggal nota, penanggung jawab Sales, atau dokumen percetakan berubah |

Kategori boleh bertumpang tindih bila perubahan memang menyentuh keduanya. Perubahan harga pada item yang tetap ada tidak diklasifikasikan sebagai penambahan produk. Item/baris percetakan yang ditambahkan atau dihapus dihitung sebagai perubahan produk; perubahan isi dokumen percetakan juga mendapat kategori Rincian nota. Pencocokan item mengikuti identitas dan aturan perbandingan yang sudah tersedia, tidak berdasarkan posisi array saja.

Kategori merupakan ringkasan dari snapshot yang sama dengan halaman perbandingan. ID teknis baris dan lebar kolom yang selama ini diabaikan tetap tidak membuat revisi baru. Perubahan yang belum dapat dipetakan secara khusus masuk Rincian nota; revisi valid tidak boleh hilang karena array kategori kosong.

### Timeline dan halaman revisi

Memilih baris membuka timeline invoice. Kartu revisi memperlihatkan kategori, total sebelum/sesudah, selisih, dan tombol **Lihat perubahan nota**. Setiap tombol mengarah ke `transactionId` dan `receiptChangeId` milik entri tersebut, bukan revisi terbaru atau hasil pencocokan waktu.

Halaman Perubahan nota tetap memakai perbandingan yang ada. Revisi dari tautan dipilih secara tepat. Bila ID revisi tidak ditemukan, tampilkan pemberitahuan yang jelas beserta pilihan membuka revisi yang tersedia; jangan menyajikan revisi terbaru seolah-olah itulah revisi yang diminta. Jika pengguna memilih revisi lain, parameter `change` ikut diperbarui dan konteks kembali tetap disimpan.

Gunakan label netral seperti **Sebelum revisi pertama yang tercatat** untuk mengganti penyebutan Sales pertama. Penjelasan ini berlaku pada nota awal dan keadaan kosong. Nota awal berarti snapshot sebelum audit pertama yang tersimpan.

Ketika berasal dari Aktivitas, tombol kembali menjadi **Kembali ke Aktivitas**. Pulihkan filter, invoice/aktivitas yang dipilih, dan posisi daftar sedekat mungkin. Bila entri telah kedaluwarsa atau izin berubah, pertahankan filter yang masih valid dan tampilkan keadaan kosong/akses yang sesuai. Tautan dari notifikasi dan menu transaksi yang tidak mempunyai konteks Aktivitas tetap kembali ke Riwayat.

### Pratinjau struk dan penanda perubahan

Gunakan bentuk faktur/nota yang sudah ada: kepala toko, identitas transaksi, tabel barang, jumlah, harga, total, pembayaran, serta catatan. Pratinjau revisi harus memperlihatkan nota; daftar pasangan nilai menjadi pendamping di sampingnya.

Titik masuk:

1. Header timeline memiliki **Pratinjau struk terkini**, mengikuti izin membaca transaksi/struk yang sudah ada.
2. Setiap kartu revisi memiliki **Pratinjau perubahan**, membuka revisi tepat dari kartu tersebut dengan sisi Sesudah dipilih.
3. Halaman Perubahan nota memiliki **Pratinjau struk**, mengikuti revisi yang sedang dipilih.
4. Jendela **Lihat Struk** memiliki pilihan **Nota terkini** dan **Perubahan nota** bagi Owner yang berhak membaca audit. Tab kedua menampilkan pilihan revisi yang tersimpan. Pengguna tanpa akses audit tetap mendapat pengalaman melihat struk biasa sesuai izinnya.

Dalam mode Perubahan nota, toolbar menampilkan revisi, pelaku, waktu WIB, pilihan **Sebelum / Sesudah**, dan sakelar **Tandai perubahan** yang aktif saat dibuka. Identitas revisi tetap terlihat ketika pengguna memperbesar atau menggulir nota. Tombol **Lihat rincian perubahan** membuka halaman perbandingan dengan ID revisi dan konteks kembali yang sama.

Pada desktop, nota menempati bagian utama dan panel ringkasan berada di kanan. Pada ponsel, panel ringkasan berada di bawah nota; tersedia Pas lebar dan zoom agar teks dapat dibaca dengan menggeser bagian nota tanpa membuat seluruh halaman melebar. Sediakan penutupan dengan Escape, pengelolaan fokus, serta pengembalian fokus ke tombol asal. Jika dibuka dari timeline modal pada layar kecil, jangan meninggalkan dua dialog aktif yang saling berebut fokus; pulihkan timeline saat pratinjau ditutup.

Penanda perubahan memakai latar/garis tipis yang tidak menggeser tata letak struk, nomor penanda yang sesuai ringkasan, serta label teks **Diubah**, **Ditambah**, atau **Dihapus**. Kuning menandai perubahan nilai, hijau penambahan, dan merah penghapusan. Pilihan Sebelum/Sesudah menampilkan isi versi itu secara utuh: item yang dihapus terlihat pada Sebelum; item yang ditambahkan terlihat pada Sesudah. Jangan menyisipkan item lama ke versi Sesudah seolah masih ada. Memilih ringkasan penambahan/penghapusan beralih ke sisi yang memuat item tersebut, lalu menggulir dan memfokuskan bidangnya.

Ringkasan menampilkan nilai sebelum dan sesudah serta total/dampaknya. Klik ringkasan harga, jumlah, pelanggan, pembayaran, atau catatan menyorot bidang yang sesuai pada nota. Total yang ikut berubah karena perubahan item boleh diberi penanda dampak, tetapi tidak dihitung sebagai edit mandiri yang menggandakan jumlah rincian. Jika sebuah rincian audit tidak dicetak pada format struk, tetap tampilkan ringkasannya dengan keterangan **Tidak tampil pada struk**; jangan menghilangkan audit atau menambah bidang baru ke faktur cetak hanya untuk membuat penanda.

Saat Tandai perubahan dimatikan, tampilkan isi versi yang sama dengan bentuk nota bersih. Pergantian sisi dan revisi tidak pernah mengubah transaksi. Mode revisi tidak menjalankan penyimpanan pajak, editor nota diproses, mutasi, atau cetak nota terkini secara tersirat. Aksi cetak normal tetap berada pada mode Nota terkini; pencetakan/ekspor snapshot historis bukan bagian penambahan ini.

### Sumber data dan pemakaian ulang renderer pratinjau

- Nota terkini memakai pembacaan transaksi yang sudah diotorisasi. Pratinjau perubahan memakai `before`/`after` dari `TransactionReceiptChange` yang dipilih; jangan menimpa harga, catatan, pembayaran, status, nama, atau dokumen historis dengan nilai transaksi sekarang.
- Pisahkan adapter presentasi snapshot dan renderer baca-saja dari container yang mengandung mutasi. Untuk nota reguler, gunakan/ekstrak presentasi `RegularReceiptPreview`; jangan memasukkan snapshot ke `ReceiptModal` biasa lalu membiarkan `useReceiptTax` atau aksi cetaknya berjalan. Untuk percetakan, gunakan dokumen yang tersimpan melalui `PrintingReceiptView` dengan kemampuan edit mati.
- Peta penanda berasal dari hasil perbandingan snapshot yang sama dengan halaman detail. Gunakan identitas item/baris yang stabil dan key bidang; jangan mencocokkan sel hanya dari teks harga/nama yang bisa sama pada beberapa item. Manfaatkan anchor percetakan yang tersedia dan tambahkan anchor presentasi reguler dengan perilaku default tetap sama.
- Snapshot audit belum menyimpan logo/alamat toko historis. Presentasi dapat memakai identitas toko saat ini, dengan keterangan kecil **Tampilan toko mengikuti pengaturan saat ini** bila relevan. Jangan mengklaim bahwa pratinjau merupakan salinan identik dokumen cetak pada masa lalu.
- Bila jenis atau bagian snapshot lama tidak lengkap, tampilkan rincian yang memang tersimpan dan status ketersediaan yang jelas; jangan mengambil barang/nominal terbaru untuk menambal versi lama. Bila transaksi terkini telah dihapus, audit tersimpan tetap dapat dipratinjau, sedangkan mode Nota terkini menyatakan bahwa nota tidak lagi tersedia.
- Data audit dimuat saat mode Perubahan nota dibuka, dengan scope pengguna/toko dan pemeriksaan Owner di server. Jangan mengambil snapshot audit untuk semua baris tabel Riwayat atau menambahkan isi audit ke respons struk untuk pengguna yang tidak berhak.

### URL, riwayat browser, dan keadaan tampilan

- Serialisasi filter Aktivitas dalam query `/history?tab=aktivitas`: `search`, `source`, `kind`, `actor`, `dateFrom`, `dateTo`, dan `section`. Parser hanya menerima nilai yang dikenal dan batas panjang yang sudah ditetapkan.
- Debounce teks tetap dipertahankan. Gunakan replace untuk perubahan filter agar satu pengetikan tidak membuat puluhan entri Back; push hanya untuk perpindahan halaman.
- Sertakan konteks kembali yang divalidasi saat membuka revisi. Hanya rute lokal `/history` dengan `tab=aktivitas` dan parameter yang diizinkan yang dapat digunakan; nilai URL eksternal atau path lain ditolak.
- ID transaksi/aktivitas terpilih digunakan untuk memulihkan panel dan penanda, bukan sebagai otorisasi. Posisi scroll dan halaman feed yang sudah dimuat dapat disimpan sementara per pengguna, toko, dan URL; hapus saat scope pengguna/toko berubah. Jangan menyimpan snapshot nota dalam localStorage.
- Refresh serta Back/Forward memulihkan filter dari URL. Bila cache halaman tidak tersedia, muat feed sesuai filter dan buka timeline dari ID transaksi yang masih diizinkan; tidak perlu memuat ulang seluruh halaman lama tanpa batas hanya untuk mengejar posisi scroll.
- Keadaan memuat, kosong, hasil filter kosong, koneksi putus, gagal memuat, dan izin ditolak mengikuti komponen yang sudah ada. Kesalahan fetch tidak menghapus filter atau menutup panel yang masih dapat digunakan.

## Akses dan privasi

Pencatatan semua pengguna tidak berarti semua pengguna dapat membaca revisi. Pemeriksaan detail tetap Owner pada toko yang sama, mengikuti aturan sekarang.

Untuk integrasi ini, sumber Perubahan nota beserta filter kategori, metadata, jumlah per hari, dan daftar jenis hanya tersedia kepada Owner yang juga mempunyai izin Aktivitas dan akses Riwayat. Server harus menerapkan pembatasan tersebut pada feed, timeline, pencarian, paginasi, facet, dan payload pembaruan langsung; menyembunyikan tombol saja tidak cukup. Permintaan eksplisit sumber/kategori audit oleh pengguna tanpa akses ditolak secara konsisten. Aktivitas lama yang sudah boleh dilihat role tersebut mengikuti izin Aktivitas yang sudah ada.

API detail dan halaman revisi tetap memeriksa Owner dan toko aktif. Toko diperoleh dari sesi server. Tautan yang dimanipulasi atau ID dari toko lain tidak membuka data. Status izin yang belum terverifikasi tidak menampilkan isi revisi.

## Penyimpanan dan alur tulis

Gunakan `TransactionReceiptChange` sebagai sumber snapshot permanen mengikuti kebijakan fitur asal. Jangan membuat salinan snapshot lengkap pada tabel aktivitas.

Tambahkan metadata opsional pada `TransactionActivity`:

- `receiptChangeId`: ID revisi yang stabil, nullable untuk aktivitas lain.
- `receiptChangeSections`: array kunci kategori, default kosong untuk aktivitas lain.
- `receiptTotalBefore` dan `receiptTotalAfter`: nilai uang opsional dengan presisi yang konsisten dengan model transaksi. DTO mengirim bentuk angka/representasi teruji yang aman untuk formatter aplikasi.

Gunakan `source = receipt_change`, `kind = receipt.changed`, dan kunci deduplikasi `receipt-change:<id-revisi>` dalam constraint unik `(storeId, eventKey)` yang sudah tersedia. Referensi audit tetap historis; penghapusan entitas transaksi/pengguna tidak boleh memutus audit atau menghapus aktivitas sebelum waktunya. Tambahkan indeks yang mendukung query sumber/kategori per toko; keputusan indeks akhir mengikuti query terukur, tanpa mengubah indeks paginasi yang sudah bekerja.

Satu helper murni membentuk deskripsi revisi dari pasangan snapshot: kategori, ringkasan, total sebelum/sesudah, dan arah selisih. Helper dipakai penulis baru dan pengisian metadata historis. Gunakan atau ekstrak aturan normalisasi/perbandingan yang sudah ada agar filter tidak bertentangan dengan halaman rincian.

Urutan atomik untuk edit yang valid:

1. Endpoint memeriksa izin bisnis dan konflik versi sesuai aturan yang sudah ada.
2. Ambil snapshot sebelum perubahan pada transaksi database/locking yang sama.
3. Terapkan perubahan bisnis, kemudian ambil snapshot sesudah.
4. Jika isi tidak berubah, jangan buat audit maupun aktivitas revisi.
5. Simpan audit, ambil ID dan waktu `createdAt`, kemudian tulis satu aktivitas revisi dengan ID, kategori, total, pelaku, dan waktu audit tersebut.
6. Jalankan notifikasi Sales yang sudah ada hanya untuk actor Sales. Commit atau rollback bisnis, audit, aktivitas, serta notifikasi bersama-sama.

Nama actor berasal dari identitas server yang terverifikasi, menggunakan nama atau username; fallback netral **Pengguna**, bukan Sales. Jangan menerima actor dari payload klien. Layanan otomatis tanpa actor tidak menjadi edit manual yang dibuat-buat.

Event bisnis yang sudah ada seperti perubahan rincian, pembayaran, stok, atau surat jalan tetap dipertahankan. Satu tindakan dapat menghasilkan event bisnis dan event audit dengan sumber berbeda. Filter Perubahan nota hanya menampilkan satu aktivitas per revisi, termasuk saat retry atau pengisian historis dijalankan kembali.

Audit call site yang wajib diperiksa dan diuji:

- `/api/transactions/[id]` untuk rincian/pelanggan/catatan/metode pembayaran serta cabang perubahan status yang sudah memanggil audit.
- `/api/transactions/[id]/items` untuk item, harga, kuantitas, koreksi struk utama, dan editor percetakan yang memakai jalur ini.
- `/api/transactions/[id]/tax`.
- `/api/transactions/[id]/pay-debt`.
- `/api/customers/[id]/pay-debt`, dengan satu revisi per nota yang memperoleh alokasi pembayaran.

Inventarisasi tambahan pada tahap rencana harus memastikan endpoint lain yang menyunting isi nota diproses tidak melewati helper audit. Status/produksi/stok murni tetap aktivitas bisnis kecuali ada perubahan snapshot melalui alur audit yang tercakup.

## Query, retensi, dan data lama

Filter kategori dijalankan di database sebelum limit/cursor dan sebelum agregasi jumlah harian. Jangan memfilter hanya 25 baris yang sudah dipaginasi. Bila `section` valid disertakan, normalisasikan sumber ke Perubahan nota; kombinasi sumber lain dan kategori ditolak parser agar tidak ada hasil menyesatkan.

Pencarian revisi harus dapat menemukan nomor nota sebelum maupun sesudah perubahan nomor. Gunakan snapshot audit terhubung yang dibatasi toko/izin atau metadata nomor terindeks yang diperlukan; jangan mencari berdasarkan ID revisi global tanpa batas toko. Timeline selalu berdasarkan ID transaksi stabil.

Retensi aktivitas tetap dua bulan kalender dalam WIB, dihitung dari waktu kejadian audit. Snapshot audit tetap mengikuti retensi fitur Perubahan nota; pembersihan aktivitas tidak menghapus snapshot audit.

Siapkan migrasi skema yang kompatibel dengan aktivitas lama dan prosedur pengisian aktivitas dari audit yang sudah tersimpan. Pengisian historis dibatasi pada audit yang belum kedaluwarsa menurut aturan aktivitas, memakai `createdAt` asli untuk waktu, hari WIB, dan expiry. Gunakan batch/cursor serta kunci deduplikasi yang sama. Prosedur tidak mengirim ulang notifikasi, tidak mengubah actor/nama historis, dan aman dijalankan kembali. Preview hitungan/dry-run disediakan sebelum penerapan ke lingkungan yang berisi data.

Revisi Sales lama yang masih berlaku dapat muncul setelah pengisian ini. Revisi pengguna lain yang tidak pernah dicatat tidak dibuat. Revisi lebih tua tetap bisa dibaca melalui halaman Perubahan nota jika sudah tersimpan, tetapi tidak dimasukkan kembali ke feed dua bulan.

## Verifikasi yang diperlukan pada implementasi

Gunakan `superpowers:test-driven-development`: tulis dan buktikan test gagal sebelum mengubah kode produk. Jangan menjalankan production build. Gunakan server development yang dikelola pengguna untuk pemeriksaan browser; jangan menyalakan/mematikan server setelah pekerjaan selesai.

- Unit: normalisasi snapshot, kategori tunggal/gabungan, perubahan harga dibanding perubahan jumlah, item ditambah/dihapus, percetakan, selisih total tetap/naik/turun, urutan array, dan perubahan teknis tanpa perubahan isi.
- Penulis/API: setiap actor dengan izin yang benar, actor tanpa izin, status awal COMPLETED/DP dibanding DRAFT/PENDING, perubahan nyata/no-op, rollback, retry, dan alokasi pembayaran beberapa nota.
- Akses: Owner dengan/tanpa izin Aktivitas, non-Owner dengan izin Aktivitas, pencabutan akses, link revisi langsung, nomor/ID/cursor toko lain, dan tidak bocornya kategori/jumlah audit melalui facet atau stream.
- Query: kombinasi filter, kategori sebelum paginasi, timestamp sama, nomor nota sebelum/sesudah, rentang hari WIB, serta batas expiry tepat sebelum/pada/sesudah waktu kedaluwarsa.
- Historis: waktu asli dipertahankan, revisi kedaluwarsa diabaikan, pengulangan tidak menggandakan event, rollback batch aman, dan tidak ada notifikasi ulang.
- Browser: memilih filter dan revisi, link membuka ID yang tepat, kembali/refresh/Back/Forward mempertahankan filter, ID revisi hilang, data kosong, retry, keyboard/fokus, desktop, serta layar kecil tanpa overflow.
- Pratinjau: nota reguler dan percetakan menggunakan nilai snapshot terpilih; Sebelum/Sesudah dan nomor penanda sesuai rincian; harga sama pada item berbeda tidak membuat penanda salah; item ditambah/dihapus berpindah ke sisi yang benar; total turunan tidak menggandakan hitungan perubahan.
- Pratinjau: sakelar penanda dan zoom, ringkasan menggulir ke bidang, fallback rincian yang tidak dicetak, snapshot lama tidak lengkap, dan audit transaksi yang sudah dihapus. Verifikasi modal/fokus pada ponsel serta penutupan kembali ke timeline/halaman asal.
- Pastikan membuka pratinjau historis tidak mengirim request mutasi dan tidak memasang hook penyimpanan. Uji bahwa Lihat Struk dan cetak nota terkini dari Riwayat, POS, serta pemakai bersama lainnya tetap memakai nilai terbaru dan tidak membawa penanda audit ke hasil cetak normal.
- Jalankan pemeriksaan lint dan TypeScript yang sesuai cakupan. Perluas pengujian hanya jika perubahan/failure menuntutnya.

## Dokumentasi, rilis, dan bagian yang ditentukan pelaksana

Perbarui HelpContent untuk cara memakai filter, kembali dari revisi, membuka pratinjau struk, memilih Sebelum/Sesudah, serta menemukan bagian yang berubah melalui penanda; perbarui workflow catalog untuk alur penelusuran dan pratinjau tersebut. Tambahkan Catatan Perubahan berbahasa Indonesia dengan `kind: improvement`, impact yang dinilai dari perubahan akses dan cakupan audit, tanggal rilis WIB yang sebenarnya, ID stabil, revision, highlight sesuai batas, rute, serta tiga langkah penggunaan. Gunakan screenshot aktual bebas data sensitif setelah implementasi, bukan menganggap mockup sebagai screenshot fitur jadi.

Pelaksana menentukan nama helper/component, pemisahan modul, indeks final, dan detail cache/scroll yang memenuhi kontrak di atas. Gunakan Next.js/TypeScript, React Query, komponen desain, dan formatter yang sudah ada; tidak diperlukan library UI baru.

Sebelum mengedit simbol produk, jalankan analisis dampak GitNexus dan laporkan caller, proses, serta tingkat risiko. Sebelum commit jalankan detect_changes. Siapkan seluruh perubahan dan verifikasi lokal tanpa push/deploy otomatis.

## Catatan penelusuran dan review desain

- Headroom MCP dan GitNexus MCP tidak tersedia pada sesi desain ini; kode dan keluaran diperiksa dalam potongan terbatas. Runner GitNexus lokal ada, tetapi executable/package yang siap digunakan belum tersedia; tidak dilakukan bootstrap dependency selama brainstorming.
- Tool subagent tidak tersedia pada sesi ini. Pemeriksaan builder dilakukan sendiri memakai `builder-check-prompt.md`: periksa apakah actor/status, akses pembaca, retensi historis, notifikasi, klasifikasi, ID revisi, dan navigasi kembali sudah dapat direncanakan tanpa menebak keputusan penting.
- Hasil pemeriksaan builder: keputusan penting sudah ditulis secara eksplisit. Batas status Selesai/DP, pembaca Owner, notifikasi tetap khusus Sales, dan pengisian revisi Sales historis merupakan usulan agen yang perlu diperiksa pengguna saat menyetujui desain. Detail helper, indeks, dan pemulihan scroll diserahkan kepada pelaksana sesuai kontrak yang ditulis.
- Pemeriksaan builder tambahan untuk pratinjau: dokumen menetapkan adapter snapshot tanpa hook mutasi, penanda berdasarkan identitas bidang/item, akses audit hanya bagi pembaca berhak, perlakuan item tambah/hapus dan bidang yang tidak dicetak, batas branding historis, serta pemulihan modal/fokus. Seluruh ketentuan tersebut masih merupakan rancangan untuk implementasi.
- Mockup terakhir: `.superpowers/brainstorm/1731-1797014829/content/pratinjau-struk-perubahan-nota.html` di checkout aktif, dengan sumber tambahan `receipt-preview.css` dan `receipt-preview.js`. Seluruh nama, nomor nota, dan nominal di mockup merupakan data contoh.
- Verifikasi artefak: kedua skrip inline lolos pemeriksaan sintaks bersama; 12 snapshot contoh Sebelum/Sesudah mempunyai subtotal, diskon, total, serta sisa tagihan yang konsisten. Halaman lokal setelah autentikasi sesi mengembalikan HTTP 200, judul yang benar, dialog struk, serta kontrol perbandingan dan penanda. Salinan desain di lokasi dokumentasi yang diwajibkan dan checkout aktif disamakan.
- Pemeriksaan desktop melalui Chrome berhasil setelah kendala awal browser bawaan. Dialog terbuka dari halaman revisi; Sebelum menampilkan harga 18.500, total 148.000, dan catatan Diambil sore; Sesudah menampilkan harga 21.000, total 168.000, dan catatan Dikirim Sabtu sore. Klik ringkasan Catatan transaksi menggulir struk ke catatan dan memberi penanda fokus visual yang sesuai. Tampilan faktur, panel ringkasan, dan penanda telah diperiksa melalui screenshot. Layout ponsel, seluruh kontrol zoom, serta pemulihan fokus keyboard belum diverifikasi melalui browser pada tahap mockup.
- Desain dan mockup merupakan artefak perencanaan. Belum ada perubahan kode produk atau migrasi database, dan belum ada klaim pengujian fitur produksi.
