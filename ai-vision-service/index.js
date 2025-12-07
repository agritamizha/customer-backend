// தேவையான பேக்கேஜ்களை இறக்குமதி செய்தல்
const express = require('express');
const multer = require('multer');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const cors = require('cors');
const crypto = require('crypto');
const sharp = require('sharp'); // Image compression
require('dotenv').config();

// --- Gemini AI அமைத்தல் ---
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
if (!GEMINI_API_KEY) {
  throw new Error("GEMINI_API_KEY is not defined in the .env file.");
}

const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: 'gemini-2.5-pro' });

// -------------------------
// எக்ஸ்பிரஸ் ஆப்
const app = express();
app.use(cors()); 
app.use(express.json());

const upload = multer({ storage: multer.memoryStorage() });

// Cache மற்றும் Compression Functions (முன்பு போலவே)
function compressImage(buffer, mimeType, maxWidth = 1024, quality = 0.8) {
  return new Promise((resolve) => {
    sharp(buffer)
      .resize(maxWidth, maxWidth, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: Math.floor(quality * 100) })
      .toBuffer()
      .then(compressedBuffer => resolve(compressedBuffer))
      .catch(() => resolve(buffer));
  });
}

function fileToGenerativePart(buffer, mimeType) {
  return {
    inlineData: {
      data: buffer.toString("base64"),
      mimeType
    },
  };
}

const imageCache = new Map();
const CACHE_SIZE_LIMIT = 100;

// *** முக்கிய மாற்றம் 1: API பெயர் 'detect-disease' என மாற்றப்பட்டுள்ளது ***
app.post('/api/detect-disease', upload.single('image'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: 'Image is required' });
  }

  console.log(`Processing: ${req.file.originalname}`);

  try {
    const imageHash = crypto.createHash('md5').update(req.file.buffer).digest('hex');
    
    if (imageCache.has(imageHash)) {
      console.log('📦 Cache hit');
      const cached = imageCache.get(imageHash);
      return res.json({ success: true, analysis: cached.analysis, parsed: cached.parsed });
    }

    const compressedBuffer = await compressImage(req.file.buffer, req.file.mimetype);
    
    const prompt = `Analyze this plant leaf image. Respond in Tamil only:
**நோயின் பெயர்:** [disease name or "ஆரோக்கியமாக உள்ளது"]
**அறிகுறிகள்:** [2-3 symptoms]
**கரிமத் தீர்வு:** [one organic treatment]
**ரசாயனத் தீர்வு:** [one chemical treatment]
Keep response concise.`;

    const imagePart = fileToGenerativePart(compressedBuffer, 'image/jpeg');
    const result = await model.generateContent([prompt, imagePart]);
    const response = result.response;
    const text = response.text();

    const extract = (full, title) => {
      const regex = new RegExp(`\\*\\*${title}.*?:\\*\\*([\\s\\S]*?)(?=\\*\\*|$)`, 'i');
      const m = full.match(regex);
      return m ? m[1].trim().replace(/^\\* /gm, '') : '';
    };

    const parsed = {
      disease: extract(text, 'நோயின் பெயர்') || 'கண்டறியப்படவில்லை',
      symptoms: extract(text, 'அறிகுறிகள்') || 'குறிப்பிடப்படவில்லை',
      organicSolution: extract(text, 'கரிமத் தீர்வு') || 'குறிப்பிடப்படவில்லை',
      chemicalSolution: extract(text, 'ரசாயனத் தீர்வு') || 'குறிப்பிடப்படவில்லை',
      rawText: text
    };

    if (imageCache.size >= CACHE_SIZE_LIMIT) {
      const firstKey = imageCache.keys().next().value;
      imageCache.delete(firstKey);
    }
    imageCache.set(imageHash, { analysis: text, parsed });

    res.json({ success: true, analysis: text, parsed });

  } catch (error) {
    console.error('Error:', error.message);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Feedback endpoint
app.post('/api/feedback', async (req, res) => {
  try {
    const { type, reason, resultId, timestamp } = req.body;
    
    console.log('📝 Feedback received:', {
      type,
      reason,
      resultId,
      timestamp
    });

    // Here you can save to database if needed
    // For now, just log and return success
    
    res.json({ 
      success: true, 
      message: 'Feedback received successfully',
      data: { type, reason, resultId, timestamp }
    });
  } catch (error) {
    console.error('Error processing feedback:', error.message);
    res.status(500).json({ 
      success: false, 
      message: 'Failed to process feedback' 
    });
  }
});

// *** முக்கிய மாற்றம் 2: போர்ட் 3002 ஆக மாற்றப்பட்டுள்ளது ***
const PORT = 3002;
app.listen(PORT, () => console.log(`✅ Server running on http://localhost:${PORT}`));