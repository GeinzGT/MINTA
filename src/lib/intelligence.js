const round = (n) => Math.max(0, Math.round(Number(n || 0) / 1000) * 1000);

export function createAllocation(amount, days = 30, mode = 'balanced') {
  const total = Math.max(0, Number(amount) || 0);
  const duration = Math.max(1, Number(days) || 1);
  const ratios = {
    balanced: [0.35, 0.15, 0.10, 0.20, 0.10, 0.10],
    needs: [0.42, 0.20, 0.12, 0.12, 0.06, 0.08],
    saving: [0.30, 0.13, 0.08, 0.30, 0.07, 0.12],
  }[mode] || [0.35, 0.15, 0.10, 0.20, 0.10, 0.10];
  const labels = ['Makan & minum', 'Transportasi', 'Kebutuhan kuliah', 'Tabungan', 'Hiburan', 'Dana darurat'];
  const colors = ['#299765', '#5796d2', '#9b83d5', '#d5a64b', '#db8c9b', '#6cadaa'];
  let used = 0;
  const items = labels.map((label, index) => {
    const value = index === labels.length - 1 ? total - used : round(total * ratios[index]);
    used += value;
    return { label, value, percent: total ? Math.round(value / total * 100) : 0, color: colors[index] };
  });
  return { total, days: duration, daily: total / duration, items };
}

export function answerFinanceQuestion(question, context = {}) {
  const q = String(question || '').toLowerCase();
  const money = (n) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(n || 0));
  const balance = Number(context.balance || 0);
  const income = Number(context.monthlyIncome || 0);
  const expense = Number(context.monthlyExpense || 0);
  const daysLeft = Math.max(1, Number(context.daysLeft || 1));
  const top = (context.categoryBreakdown || []).slice().sort((a, b) => b.value - a.value)[0];
  if (/cukup|akhir bulan|bertahan|sampai akhir/.test(q)) {
    const daily = balance / daysLeft;
    return `saldo yang tercatat sekarang ${money(balance)}. kalau dibagi rata untuk ${daysLeft} hari tersisa, batas kasarnya sekitar ${money(daily)} per hari. ini belum mengurangi tagihan atau kebutuhan wajib yang belum dicatat, jadi sisihkan dulu kebutuhan tersebut ya.`;
  }
  if (/kategori|boros|paling banyak|terbesar/.test(q)) {
    return top ? `kategori pengeluaran terbesarmu bulan ini adalah ${top.name}, sekitar ${money(top.value)}. coba cek transaksi di kategori itu dan tandai mana yang wajib dan mana yang masih bisa dikurangi.` : 'belum ada transaksi pengeluaran yang cukup untuk dianalisis. mulai catat pengeluaranmu dulu ya.';
  }
  if (/budget|anggaran/.test(q)) return `bulan ini pemasukanmu ${money(income)} dan pengeluaranmu ${money(expense)}. ${expense > income && income > 0 ? 'pengeluaran sudah lebih besar dari pemasukan, jadi sebaiknya tahan dulu pengeluaran non-esensial.' : 'coba tetapkan batas untuk kebutuhan utama, transportasi, dan hiburan agar pengeluaran lebih terarah.'}`;
  if (/tabung|simpan/.test(q)) return `cara sederhana: tentukan nominal tabungan di awal saat uang masuk, bukan menunggu sisa di akhir periode. kalau kamu punya target dan tenggat, MINTA bisa bantu hitung nominal rutinnya.`;
  if (/beli|barang|aman/.test(q)) return `sebelum membeli, kurangi dulu saldo dengan kebutuhan wajib sampai pemasukan berikutnya. kalau sisa uang masih cukup untuk kebutuhan harian dan target tabungan, pembelian lebih aman dipertimbangkan. aku belum punya harga barang yang kamu maksud.`;
  return `aku MINTA Intelligence. aku bisa bantu membaca saldo ${money(balance)}, pemasukan ${money(income)}, dan pengeluaran ${money(expense)} berdasarkan catatanmu. coba tanya tentang batas pengeluaran, kategori paling besar, budget, atau rencana menabung. aku bekerja dengan perhitungan lokal, tanpa Gemini atau API AI.`;
}
