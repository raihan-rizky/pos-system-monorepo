import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import HelpContent, { HELP_ROLE_CONTENT } from '../components/HelpContent';
import { HELP_VISUAL_PAGE_CONFIG } from '../components/help-visual-registry';

describe('HelpContent', () => {
  it('explains the POS pill filters and active unit label', () => {
    const text = JSON.stringify(HELP_ROLE_CONTENT.CASHIER);

    expect(text).toContain('dua baris pill');
    expect(text).toContain('CETAK');
    expect(text).toContain('SPANDUK');
    expect(text).toContain('Satuan dipilih');
    expect(text).not.toContain('dropdown subkategori');
  });

  it.each(['OWNER', 'ADMIN', 'CASHIER'])('explains manual receivable creation and payment for %s', role => {
    const text = JSON.stringify(HELP_ROLE_CONTENT[role]);
    for (const phrase of ['Piutang manual', 'Tambah Piutang', 'tanggal utang', 'jatuh tempo', 'customer.receivable.read', 'customer.receivable.create', 'customer.receivable.payment.create', 'customer.read', 'satu metode', 'Riwayat pembayaran']) expect(text).toContain(phrase);
    expect(text).toContain('Semua piutang');
    expect(text).not.toContain('filter Lunas atau Semua');
    expect(text).toContain('tidak dapat dihapus');
    expect(text).toContain('termasuk yang sudah lunas');
  });
  it('documents the Piutang KPI scope, dates, and separation from DP', () => {
    const owner = HELP_ROLE_CONTENT.OWNER.find(item => item.id === 'owner-reports')!;
    const sales = HELP_ROLE_CONTENT.SALES.find(item => item.id === 'sales-daily-income')!;
    const ownerText = JSON.stringify(owner);
    const salesText = JSON.stringify(sales);

    expect(ownerText).toContain('Piutang Tempo dan Piutang Manual');
    expect(ownerText).toContain('Dashboard memakai saldo sampai hari ini');
    expect(ownerText).toContain('Setiap KPI menampilkan komponen, total, dan dasar tanggalnya');
    expect(ownerText).toContain('Setiap kartu KPI punya tombol Lihat rincian angka untuk membuka rincian metrik terkait');
    expect(ownerText).toContain('Peta Arus Keuangan menghubungkan basis tanggal ke rincian KPI');
    expect(ownerText).toContain('pilih tautan KPI pada tanggal sumber');
    expect(ownerText).toContain('mutasi stok, atau saldo sampai tanggal akhir');
    expect(ownerText).toContain('saldo awal, tagihan baru, pembayaran yang tercatat, dan saldo akhir');
    expect(ownerText).toContain('Pembayaran setelah tanggal akhir belum mengurangi saldo periode itu');
    expect(ownerText).toContain('Lihat piutang (customer.receivable:read)');
    expect(ownerText).toContain('filter Jenis transaksi');
    expect(ownerText).toContain('klik baris nota untuk membuka popup nota');
    expect(salesText).toContain('Piutang merangkum sisa transaksi Tempo, Piutang Nota, dan Piutang Manual');
    expect(salesText).toContain('tanggal pilihan');
    expect(salesText).toContain('Lihat piutang (customer.receivable:read)');
    expect(ownerText).toContain('Outstanding DP tampil terpisah dari Piutang');
    expect(salesText).toContain('Sisa transaksi berstatus DP. Tidak termasuk Tempo, Piutang Nota, atau Piutang Manual.');
  });
  it('explains editable draft numbers and prefilled WIB dates', () => {
    const text = JSON.stringify(HELP_ROLE_CONTENT);
    expect(text).toContain('Gunakan otomatis');
    expect(text).toContain('langsung terisi');
    expect(text).toContain('No. Faktur');
    expect(text).toContain('modal Cetak Nota Penawaran');
    expect(text).toContain('disimpan ke transaksi sebelum dicetak');
  });
  it.each(['OWNER', 'ADMIN', 'INVENTORY'])('guides the current stock-group stages and permissions for %s', (role) => {
    const guide = HELP_ROLE_CONTENT[role].find(item => item.id === `${role.toLowerCase()}-stock-group`)!;
    const text = guide.steps.map(step => `${step.title} ${step.description}`).join(' ');
    for (const label of ['Buat atau gabungkan grup stok', 'Tujuan grup', 'Satuan dan stok', 'Tinjau dan simpan', 'Tetapkan stok akhir', 'langsung', 'persetujuan', 'HPP belum diisi', 'Tambah satuan', 'Riwayat', 'product.update', 'inventory.update']) {
      expect(text).toContain(label);
    }
    expect(text).toContain('tidak dijumlahkan');
    expect(text).toContain('satuan acuan grup tujuan tetap');
    expect(text).not.toContain('Atur Grup Stok');
    expect(guide.steps[0].visual?.target).toBe('products-table');
    expect(guide.steps.find(step => step.title === 'Ajukan perubahan stok di Inventori')?.visual?.page).toBe('inventory');
  });
  it('labels the inventory closing panel as Check Out in visual guides', () => {
    const target = HELP_VISUAL_PAGE_CONFIG.inventory.groups.flatMap(group => group.targets).find(entry => entry.key === 'inventory-day-session');
    expect(target?.label).toBe('Check Out');
  });
  it('guides inventory staff to tasks and check-out without check-in', () => {
    const content = JSON.stringify(HELP_ROLE_CONTENT.INVENTORY);
    expect(content).not.toMatch(/check\s*in|morning check/i);
    expect(content).toContain('langsung');
    expect(content).toContain('Check Out');
    expect(content).toContain('alasan pengecualian');
  });

  it.each(['OWNER', 'ADMIN'])('explains the product unit filter for %s', (role) => {
    const descriptions = HELP_ROLE_CONTENT[role].flatMap(guide => guide.steps.map(step => step.description)).join(' ');
    expect(descriptions).toContain("pilih 'Satuan'");
    expect(descriptions).toContain("Semua satuan");
    expect(descriptions).toContain("halaman pertama");
  });

  it('documents transaction-owned stock for new Surat Jalan records', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="SALES" searchQuery="Membuat Surat Jalan" />
    );

    expect(html).toContain(
      'Stok barang dikurangi saat transaksi disimpan atau disetujui',
    );
    expect(html).toContain(
      'Surat Jalan transaksi baru tidak mengurangi stok lagi',
    );
  });

  it('explains responsive preview and device-appropriate modal zoom', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="OWNER" />
    );

    expect(html).toContain('data-help-preview-tip="true"');
    expect(html).toContain('Tips Melihat Panduan Visual');
    expect(html).toContain('mengikuti ukuran perangkat');
    expect(html).toContain('cubit layar');
    expect(html).toContain('zoom 1×–3×');
    expect(html).toContain('scrollbar internal');
  });

  it('renders informal AI assistant description correctly', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="AI_ASSISTANT" />
    );

    // Verify informal description
    expect(html).toContain('Kenalan dulu yuk sama Pak Teladan!');
    expect(html).toContain('operasional toko biar makin gampang');

    // Verify informal list responsibilities
    expect(html).toContain('Ngasih tau cara pakai menu');
    expect(html).toContain('Ngecek sisa stok barang');
    expect(html).toContain('Nyari kontak supplier');
    expect(html).toContain('Ngerangkum keuangan harian toko');
    expect(html).toContain('minta klarifikasi singkat');
  });

  it('renders informal AI assistant step titles', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="AI_ASSISTANT" />
    );

    // Verify titles of features
    expect(html).toContain('Cek Harga Jual Barang Super Cepat');
    expect(html).toContain('Intip Sisa Stok Barang di Gudang');
    expect(html).toContain('Cari Barang yang Stoknya Mau Habis');
    expect(html).toContain('Pantau Omzet &amp; Cuan Toko');
    expect(html).toContain('Cek Transaksi Pending &amp; Draft');
  });

  it('explains that quick prompts follow role tools while owner glow prompts stay available', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="AI_ASSISTANT" searchQuery="quick prompt role" />
    );

    expect(html).toContain('quick prompt');
    expect(html).toContain('tool yang tersedia untuk role');
    expect(html).toContain('Rekap finansial bulanan');
    expect(html).toContain('Rekap pelanggan bulanan');
  });

  it('explains unread notification badges and Pak Teladan alerts', () => {
    const ownerHtml = renderToStaticMarkup(
      <HelpContent targetRole="OWNER" searchQuery="Tandai semua dibaca" />
    );
    const assistantHtml = renderToStaticMarkup(
      <HelpContent targetRole="AI_ASSISTANT" searchQuery="notifikasi belum dibaca" />
    );

    expect(ownerHtml).toContain('badge merah');
    expect(ownerHtml).toContain('Tandai semua dibaca');
    expect(ownerHtml).toContain('Pembelian Barang');
    expect(ownerHtml).toContain('tab &gt;');
    expect(ownerHtml).toContain('geser');
    expect(ownerHtml).toContain('sembunyikan');
    expect(ownerHtml).toContain('posisi terakhir');
    expect(assistantHtml).toContain('Pak Teladan');
    expect(assistantHtml).toContain('notifikasi belum dibaca');
    expect(assistantHtml).toContain('gulir daftar vertikal');
  });

  it('documents the Goods Purchase inbound receipt submission flow', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="INVENTORY" searchQuery="Ajukan ke Owner" />
    );

    expect(html).toContain('Ajukan ke Owner');
    expect(html).toMatch(/pilih Pembelian Barang/i);
    expect(html).toContain('Sesuai');
    expect(html).toContain('Tidak Sesuai');
    expect(html).toContain('jumlah diterima berbeda');
    expect(html).toContain('penerimaan lain yang masih PENDING');
    expect(html).not.toContain('pilih invoice');
  });

  it('documents Log OUT verification and the Owner actions for approved internal usage', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="INVENTORY" searchQuery="Verifikasi Log OUT" />
    );

    expect(html).toContain('Log OUT Belum Diverifikasi');
    expect(html).toContain('Setujui');
    expect(html).toContain('Perlu Koreksi');
    expect(html).toContain('tombol Koreksi');
    expect(html).toContain('Owner juga dapat mengoreksi atau membatalkan pemakaian yang sudah disetujui');
    expect(html).toContain('Riwayat → Log Stok selama hari stok masih terbuka');
  });

  it('documents the individual stock update via the edit product button', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="ADMIN" searchQuery="Mengubah Stok Individual" />
    );

    expect(html).toContain('Mengubah Stok Individual');
    expect(html).toContain('Ubah Stok Saat Ini');
    expect(html).toContain('Simpan Perubahan');
  });

  it('documents product-first mass stock update modes for stock groups', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="INVENTORY" searchQuery="Mengatur Grup Stok" />
    );

    expect(html).toContain('Update Stok');
    expect(html).toContain('Banyak Produk (Massal)');
    expect(html).toContain('Cari produk');
    expect(html).toContain('Stok Bersama');
    expect(html).toContain('Stok Produk Ini');
    expect(html).toContain('pilih satu produk saja per grup stok');
  });

  it('documents the bulk product price and HPP mapping safeguard', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="OWNER" searchQuery="Import Massal Produk" />
    );

    expect(html).toContain('Mapping Harga Jual &amp; HPP');
  });

  it('documents the dedicated Update Stok guide for Owner, Admin, and Inventory roles', () => {
    const ownerHtml = renderToStaticMarkup(
      <HelpContent targetRole="OWNER" searchQuery="Update Stok" />
    );
    expect(ownerHtml).toContain('Update Stok');
    expect(ownerHtml).toContain('Satu Produk (Single)');
    expect(ownerHtml).toContain('Banyak Produk (Bulk)');
    expect(ownerHtml).toContain('Update satu produk');
    expect(ownerHtml).toContain('Update Stok Massal');
    expect(ownerHtml).toContain('Atur Aksi &amp; Jumlah');
    expect(ownerHtml).toContain('Thumbnail/foto produk');
    expect(ownerHtml).toContain('foto produk/varian');
    expect(ownerHtml).not.toContain('Buka Update Stok Massal');
    expect(ownerHtml).not.toContain('klik tab &#x27;Transaksi&#x27;');

    const adminHtml = renderToStaticMarkup(
      <HelpContent targetRole="ADMIN" searchQuery="Update Stok" />
    );
    expect(adminHtml).toContain('Update Stok');
    expect(adminHtml).toContain('Satu Produk (Single)');
    expect(adminHtml).toContain('Banyak Produk (Bulk)');
    expect(adminHtml).toContain('Thumbnail/foto produk');
    expect(adminHtml).not.toContain('Buka Update Stok Massal');
    expect(adminHtml).not.toContain('klik tab &#x27;Transaksi&#x27;');

    const invHtml = renderToStaticMarkup(
      <HelpContent targetRole="INVENTORY" searchQuery="Update Stok" />
    );
    expect(invHtml).toContain('Update Stok');
    expect(invHtml).toContain('Satu Produk (Single)');
    expect(invHtml).toContain('Banyak Produk (Bulk)');
    expect(invHtml).toContain('Thumbnail/foto produk');
    expect(invHtml).not.toContain('Buka Update Stok Massal');
    expect(invHtml).not.toContain('klik tab &#x27;Transaksi&#x27;');
  });

  it('shows the custom invoice date guide for Admin users', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="ADMIN" searchQuery="tanggal invoice" />
    );
    const normalizedHtml = html.toLowerCase();

    expect(html).toContain('Mengubah Tanggal Invoice');
    expect(html).toContain('Ubah Tanggal Invoice');
    expect(normalizedHtml).toContain('alasan perubahan');
    expect(normalizedHtml).toContain('cetak ulang invoice final');
  });

  it('documents POS cart quick product and price editing', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="CASHIER" searchQuery="Edit Cepat Produk" />
    );

    expect(html).toContain('Edit Cepat Produk di Keranjang POS');
    expect(html).toContain('Harga Normal, Harga Agen, dan Harga Dinas');
    expect(html).toContain('Ubah Harga Nota');
    expect(html).toContain('Harga custom');
    expect(html).toContain('Kembalikan harga otomatis');
    expect(html).toContain('Harga Khusus toko nonaktif');
    expect(html).toContain('izin edit produk');
  });

  it('documents R2-first proof uploads and prnt.sc only as a storage fallback', () => {
    const ownerHtml = renderToStaticMarkup(
      <HelpContent targetRole="OWNER" searchQuery="bukti transaksi" />
    );
    const cashierHtml = renderToStaticMarkup(
      <HelpContent targetRole="CASHIER" searchQuery="bukti transaksi" />
    );
    const inventoryHtml = renderToStaticMarkup(
      <HelpContent targetRole="INVENTORY" searchQuery="bukti kebersihan" />
    );

    for (const html of [ownerHtml, cashierHtml, inventoryHtml]) {
      expect(html).toContain('Pilih gambar bukti');
      expect(html).toContain('prnt.sc');
      expect(html).toContain('R2');
      expect(html).toContain('Putar');
      expect(html).toContain('Unggah foto');
    }
    expect(ownerHtml).not.toContain('Unggah Bukti (prnt.sc)');
    expect(cashierHtml).not.toContain('Unggah Gambar ke prnt.sc');
    expect(ownerHtml).toContain('dikompresi');
    expect(ownerHtml).toContain('Lepaskan foto');
    expect(ownerHtml).toContain('File foto pengeluaran tetap tersimpan');
    expect(ownerHtml).toContain('proof_upload');
  });

  it('documents that uploaded product images are stored in R2', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="ADMIN" searchQuery="Kelola Produk" />
    );

    expect(html).toContain('foto produk');
    expect(html).toContain('Cloudflare R2');
    expect(html).toContain('Foto yang diunggah disimpan di Cloudflare R2');
  });

  it('documents the owner-only selective database reset safety flow', () => {
    const html = renderToStaticMarkup(
      <HelpContent targetRole="OWNER" searchQuery="Reset Database" />
    );

    expect(html).toContain('Reset Database');
    expect(html).toContain('RESET DATABASE');
    expect(html).toContain('toko yang sedang login');
    expect(html).toContain('data terkait');
    expect(html).toContain('tidak ada seed otomatis');
  });

  it('documents the owner shift toggle and cashier behavior', () => {
    const ownerHtml = renderToStaticMarkup(
      <HelpContent targetRole="OWNER" searchQuery="Shift Kasir" />
    );
    const cashierHtml = renderToStaticMarkup(
      <HelpContent targetRole="CASHIER" searchQuery="popup shift" />
    );

    expect(ownerHtml).toContain('Gunakan Shift Kasir');
    expect(ownerHtml).toContain('dipause, bukan ditutup');
    expect(ownerHtml).toContain('resume');
    expect(cashierHtml).toContain('popup shift');
    expect(cashierHtml).toContain('Owner');
  });
});
