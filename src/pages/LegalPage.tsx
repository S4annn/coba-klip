import { Link } from 'react-router-dom';
import { Navbar } from '../components/Navbar';
import { SiteFooter } from '../components/SiteFooter';
import { SITE } from '../lib/site';

type Doc = 'syarat' | 'privasi' | 'refund';

const TITLES: Record<Doc, string> = {
  syarat: 'Syarat & Ketentuan',
  privasi: 'Kebijakan Privasi',
  refund: 'Kebijakan Refund',
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="font-display text-[22px] font-bold leading-snug">{title}</h2>
      <div className="mt-3 space-y-3 text-[16px] leading-[1.7] text-zinc-700">{children}</div>
    </section>
  );
}

function Syarat() {
  return (
    <>
      <Section title="Tentang layanan">
        <p>
          {SITE.name} adalah layanan web untuk memotong video panjang menjadi klip pendek. Layanan dikelola oleh{' '}
          {SITE.owner}, {SITE.city}. Dengan membuat akun, kamu menyetujui syarat di halaman ini.
        </p>
      </Section>
      <Section title="Akun">
        <ul className="list-disc space-y-2 pl-5">
          <li>Kamu wajib memakai email yang aktif dan menjaga kerahasiaan kata sandi.</li>
          <li>Satu orang boleh memiliki lebih dari satu akun, tetapi tidak untuk menghindari batas paket Gratis.</li>
          <li>Kami boleh menangguhkan akun yang menyalahgunakan layanan, misalnya spam atau upaya membobol sistem.</li>
        </ul>
      </Section>
      <Section title="Konten yang kamu proses">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Kamu bertanggung jawab memastikan punya hak atas video yang kamu unggah atau tautkan, termasuk izin dari
            pemilik kanal bila kamu memotong video milik orang lain.
          </li>
          <li>
            Hak cipta video tetap milik pemiliknya. {SITE.name} tidak mengklaim kepemilikan atas video atau klip
            hasilmu.
          </li>
          <li>Dilarang memproses konten yang melanggar hukum Indonesia, termasuk pornografi, ujaran kebencian, dan penipuan.</li>
        </ul>
      </Section>
      <Section title="Paket, kredit, dan pembayaran">
        <ul className="list-disc space-y-2 pl-5">
          <li>Kredit menit terpakai saat klip dirender menjadi MP4, sesuai durasi klip. Kredit diisi ulang setiap bulan dan sisa kredit tidak diakumulasi.</li>
          <li>Paket berbayar berlaku 1 bulan atau 12 bulan sejak pembayaran terkonfirmasi, lalu kembali ke paket Gratis jika tidak diperpanjang. Tidak ada tagihan otomatis.</li>
          <li>Pembayaran diproses oleh Midtrans. Kami tidak menyimpan data kartu atau rekeningmu.</li>
          <li>Harga dapat berubah. Perubahan tidak memengaruhi paket yang sudah dibayar.</li>
        </ul>
      </Section>
      <Section title="Fitur AI">
        <p>
          Pemilihan momen, transkrip, dan caption dibuat secara otomatis dan bisa keliru. Periksa hasilnya sebelum
          kamu unggah. Jika kamu memakai API key milikmu sendiri (Gemini, Groq, OpenAI), pemakaiannya mengikuti
          ketentuan dan biaya penyedia tersebut.
        </p>
      </Section>
      <Section title="Batas tanggung jawab">
        <p>
          Layanan disediakan apa adanya. Kami berusaha menjaga layanan tetap berjalan, tetapi tidak menjamin bebas
          gangguan. Simpan salinan klip penting di perangkatmu sendiri. Tanggung jawab kami paling besar sebesar
          jumlah yang kamu bayar dalam 3 bulan terakhir.
        </p>
      </Section>
      <Section title="Hukum yang berlaku">
        <p>Syarat ini tunduk pada hukum Republik Indonesia.</p>
      </Section>
    </>
  );
}

