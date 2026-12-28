const express = require('express');
const cors = require('cors');
const axios = require('axios');
require('dotenv').config();
const path = require('path');
const fs = require('fs'); // Tambahkan fs untuk cek file

const app = express();
const PORT = process.env.PORT || 3001;

// Debug: Tampilkan info lokasi
console.log('Current working directory:', process.cwd());
console.log('Server file location:', __dirname);

// Cek apakah index.html ada di direktori yang sama
const indexPath = path.join(__dirname, 'index.html');
console.log('Looking for index.html at:', indexPath);

if (fs.existsSync(indexPath)) {
    console.log('✓ index.html ditemukan');
} else {
    console.log('✗ index.html TIDAK ditemukan');
    // Tampilkan file apa saja yang ada
    console.log('Files in directory:');
    fs.readdirSync(__dirname).forEach(file => {
        console.log('  -', file);
    });
}

// Middleware
app.use(cors());
app.use(express.json());

// Serve static files dari direktori yang sama
app.use(express.static(__dirname));

// Serve static files dari folder asset jika ada
const assetPath = path.join(__dirname, 'asset');
if (fs.existsSync(assetPath)) {
    app.use('/asset', express.static(assetPath));
}

// Root endpoint - serve index.html dengan error handling
app.get('/', (req, res) => {
    try {
        if (fs.existsSync(indexPath)) {
            res.sendFile(indexPath);
        } else {
            // Fallback: coba cari di parent directory atau lokasi lain
            const possiblePaths = [
                indexPath,
                path.join(__dirname, 'public', 'index.html'),
                path.join(__dirname, 'src', 'index.html'),
                path.join(process.cwd(), 'index.html')
            ];

            let found = false;
            for (const p of possiblePaths) {
                if (fs.existsSync(p)) {
                    console.log('Found index.html at alternative path:', p);
                    res.sendFile(p);
                    found = true;
                    break;
                }
            }

            if (!found) {
                res.status(404).send(`
                    <h1>File index.html tidak ditemukan</h1>
                    <p>Server berjalan di: ${__dirname}</p>
                    <p>Mencari file di:</p>
                    <ul>
                        <li>${indexPath}</li>
                        <li>${path.join(__dirname, 'public', 'index.html')}</li>
                        <li>${path.join(__dirname, 'src', 'index.html')}</li>
                        <li>${path.join(process.cwd(), 'index.html')}</li>
                    </ul>
                    <p>Pastikan index.html ada di salah satu lokasi di atas.</p>
                `);
            }
        }
    } catch (error) {
        console.error('Error serving index.html:', error);
        res.status(500).send('Internal server error');
    }
});

// Konfigurasi LibreTranslate
const LIBRETRANSLATE_URL = process.env.LIBRETRANSLATE_URL || 'http://localhost:5000';
const shouldTryLibreTranslate = () => Boolean(process.env.LIBRETRANSLATE_URL || !process.env.VERCEL);

const mapLangForMyMemory = (code) => (code === 'zh' ? 'zh-CN' : code);

async function translateWithFallback(text, sourceLang, targetLang) {
    const src = mapLangForMyMemory(sourceLang);
    const tgt = mapLangForMyMemory(targetLang);
    const response = await axios.get('https://api.mymemory.translated.net/get', {
        params: { q: text, langpair: `${src}|${tgt}` },
        timeout: 8000
    });

    const translatedText = response.data?.responseData?.translatedText;
    if (!translatedText) {
        throw new Error('Fallback translation service returned empty result');
    }
    return { translatedText, fallback: true };
}

// Endpoint untuk translate
app.post('/api/translate', async (req, res) => {
    try {
        const { text, source_lang = 'id', target_lang = 'en' } = req.body;

        if (!text) {
            return res.status(400).json({ error: 'Text is required' });
        }

        if (shouldTryLibreTranslate()) {
            try {
                const response = await axios.post(`${LIBRETRANSLATE_URL}/translate`, {
                    q: text,
                    source: source_lang,
                    target: target_lang,
                    format: 'text',
                    alternatives: 3,
                    api_key: process.env.LIBRETRANSLATE_API_KEY || ''
                }, { timeout: 5000 });

                return res.json(response.data);
            } catch (ltError) {
                console.warn('LibreTranslate unavailable, using fallback:', ltError.message);
            }
        }

        const fallbackResult = await translateWithFallback(text, source_lang, target_lang);
        res.json(fallbackResult);
    } catch (error) {
        console.error('Translation error:', error.message);
        res.status(500).json({
            error: 'Translation failed',
            details: error.message
        });
    }
});

