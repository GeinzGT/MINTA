export function dataUrlToFile(dataUrl, filename = 'minta-qris.png') {
  const [meta, base64] = dataUrl.split(',');
  const mime = meta.match(/data:(.*?);base64/)?.[1] || 'image/png';
  const bytes = atob(base64); const array = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) array[i] = bytes.charCodeAt(i);
  return new File([array], filename, { type: mime });
}

export function buildPatunganMessage({ name, total, people, each, remainder }) {
  return `MINTA · PATUNGAN${name ? `\n${name}` : ''}\n\nTotal tagihan: Rp${Number(total).toLocaleString('id-ID')}\nJumlah orang: ${people}\nMasing-masing: Rp${Number(each).toLocaleString('id-ID')}${remainder ? `\nSisa pembulatan: Rp${Number(remainder).toLocaleString('id-ID')}` : ''}\n\nJangan lupa transfer sesuai nominal di atas yaa!`;
}

export async function sharePatungan({ message, qrisDataUrl }) {
  if (qrisDataUrl && navigator.share && navigator.canShare) {
    const file = dataUrlToFile(qrisDataUrl);
    const payload = { title: 'MINTA · Patungan', text: message, files: [file] };
    if (navigator.canShare({ files: [file] })) { await navigator.share(payload); return 'shared-file'; }
  }
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(message + (qrisDataUrl ? '\n\nQRIS belum dapat dilampirkan otomatis di browser ini. Lampirkan gambar QRIS dari MINTA setelah WhatsApp terbuka.' : ''))}`;
  window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
  return 'text-fallback';
}