function Privasi() {
  return (
    <>
      <Section title="Data yang kami simpan">
        <ul className="list-disc space-y-2 pl-5">
          <li>Akun: nama, email, dan kata sandi dalam bentuk hash (tidak bisa dibaca, termasuk oleh kami).</li>
          <li>Proyek: tautan YouTube, video yang kamu unggah, transkrip, klip hasil render, dan pengaturan editanmu.</li>
          <li>Pembayaran: nomor invoice, paket, nominal, dan status dari Midtrans. Data kartu atau rekening tidak pernah sampai ke server kami.</li>
          <li>API key AI yang kamu isi di Pengaturan, khusus untuk menjalankan fitur AI atas namamu.</li>
          <li>Cookie sesi untuk menjaga kamu tetap masuk. Kami tidak memakai cookie iklan atau pelacak pihak ketiga.</li>
        </ul>
      </Section>
      <Section title="Untuk apa data dipakai">
        <p>
          Hanya untuk menjalankan layanan: memproses video, mengirim kode verifikasi email, mencatat pembayaran, dan
          membantu ketika kamu menghubungi kami. Kami tidak menjual data pengguna.
        </p>
      </Section>
      <Section title="Pihak yang ikut memproses">
        <ul className="list-disc space-y-2 pl-5">
          <li>Penyedia hosting dan database untuk menyimpan akun dan proyek.</li>
          <li>Penyedia email untuk mengirim kode verifikasi.</li>
          <li>Midtrans untuk pembayaran.</li>
          <li>Google Gemini, Groq, atau OpenAI ketika fitur AI dijalankan. Potongan audio atau transkrip dikirim ke penyedia tersebut.</li>
        </ul>
      </Section>
      <Section title="Menghapus data">
        <p>
          Menghapus proyek di dashboard akan menghapus video sumber, klip, dan subtitle dari server. Untuk menghapus
          akun beserta seluruh datanya, kirim email ke{' '}
          <a className="font-medium text-cut underline" href={`mailto:${SITE.supportEmail}`}>
            {SITE.supportEmail}
          </a>{' '}
          dari alamat email akunmu. Kami proses dalam 7 hari kerja.
        </p>
      </Section>
    </>
  );
}

function Refund() {
  return (
    <>
      <Section title="Kapan refund bisa diajukan">
        <ul className="list-disc space-y-2 pl-5">
          <li>Dalam 7 hari sejak pembayaran, selama kredit paket yang dibeli terpakai kurang dari 10%.</li>
          <li>Kapan saja jika kamu tertagih dua kali untuk pesanan yang sama.</li>
          <li>Jika layanan tidak bisa dipakai lebih dari 72 jam berturut-turut karena masalah dari pihak kami.</li>
        </ul>
      </Section>
      <Section title="Cara mengajukan">
        <p>
          Kirim email ke{' '}
          <a className="font-medium text-cut underline" href={`mailto:${SITE.supportEmail}`}>
            {SITE.supportEmail}
          </a>{' '}
          dengan nomor invoice (lihat menu Tagihan) dan alasan singkat. Kami balas dalam 1×24 jam kerja.
        </p>
      </Section>
      <Section title="Proses pengembalian dana">
        <p>
          Dana dikembalikan ke metode pembayaran asal lewat Midtrans, atau transfer bank untuk QRIS dan virtual
          account, paling lambat 14 hari kerja setelah disetujui. Setelah refund, akun kembali ke paket Gratis.
        </p>
      </Section>
      <Section title="Yang tidak bisa di-refund">
        <p>
          Sisa masa aktif paket setelah 7 hari, dan pembelian yang kreditnya sudah terpakai 10% atau lebih, kecuali
          karena tagihan ganda atau gangguan layanan seperti di atas.
        </p>
      </Section>
    </>
  );
}

export function LegalPage({ doc }: { doc: Doc }) {
  return (
    <div className="min-h-screen bg-white text-ink">
      <Navbar />
      <main className="mx-auto max-w-[720px] px-4 pb-24 pt-14 sm:px-6">
        <h1 className="font-display text-[clamp(34px,5vw,52px)] font-extrabold leading-[1]" style={{ fontStretch: '82%' }}>
          {TITLES[doc]}
        </h1>
        <p className="mt-4 text-[14px] text-zinc-500">Terakhir diperbarui {SITE.updated}</p>
        {doc === 'syarat' && <Syarat />}
        {doc === 'privasi' && <Privasi />}
        {doc === 'refund' && <Refund />}
        <Section title="Kontak">
          <p>
            Pertanyaan tentang halaman ini bisa dikirim ke{' '}
            <a className="font-medium text-cut underline" href={`mailto:${SITE.supportEmail}`}>
              {SITE.supportEmail}
            </a>
            . Lihat juga{' '}
            {(['syarat', 'privasi', 'refund'] as Doc[])
              .filter((d) => d !== doc)
              .map((d, i) => (
                <span key={d}>
                  {i > 0 && ' dan '}
                  <Link to={`/${d}`} className="font-medium text-cut underline">
                    {TITLES[d]}
                  </Link>
                </span>
              ))}
            .
          </p>
        </Section>
      </main>
      <SiteFooter />
    </div>
  );
}
