export type BillingCycle = 'monthly' | 'yearly';

export interface PricingTier {
  id: 'trial' | 'basic' | 'pro';
  name: string;
  tagline: string;
  monthlyPrice: number;
  yearlyPrice: number;
  cashierQuotaLabel: string;
  branchScopeLabel: string;
  recommended?: boolean;
  ctaLabel: string;
  ctaAction: 'register' | 'whatsapp';
  highlights: string[];
}

export interface ComparisonRow {
  feature: string;
  trial: string;
  basic: string;
  pro: string;
}

export interface PricingFaqItem {
  id: string;
  question: string;
  answer: string;
}

export const PRICING_TIERS: PricingTier[] = [
  {
    id: 'trial',
    name: 'Trial 14 Hari',
    tagline: 'Coba seluruh alur kasir, stok, dan cetak struk langsung di toko Anda sebelum berlangganan.',
    monthlyPrice: 0,
    yearlyPrice: 0,
    cashierQuotaLabel: 'Hingga 2 akun kasir',
    branchScopeLabel: '1 toko',
    ctaLabel: 'Mulai Trial 14 Hari',
    ctaAction: 'register',
    highlights: [
      'Akses penuh transaksi kasir & mode ecer/grosir',
      'Cetak struk thermal 58mm/76mm/80mm (USB & Bluetooth)',
      'Manajemen produk, stok minimum, & scanner barcode',
      'Laporan penjualan & laba kotor real-time'
    ]
  },
  {
    id: 'basic',
    name: 'Basic',
    tagline: 'Untuk toko retail, minimarket, dan grosir satu cabang yang membutuhkan pencatatan rapi.',
    monthlyPrice: 99000,
    yearlyPrice: 990000,
    cashierQuotaLabel: 'Hingga 3 akun kasir',
    branchScopeLabel: '1 toko',
    ctaLabel: 'Pilih Paket Basic',
    ctaAction: 'whatsapp',
    highlights: [
      'Semua fitur Trial tanpa batas waktu 14 hari',
      'Sinkronisasi cloud multi-perangkat (PC, tablet, HP)',
      'Pembelian restock, barang keluar, & catatan biaya',
      'Backup & ekspor-impor data Excel (.xlsx)'
    ]
  },
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'Untuk usaha berkembang dengan banyak kasir, kontrol akses ketat, dan pengelolaan lintas cabang.',
    monthlyPrice: 199000,
    yearlyPrice: 1990000,
    cashierQuotaLabel: 'Hingga 10 akun kasir',
    branchScopeLabel: 'Multi-cabang',
    recommended: true,
    ctaLabel: 'Pilih Paket Pro',
    ctaAction: 'whatsapp',
    highlights: [
      'Semua fitur Basic dengan kuota kasir lebih besar',
      'Perpindahan cabang cepat dari satu akun pemilik',
      'Pengaturan hak akses menu per kasir & admin',
      'Cetak nota faktur A4 & prioritas aktivasi WhatsApp'
    ]
  }
];

export const PRICING_COMPARISON: ComparisonRow[] = [
  {
    feature: 'Kuota akun aktif (owner/admin/kasir)',
    trial: '2 akun',
    basic: '3 akun',
    pro: '10 akun'
  },
  {
    feature: 'Transaksi POS ecer & grosir + diskon',
    trial: 'Termasuk',
    basic: 'Termasuk',
    pro: 'Termasuk'
  },
  {
    feature: 'Cetak struk thermal USB / Bluetooth',
    trial: 'Termasuk',
    basic: 'Termasuk',
    pro: 'Termasuk'
  },
  {
    feature: 'Cetak faktur grosir A4 / PDF',
    trial: 'Termasuk',
    basic: 'Termasuk',
    pro: 'Termasuk'
  },
  {
    feature: 'Sinkronisasi real-time multi-perangkat',
    trial: 'Termasuk',
    basic: 'Termasuk',
    pro: 'Termasuk'
  },
  {
    feature: 'Restock, stok keluar, biaya, & modal tahunan',
    trial: 'Termasuk',
    basic: 'Termasuk',
    pro: 'Termasuk'
  },
  {
    feature: 'Import / export Excel & backup lokal',
    trial: 'Termasuk',
    basic: 'Termasuk',
    pro: 'Termasuk'
  },
  {
    feature: 'Isolasi data per toko (multi-cabang)',
    trial: '1 toko',
    basic: '1 toko',
    pro: 'Multi-cabang'
  },
  {
    feature: 'Dukungan aktivasi & upgrade kuota',
    trial: 'Mandiri',
    basic: 'WhatsApp',
    pro: 'Prioritas WhatsApp'
  }
];

export const PRICING_CAPABILITIES = [
  {
    index: '01',
    title: 'Kasir cepat untuk ecer dan grosir',
    description:
      'Peralihan harga otomatis berdasarkan jumlah beli, diskon item/nota, pembayaran tunai maupun non-tunai, serta pemindaian barcode kamera.'
  },
  {
    index: '02',
    title: 'Printer thermal lokal tetap aman',
    description:
      'Pengaturan lebar kertas 58mm, 76mm, dan 80mm untuk koneksi USB/Bluetooth disimpan terpisah di tiap perangkat kasir tanpa saling menimpa.'
  },
  {
    index: '03',
    title: 'Pemantauan stok dan laba kotor',
    description:
      'Catat pembelian restock, barang keluar rusak/hilang, biaya operasional, dan lihat laporan harian hingga tahunan kapan saja.'
  },
  {
    index: '04',
    title: 'Data toko terpisah per akun',
    description:
      'Setiap toko memiliki ruang data tersendiri yang hanya dapat dibuka oleh pemilik dan kasir yang diundang dengan status aktif.'
  }
];

export const PRICING_FAQ: PricingFaqItem[] = [
  {
    id: 'trial-card',
    question: 'Apakah daftar Trial 14 Hari membutuhkan kartu kredit atau pembayaran awal?',
    answer:
      'Tidak. Anda cukup mendaftar dengan email dan password, lalu membuat toko pertama Anda. Masa aktif Trial 14 hari langsung terbuka otomatis.'
  },
  {
    id: 'expired-data',
    question: 'Apakah data penjualan hilang jika masa aktif lisensi habis?',
    answer:
      'Tidak hilang. Saat masa aktif berakhir, input transaksi baru dikunci sementara, tetapi data tetap tersimpan aman dan laporan masih bisa dibaca (read-only). Begitu diperpanjang, operasional langsung berjalan kembali.'
  },
  {
    id: 'upgrade-quota',
    question: 'Bagaimana jika toko saya membutuhkan lebih dari 10 kasir?',
    answer:
      'Anda dapat menghubungi admin melalui tombol WhatsApp pada halaman ini untuk menyesuaikan kuota kasir aktif sesuai kebutuhan operasional cabang Anda.'
  },
  {
    id: 'printer-support',
    question: 'Apakah bisa dipakai di komputer kasir dan HP Android sekaligus?',
    answer:
      'Ya. Transaksi, produk, dan laporan tersinkronisasi melalui cloud di seluruh perangkat yang login ke toko yang sama, sementara pengaturan printer thermal disimpan lokal di masing-masing perangkat.'
  }
];

export function formatRupiahSimple(amount: number): string {
  if (amount <= 0) return 'Rp0';
  return `Rp${amount.toLocaleString('id-ID')}`;
}
