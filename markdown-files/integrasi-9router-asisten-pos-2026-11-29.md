# Integrasi 9Router untuk Asisten POS

Asisten POS bisa memakai 9Router melalui API yang kompatibel dengan OpenAI. Integrasi ini hanya mengubah penyedia model untuk `/api/ai/chat`. Hak akses dan alat yang tersedia untuk pengguna tetap ditentukan oleh Asisten POS.

## Konfigurasi

1. Di dasbor 9Router, buka **Endpoint & Key** dan buat API key khusus untuk POS. Simpan key sebagai rahasia di server aplikasi.
2. Isi variabel di bawah ini pada lingkungan server yang ingin memakai 9Router. Di komputer pengembangan, gunakan `apps/web/.env.local` dan jalankan tunnel SSH ke `pos-vps`. Jika aplikasi berjalan langsung di `pos-vps`, alamat loopback yang sama mengarah ke 9Router tanpa tunnel.
3. Muat konfigurasi pada proses aplikasi. Buka Asisten POS dan kirim pertanyaan umum untuk memeriksa jawaban model. Coba juga pertanyaan yang memerlukan alat POS pada lingkungan dengan data uji.

```dotenv
AI_ASSISTANT_PROVIDER=9router
NINEROUTER_BASE_URL=http://127.0.0.1:20128/v1
NINEROUTER_API_KEY=<key-khusus-pos>
NINEROUTER_MODEL=cx/gpt-6-luna(max)
```

Untuk membuka tunnel dari komputer pengembangan:

```powershell
ssh -N -T -o ExitOnForwardFailure=yes -L 127.0.0.1:20128:127.0.0.1:20128 pos-vps
```

Pilih ID model atau nama combo yang tercantum di 9Router dan mendukung pemanggilan alat, jawaban JSON terstruktur, dan streaming. Pemilihan akun dikelola di 9Router. Isi percakapan dan hasil alat yang dipakai untuk menyusun jawaban akan diteruskan ke penyedia model yang dipilih.

Untuk kembali ke Nebius, gunakan `AI_ASSISTANT_PROVIDER=nebius` atau hapus variabel tersebut. Pertahankan konfigurasi Nebius jika diperlukan untuk OCR impor gambar produk.