// Endpoint untuk mendapatkan bahasa yang tersedia
app.get('/api/languages', async (req, res) => {
    if (shouldTryLibreTranslate()) {
        try {
            const response = await axios.get(`${LIBRETRANSLATE_URL}/languages`, { timeout: 2500 });
            return res.json(response.data);
        } catch (error) {
            console.error('Languages error:', error.message);
        }
    }

    // Fallback languages jika server LibreTranslate tidak tersedia
    res.json([
        { code: 'id', name: 'Indonesia' },
        { code: 'en', name: 'English' },
        { code: 'es', name: 'Spanish' },
        { code: 'fr', name: 'French' },
        { code: 'de', name: 'German' },
        { code: 'ja', name: 'Japanese' },
        { code: 'ko', name: 'Korean' },
        { code: 'zh', name: 'Chinese' },
        { code: 'ar', name: 'Arabic' },
        { code: 'ru', name: 'Russian' }
    ]);
});

const multer = require('multer');
const FormData = require('form-data');
const upload = multer({ storage: multer.memoryStorage() });

// Endpoint untuk translate file
app.post('/api/translate-file', upload.single('file'), async (req, res) => {
    try {
        const { source_lang = 'id', target_lang = 'en' } = req.body;
        const file = req.file;

        if (!file) {
            return res.status(400).json({ error: 'File is required' });
        }

        const formData = new FormData();
        formData.append('file', file.buffer, file.originalname);
        formData.append('source', source_lang);
        formData.append('target', target_lang);
        if (process.env.LIBRETRANSLATE_API_KEY) {
            formData.append('api_key', process.env.LIBRETRANSLATE_API_KEY);
        }

        const response = await axios.post(`${LIBRETRANSLATE_URL}/translate_file`, formData, {
            headers: {
                ...formData.getHeaders()
            }
        });

        if (response.data && response.data.translatedFileUrl) {
            // LibreTranslate returns a JSON with translatedFileUrl
            // We need to fetch this file and forward it to the client
            const fileUrl = response.data.translatedFileUrl;

            // Perbaiki URL jika LibreTranslate mengembalikan localhost tetapi diakses dari luar
            // (Opsional, asumsikan LibreTranslate dan backend berjalan di tempat yang sama)

            const fileResponse = await axios.get(fileUrl, {
                responseType: 'stream'
            });

            // Forward headers yang sesuai
            res.setHeader('Content-Type', fileResponse.headers['content-type'] || 'application/octet-stream');
            res.setHeader('Content-Disposition', `attachment; filename="translated_${file.originalname}"`);

            // Forward respose ke client
            fileResponse.data.pipe(res);
        } else {
            res.status(500).json({ error: 'Invalid response from LibreTranslate' });
        }
    } catch (error) {
        console.error('File translation error:', error.message);
        res.status(500).json({
            error: 'File translation failed',
            details: error.message
        });
    }
});

// Endpoint health check
app.get('/api/health', async (req, res) => {
    if (!shouldTryLibreTranslate()) {
        return res.json({ status: 'ok', libreTranslate: 'disconnected', fallbackAvailable: true });
    }
    try {
        await axios.get(`${LIBRETRANSLATE_URL}/frontend/settings`, { timeout: 2500 });
        res.json({ status: 'ok', libreTranslate: 'connected', fallbackAvailable: true });
    } catch (error) {
        res.json({ status: 'ok', libreTranslate: 'disconnected', fallbackAvailable: true });
    }
});

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`🚀 Server running on http://localhost:${PORT}`);
        console.log(`🌐 LibreTranslate URL: ${LIBRETRANSLATE_URL}`);
        console.log(`📁 Static files served from: ${__dirname}`);
        console.log(`📍 Current working directory: ${process.cwd()}`);
    });
}

module.exports = app;