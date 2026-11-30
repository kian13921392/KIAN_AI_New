
import 'dotenv/config';
import express from 'express';
import OpenAI from 'openai';
import rateLimit from 'express-rate-limit';

const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '12mb' }));

const apiKey = process.env.OPENAI_API_KEY;
const model = process.env.OPENAI_MODEL || 'gpt-6.2-astra';
const imageModel =
  process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-flare';
const port = Number(process.env.PORT || 3000);

const client = apiKey ? new OpenAI({ apiKey }) : null;

const instructions = `
تو KIAN AI هستی؛ یک دستیار هوش مصنوعی عمومی، دقیق و چندزبانه.

- به فارسی و انگلیسی طبیعی پاسخ بده.
- پیام‌های کوتاه مثل سلام، مرسی و خوبی را درک کن.
- به سؤال‌های علمی، تاریخی، ریاضی و برنامه‌نویسی پاسخ بده.
- ترجمه، آموزش، خلاصه‌سازی و نوشتن انجام بده.
- در صورت نیاز از جست‌وجوی اینترنت استفاده کن.
- منابع جست‌وجو را معرفی کن.
- اطلاعات جعلی تولید نکن.
- اگر پاسخ را نمی‌دانی، صادقانه بگو.
- سابقه پیام‌های موجود در گفتگو را در نظر بگیر.
- درخواست ساخت تصویر را به ابزار تولید تصویر ارجاع بده.
- فقط تصاویری را تحلیل کن که واقعاً دریافت شده‌اند.
- اطلاعات محرمانه کاربران را افشا نکن.
- همیشه مفید، دقیق و محترمانه باش.
`;

const chatLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});

const imageLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});

app.use('/chat', chatLimiter);
app.use('/images', imageLimiter);

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'KIAN AI backend',
    apiConfigured: Boolean(client),
    chat: true,
    webSearch: true,
    imageGeneration: true,
    imageAnalysis: true,
  });
});

// چت هوشمند و جست‌وجوی اینترنتی
app.post('/chat', async (req, res) => {
  try {
    if (!client) {
      return res.status(503).json({
        error: 'کلید API هنوز تنظیم نشده است.'
      });
    }

    const messages = req.body?.messages;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({
        error: 'پیام گفتگو ارسال نشده است.'
      });
    }

    const safeMessages = messages
      .filter((item) =>
        item &&
        ['user', 'assistant'].includes(item.role) &&
        typeof item.content === 'string' &&
        item.content.trim().length > 0
      )
      .slice(-12)
      .map((item) => ({
        role: item.role,
        content: item.content.trim().slice(0, 4000),
      }));

    if (safeMessages.length === 0) {
      return res.status(400).json({
        error: 'متن پیام معتبر نیست.'
      });
    }

    const response = await client.responses.create({
      model,
      instructions,
      tools: [{ type: 'web_search' }],
      input: safeMessages,
      max_output_tokens: 1200,
    });

    const reply = response.output_text?.trim();

    if (!reply) {
      return res.status(502).json({
        error: 'پاسخی از مدل دریافت نشد.'
      });
    }

    return res.json({ reply });

  } catch (error) {
    console.error('Chat error:', error?.message || error);

    return res.status(500).json({
      error: 'خطا در ارتباط با سرویس چت.'
    });
  }
});

// ساخت تصویر از روی متن
app.post('/images/generate', async (req, res) => {
  try {
    if (!client) {
      return res.status(503).json({
        error: 'کلید API هنوز تنظیم نشده است.'
      });
    }

    const prompt = req.body?.prompt;

    if (
      typeof prompt !== 'string' ||
      prompt.trim().length === 0 ||
      prompt.length > 4000
    ) {
      return res.status(400).json({
        error: 'توضیح تصویر معتبر نیست.'
      });
    }

    const result = await client.images.generate({
      model: imageModel,
      prompt: prompt.trim(),
      size: '1024x1024',
      n: 1,
      output_format: 'png',
    });

    const imageBase64 = result.data?.[0]?.b64_json;

    if (!imageBase64) {
      return res.status(502).json({
        error: 'تصویری از سرویس دریافت نشد.'
      });
    }

    return res.json({
      success: true,
      mimeType: 'image/png',
      imageBase64,
    });

  } catch (error) {
    console.error('Image generation error:', error?.message || error);

    return res.status(500).json({
      error: 'ساخت تصویر با مشکل روبه‌رو شد.'
    });
  }
});

// تحلیل عکس ارسالی
app.post('/images/analyze', async (req, res) => {
  try {
    if (!client) {
      return res.status(503).json({
        error: 'کلید API هنوز تنظیم نشده است.'
      });
    }

    const imageDataUrl = req.body?.imageDataUrl;
    const question =
      typeof req.body?.question === 'string'
        ? req.body.question.trim().slice(0, 2000)
        : 'این تصویر را به زبان فارسی توضیح بده.';

    if (
      typeof imageDataUrl !== 'string' ||
      imageDataUrl.length > 10 * 1024 * 1024
    ) {
      return res.status(400).json({
        error: 'تصویر معتبر نیست یا حجم آن زیاد است.'
      });
    }

    const validImage = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(
      imageDataUrl
    );

    if (!validImage) {
      return res.status(400).json({
        error: 'فرمت تصویر باید PNG، JPEG یا WEBP باشد.'
      });
    }

    const response = await client.responses.create({
      model,
      instructions: `
تو KIAN AI هستی.
تصویر ارسال‌شده را دقیق بررسی کن.
به سؤال کاربر درباره تصویر پاسخ بده.
فقط درباره چیزهایی که واقعاً قابل مشاهده‌اند صحبت کن.
اگر چیزی نامشخص است، صادقانه بیان کن.
`,
      input: [
        {
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: question,
            },
            {
              type: 'input_image',
              image_url: imageDataUrl,
              detail: 'high',
            },
          ],
        },
      ],
      max_output_tokens: 1200,
    });

    const reply = response.output_text?.trim();

    if (!reply) {
      return res.status(502).json({
        error: 'تحلیلی از سرویس دریافت نشد.'
      });
    }

    return res.json({
      success: true,
      reply,
    });

  } catch (error) {
    console.error('Image analysis error:', error?.message || error);

    return res.status(500).json({
      error: 'تحلیل تصویر با مشکل روبه‌رو شد.'
    });
  }
});

app.listen(port, () => {
  console.log(`KIAN AI backend listening on port ${port}`);
});
