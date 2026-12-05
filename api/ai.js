export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: 'Gemini API belum dikonfigurasi. Tambahkan GEMINI_API_KEY di environment variables.' });
  try {
    const { message, context = {} } = req.body || {};
    if (!message || typeof message !== 'string') return res.status(400).json({ error: 'Pesan tidak boleh kosong.' });
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: 'Kamu adalah MINTA AI, asisten keuangan pribadi yang ramah dan tidak menghakimi. Jawab dalam bahasa Indonesia yang jelas dan ringkas. Gunakan hanya data keuangan yang diberikan pengguna. Jangan mengarang transaksi atau saldo. Berikan edukasi, bukan jaminan hasil investasi.' }] },
        contents: [{ role: 'user', parts: [{ text: `Konteks keuangan pengguna (JSON): ${JSON.stringify(context)}\n\nPertanyaan: ${message}` }] }],
        generationConfig: { temperature: 0.6, maxOutputTokens: 900 }
      })
    });
    const data = await response.json();
    if (!response.ok) return res.status(response.status).json({ error: data.error?.message || 'Gemini request failed.' });
    return res.status(200).json({ reply: data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || 'Maaf, aku belum bisa menjawab.' });
  } catch (error) { return res.status(500).json({ error: 'Terjadi kesalahan saat menghubungi Gemini.' }); }
}
