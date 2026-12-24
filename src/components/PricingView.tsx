import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  MessageCircle,
  ArrowLeft
} from 'lucide-react';
import { SAAS_CONFIG } from '../config/saasConfig';
import {
  PRICING_CAPABILITIES,
  PRICING_COMPARISON,
  PRICING_FAQ,
  PRICING_TIERS,
  formatRupiahSimple,
  type BillingCycle,
  type PricingTier
} from '../config/pricingConfig';

interface PricingViewProps {
  onGoToLogin: () => void;
  onGoToRegister: () => void;
  onBackToApp?: () => void;
  currentStoreName?: string | null;
  currentStoreId?: string | null;
}

export function PricingView({
  onGoToLogin,
  onGoToRegister,
  onBackToApp,
  currentStoreName,
  currentStoreId
}: PricingViewProps) {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [openFaqId, setOpenFaqId] = useState<string | null>(PRICING_FAQ[0]?.id ?? null);

  const sanitizedWa = SAAS_CONFIG.adminWaPhone.replace(/\D/g, '') || '6281234567890';

  const buildWhatsappUrl = (tier: PricingTier): string => {
    const cycleLabel = billingCycle === 'yearly' ? 'Tahunan (hemat 2 bulan)' : 'Bulanan';
    const priceValue = billingCycle === 'yearly' ? tier.yearlyPrice : tier.monthlyPrice;
    const storeSuffix = currentStoreName
      ? ` untuk toko "${currentStoreName}"${currentStoreId ? ` (ID: ${currentStoreId})` : ''}`
      : '';
    const message = `Halo Admin ${SAAS_CONFIG.appName}, saya ingin mengaktifkan paket ${tier.name} - ${cycleLabel} (${formatRupiahSimple(priceValue)})${storeSuffix}.`;
    return `https://wa.me/${sanitizedWa}?text=${encodeURIComponent(message)}`;
  };

  const scrollToSection = (id: string) => {
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans antialiased">
      {/* Top Bar Contract: 3 zones, single line */}
      <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-slate-950/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-4 sm:px-6">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 truncate max-w-[200px] sm:max-w-none"
          >
            {SAAS_CONFIG.appName}
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
            <button
              type="button"
              onClick={() => scrollToSection('paket')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Paket
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('fitur')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Fitur
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('perbandingan')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Perbandingan
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('faq')}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              FAQ
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {onBackToApp ? (
              <button
                type="button"
                onClick={onBackToApp}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Kembali ke Kasir
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoToLogin}
                className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
              >
                Masuk
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-6xl px-4 sm:px-6">
        {/* Hero Proposition */}
        <section className="py-16 sm:py-24 border-b border-slate-800/80">
          <div className="max-w-3xl">
            <p className="text-sm font-medium text-amber-400 mb-3">
              Paket berlangganan transparan · Tanpa biaya instalasi
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white leading-[1.12] [text-wrap:balance]">
              Kasir cloud multi-toko dengan laporan stok dan laba rugi rapi.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300">
              Kelola penjualan ecer dan grosir, cetak struk thermal dari komputer maupun HP Android, dan pantau kinerja tiap cabang dari satu akun pemilik.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onGoToRegister}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-6 py-3 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0"
              >
                Mulai Trial 14 Hari
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('paket')}
                className="text-sm font-medium text-slate-300 underline decoration-slate-600 underline-offset-4 transition-colors hover:text-white hover:decoration-slate-300 whitespace-nowrap shrink-0"
              >
                Bandingkan paket Basic &amp; Pro
              </button>
            </div>
          </div>

          {/* Quiet factual summary row */}
          <div className="mt-12 grid grid-cols-2 sm:grid-cols-4 gap-6 pt-8 border-t border-slate-800/70">
            <div>
              <div className="font-display text-2xl font-bold text-white tabular-nums">14 hari</div>
              <div className="mt-1 text-xs text-slate-400">Masa coba gratis</div>
            </div>
            <div>
              <div className="font-display text-2xl font-bold text-white tabular-nums">58 / 76 / 80 mm</div>
              <div className="mt-1 text-xs text-slate-400">Ukuran struk thermal</div>
            </div>
            <div>
              <div className="font-display text-2xl font-bold text-white tabular-nums">USB &amp; BT</div>
              <div className="mt-1 text-xs text-slate-400">Dukungan printer lokal</div>
            </div>
            <div>
              <div className="font-display text-2xl font-bold text-white tabular-nums">Hemat 2 bln</div>
              <div className="mt-1 text-xs text-slate-400">Untuk pembayaran tahunan</div>
            </div>
          </div>
        </section>

        {/* Pricing Tiers */}
        <section id="paket" className="py-16 sm:py-20 border-b border-slate-800/80 scroll-mt-16">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 mb-12">
            <div className="max-w-xl">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
                Pilih paket sesuai jumlah kasir toko Anda
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Harga sudah mencakup pembaruan aplikasi dan pencadangan data cloud harian.
              </p>
            </div>

            {/* Interactive Segmented Control: Monthly / Yearly */}
            <div
              role="group"
              aria-label="Siklus tagihan"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 p-1 border border-slate-800 self-start sm:self-auto"
            >
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  billingCycle === 'monthly'
                    ? 'bg-slate-100 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Bulanan
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('yearly')}
                className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  billingCycle === 'yearly'
                    ? 'bg-slate-100 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Tahunan (hemat 2 bln)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            {PRICING_TIERS.map((tier) => {
              const displayedPrice =
                billingCycle === 'yearly' ? tier.yearlyPrice : tier.monthlyPrice;
              const isFree = displayedPrice === 0;
              const periodText = isFree
                ? 'selama 14 hari'
                : billingCycle === 'yearly'
                ? '/ tahun'
                : '/ bulan';

              return (
                <article
                  key={tier.id}
                  className={`flex flex-col rounded-2xl p-6 sm:p-7 border transition-colors ${
                    tier.recommended
                      ? 'border-amber-500/60 bg-slate-900'
                      : 'border-slate-800 bg-slate-900/60'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="font-display text-xl font-bold text-white">
                      {tier.name}
                    </h3>
                    {tier.recommended && (
                      <span className="text-xs font-semibold text-amber-400">
                        Paling populer
                      </span>
                    )}
                  </div>

                  <p className="mt-2 text-sm leading-relaxed text-slate-400">
                    {tier.tagline}
                  </p>

                  <div className="mt-6 flex items-baseline gap-2">
                    <span className="font-display text-4xl font-bold tracking-tight text-white tabular-nums">
                      {formatRupiahSimple(displayedPrice)}
                    </span>
                    <span className="text-xs text-slate-400 whitespace-nowrap">
                      {periodText}
                    </span>
                  </div>

                  <div className="mt-2 text-xs text-slate-400">
                    <span>{tier.cashierQuotaLabel}</span>
                    <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
                    <span>{tier.branchScopeLabel}</span>
                  </div>

                  {!isFree && billingCycle === 'yearly' && (
                    <p className="mt-1.5 text-xs text-amber-400 tabular-nums">
                      Setara {formatRupiahSimple(Math.round(tier.yearlyPrice / 12))}/bulan
                    </p>
                  )}

                  <ul className="mt-6 flex-1 space-y-3 border-t border-slate-800 pt-6 text-sm text-slate-200">
                    {tier.highlights.map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-8">
                    {tier.ctaAction === 'register' ? (
                      <button
                        type="button"
                        onClick={onGoToRegister}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-700"
                      >
                        {tier.ctaLabel}
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    ) : (
                      <a
                        href={buildWhatsappUrl(tier)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-bold transition-colors ${
                          tier.recommended
                            ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                            : 'border border-slate-700 bg-slate-800 text-white hover:bg-slate-700'
                        }`}
                      >
                        <MessageCircle className="h-4 w-4" />
                        {tier.ctaLabel}
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Core Capabilities (Editorial numbered layout) */}
        <section id="fitur" className="py-16 sm:py-20 border-b border-slate-800/80 scroll-mt-16">
          <div className="max-w-2xl mb-12">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
              Dirancang untuk alur kasir dan gudang toko harian
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Seluruh fitur operasional berjalan pada satu sistem tanpa biaya tambahan per modul.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-10">
            {PRICING_CAPABILITIES.map((cap) => (
              <div key={cap.index} className="border-t border-slate-800 pt-5">
                <h3 className="font-display text-lg font-semibold text-white">
                  <span className="mr-2 text-amber-400 tabular-nums">{cap.index}.</span>
                  {cap.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400 max-w-[60ch]">
                  {cap.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Detailed Comparison Table */}
        <section id="perbandingan" className="py-16 sm:py-20 border-b border-slate-800/80 scroll-mt-16">
          <div className="max-w-2xl mb-10">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Perbandingan fitur antar paket
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Semua paket mendapatkan akses penuh transaksi POS; perbedaan utama ada pada kuota kasir dan cakupan cabang.
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/50">
            <table className="w-full text-left text-sm min-w-[600px]">
              <thead className="border-b border-slate-800 text-xs font-semibold text-slate-400">
                <tr>
                  <th className="px-6 py-4">Fitur</th>
                  <th className="px-4 py-4 tabular-nums">Trial 14 Hari</th>
                  <th className="px-4 py-4 tabular-nums">Basic</th>
                  <th className="px-4 py-4 text-amber-400 tabular-nums">Pro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {PRICING_COMPARISON.map((row) => (
                  <tr key={row.feature} className="hover:bg-slate-800/30 transition-colors">
                    <td className="px-6 py-3.5 text-slate-200">{row.feature}</td>
                    <td className="px-4 py-3.5 text-slate-400 tabular-nums">{row.trial}</td>
                    <td className="px-4 py-3.5 text-slate-200 tabular-nums">{row.basic}</td>
                    <td className="px-4 py-3.5 font-semibold text-white tabular-nums">{row.pro}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* FAQ Accordion */}
        <section id="faq" className="py-16 sm:py-20 scroll-mt-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-4">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Pertanyaan umum
              </h2>
              <p className="mt-2 text-sm text-slate-400 leading-relaxed">
                Masih ragu memilih kuota kasir atau migrasi data toko lama? Hubungi admin melalui WhatsApp kapan saja.
              </p>
              <a
                href={`https://wa.me/${sanitizedWa}?text=${encodeURIComponent(`Halo Admin ${SAAS_CONFIG.appName}, saya ingin konsultasi paket kasir untuk toko saya.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-amber-400 hover:text-amber-300 transition-colors"
              >
                <MessageCircle className="h-4 w-4" />
                Tanya admin via WhatsApp
              </a>
            </div>

            <div className="lg:col-span-8 divide-y divide-slate-800 border-t border-b border-slate-800">
              {PRICING_FAQ.map((item) => {
                const isOpen = openFaqId === item.id;
                return (
                  <div key={item.id}>
                    <button
                      type="button"
                      onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-4 py-5 text-left text-sm sm:text-base font-medium text-white hover:text-amber-300 transition-colors"
                    >
                      <span>{item.question}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-amber-400' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <p className="pb-5 text-sm leading-relaxed text-slate-400 max-w-[65ch]">
                        {item.answer}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-800/80 py-8">
        <div className="mx-auto flex max-w-6xl flex-col sm:flex-row items-center justify-between gap-4 px-4 sm:px-6 text-xs text-slate-500">
          <span>
            {SAAS_CONFIG.appName}
            <span aria-hidden="true" className="mx-2">·</span>
            Platform kasir cloud multi-toko
          </span>
          <div className="flex items-center gap-5">
            <a
              href="/privacy.html"
              className="hover:text-slate-300 transition-colors whitespace-nowrap"
            >
              Kebijakan Privasi
            </a>
            <button
              type="button"
              onClick={onGoToLogin}
              className="hover:text-slate-300 transition-colors whitespace-nowrap"
            >
              Masuk Akun
            </button>
            <button
              type="button"
              onClick={onGoToRegister}
              className="hover:text-slate-300 transition-colors whitespace-nowrap"
            >
              Daftar Toko
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
