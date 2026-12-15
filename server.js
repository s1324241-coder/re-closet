const express = require('express');
const fs = require('fs');
const path = require('path');
// API Key などの環境変数は .env.local から読み込む
require('dotenv').config({ path: path.join(__dirname, '.env.local') });

const app = express();
const PORT = process.env.PORT || 8080;

app.set('trust proxy', 1);
app.use(express.json({ limit: '6mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ===== 設定 =====
// 利用するLLMプロバイダを選択します（'openai' または 'gemini'）
const PROVIDER = 'openai';

// プロバイダごとに利用するモデル
const MODELS = {
    openai: 'gpt-6-luna',        // OpenAI（デフォルト）
    gemini: 'gemini-4-hydrogen', // Google Gemini
};
const MODEL = MODELS[PROVIDER];

let promptTemplate;
try {
    promptTemplate = fs.readFileSync(path.join(__dirname, 'prompt.md'), 'utf8');
} catch (error) {
    console.error('Error reading prompt.md:', error);
    process.exit(1);
}
const quizPromptTemplate = promptTemplate.split('<!-- RE:CLOSET PROMPTS -->')[0];

const OPENAI_API_ENDPOINT = 'https://api.openai.com/v1/chat/completions';
const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models/';

const closetItemSchema = {
    type: 'object',
    properties: {
        name: { type: 'string' },
        category: { type: 'string', enum: ['tops', 'bottoms', 'outerwear', 'onepiece', 'shoes', 'bag', 'accessories'] },
        colors: { type: 'array', items: { type: 'string' } },
        pattern: { type: 'string' },
        seasons: { type: 'array', items: { type: 'string', enum: ['春', '夏', '秋', '冬'] } },
        styleTags: { type: 'array', items: { type: 'string' } },
        description: { type: 'string' }
    },
    required: ['name', 'category', 'colors', 'pattern', 'seasons', 'styleTags', 'description'],
    additionalProperties: false
};

const closetOutfitSchema = {
    type: 'object',
    properties: {
        outfits: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    title: { type: 'string' },
                    itemIds: { type: 'array', items: { type: 'string' } },
                    reason: { type: 'string' },
                    palette: { type: 'string' },
                    stylingTip: { type: 'string' }
                },
                required: ['title', 'itemIds', 'reason', 'palette', 'stylingTip'],
                additionalProperties: false
            }
        }
    },
    required: ['outfits'],
    additionalProperties: false
};

// public/ 内の .html 一覧を返す（index.html がこの一覧を使ってリンクを表示する）
app.get('/api/pages', (req, res) => {
    const files = fs.readdirSync(path.join(__dirname, 'public'))
        .filter(name => name.endsWith('.html') && name !== 'index.html');
    res.json(files);
});

// Re:Closet status is informational; all model operations continue through POST /api/.
app.get('/api/status', (_req, res) => {
    res.json({ aiAvailable: Boolean(process.env.OPENAI_API_KEY), model: MODEL });
});

// 問題数の上限（過剰なリクエストでトークンを浪費しないようにする）
const MAX_COUNT = 20;
const MAX_OUTFIT_DAYS = 7;
const closetRequestBuckets = new Map();
const closetTasks = new Set(['closet-analyze', 'outfits-generate']);

app.post('/api/', async (req, res) => {
    try {
        // title と、変数置換に使うその他のキーを受け取る
        // （prompt.md がプロンプトを定義するので、リクエストでの上書きは許可しない）
        const { title = 'Generated Content', task, ...variables } = req.body || {};

        if (task !== undefined) {
            if (!closetTasks.has(task)) {
                return res.status(400).json({ error: 'Unknown task.' });
            }
            if (!allowClosetRequest(req, res)) return;
            return await handleClosetTask(task, variables, title, res);
        }

        // count が指定されている場合は 1〜MAX_COUNT の範囲に収める
        if (variables.count !== undefined) {
            const count = Number(variables.count);
            if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) {
                return res.status(400).json({
                    error: `count must be an integer between 1 and ${MAX_COUNT}`,
                });
            }
        }

        // prompt.md のテンプレート変数 ${key} をリクエストの値で置換する
        const isMalatangRequest = ["初級", "中級", "上級"].includes(variables.difficulty);
        let requestedTargetPrice = null;
        if (isMalatangRequest) {
            if (variables.targetPrice !== undefined && variables.targetPrice !== '') {
                requestedTargetPrice = Number(variables.targetPrice);
                if (!Number.isInteger(requestedTargetPrice) || requestedTargetPrice < 800 || requestedTargetPrice > 2000) {
                    return res.status(400).json({ error: 'targetPrice must be an integer between 800 and 2000' });
                }
                variables.targetPrice = JSON.stringify(requestedTargetPrice);
            } else {
                variables.targetPrice = JSON.stringify('指定なし');
            }
        }
        const selectedPrompt = isMalatangRequest
            ? fs.readFileSync(path.join(__dirname, 'prompt-malatang.md'), 'utf8')
            : quizPromptTemplate;
        const finalPrompt = fillTemplate(selectedPrompt, variables);

        let result;
        if (PROVIDER === 'openai') {
            result = await callOpenAI(finalPrompt, isMalatangRequest, requestedTargetPrice);
        } else if (PROVIDER === 'gemini') {
            result = await callGemini(finalPrompt, isMalatangRequest, requestedTargetPrice);
        } else {
            return res.status(400).json({ error: 'Invalid provider configuration' });
        }

        res.json({
            title: title,
            data: result,
        });

    } catch (error) {
        // 詳細はサーバーログにのみ出力し、クライアントには汎用メッセージを返す
        console.error('API Error:', error);
        res.status(500).json({ error: 'Failed to generate content. Please try again.' });
    }
});

async function handleClosetTask(task, variables, title, res) {
    if (PROVIDER !== 'openai') {
        return res.status(503).json({ error: 'Re:Closet currently requires the OpenAI provider.' });
    }
    let promptName;
    let schemaName;
    let schema;
    let userText;
    let imageDataUrl = null;
    let requestedDays = 0;
    let baseItemId = '';
    let outfitItems = [];

    if (task === 'closet-analyze') {
        const productName = typeof variables.productName === 'string' ? variables.productName.trim().slice(0, 160) : '';
        imageDataUrl = variables.imageDataUrl;
        if (!productName && !imageDataUrl) {
            return res.status(400).json({ error: '写真または商品名を指定してください。' });
        }
        if (imageDataUrl && !isAllowedImageDataUrl(imageDataUrl)) {
            return res.status(400).json({ error: '画像形式またはサイズを確認してください。' });
        }
        promptName = 'CLOSET_ITEM_ANALYSIS';
        schemaName = 'closet_item';
        schema = closetItemSchema;
        userText = JSON.stringify({ productName: productName || '未入力' });
    } else {
        const context = variables.context;
        const items = variables.items;
        requestedDays = Number(variables.days);
        baseItemId = String(variables.baseItemId || '').slice(0, 80);
        if (!Array.isArray(items) || items.length < 3 || items.length > 80) {
            return res.status(400).json({ error: 'クローゼットの服を3〜80点指定してください。' });
        }
        if (!Number.isInteger(requestedDays) || requestedDays < 1 || requestedDays > MAX_OUTFIT_DAYS) {
            return res.status(400).json({ error: `コーデの日数は1〜${MAX_OUTFIT_DAYS}日で指定してください。` });
        }
        if (!context || typeof context !== 'object' || Array.isArray(context)) {
            return res.status(400).json({ error: 'コーデの条件を指定してください。' });
        }

        outfitItems = items.map((item) => ({
            id: String(item?.id || '').slice(0, 80),
            name: String(item?.name || '').slice(0, 100),
            category: String(item?.category || '').slice(0, 40),
            colors: Array.isArray(item?.colors) ? item.colors.slice(0, 4).map(value => String(value).slice(0, 30)) : [],
            pattern: String(item?.pattern || '').slice(0, 40),
            seasons: Array.isArray(item?.seasons) ? item.seasons.slice(0, 4).map(value => String(value).slice(0, 12)) : [],
            styleTags: Array.isArray(item?.styleTags) ? item.styleTags.slice(0, 5).map(value => String(value).slice(0, 30)) : []
        }));
        if (outfitItems.some(item => !item.id || !item.name)) {
            return res.status(400).json({ error: '服のデータを確認してください。' });
        }
        if (baseItemId && !outfitItems.some(item => item.id === baseItemId)) {
            return res.status(400).json({ error: '基準にするアイテムをクローゼットから選んでください。' });
        }

        const rawTemperature = Number(context.temperature);
        const safeContext = {
            occasion: String(context.occasion || 'おでかけ').slice(0, 80),
            weather: String(context.weather || '晴れ').slice(0, 30),
            temperature: Number.isFinite(rawTemperature) ? Math.max(-10, Math.min(45, rawTemperature)) : 20,
            style: String(context.style || '').slice(0, 80)
        };
        promptName = 'CLOSET_OUTFIT_GENERATION';
        schemaName = 'outfit_suggestions';
        schema = closetOutfitSchema;
        userText = JSON.stringify({ context: safeContext, days: requestedDays, baseItemId: baseItemId || null, wardrobe: outfitItems });
    }

    try {
        const prompt = extractClosetPrompt(promptName);
        const result = await callOpenAIJson(prompt, userText, imageDataUrl, schemaName, schema);
        if (task === 'outfits-generate') {
            const allowedIds = new Set(outfitItems.map(item => item.id));
            if (!Array.isArray(result.outfits) || result.outfits.length !== requestedDays || result.outfits.some(outfit =>
                !outfit || !Array.isArray(outfit.itemIds) || (baseItemId && !outfit.itemIds.includes(baseItemId)) || outfit.itemIds.some(id => !allowedIds.has(id)))) {
                throw new Error('The generated outfit data failed validation.');
            }
        }
        return res.json({ title, data: result });
    } catch (error) {
        console.error('Re:Closet API Error:', error.message);
        const status = error.statusCode || 502;
        const message = error.publicMessage || 'AIの処理に失敗しました。もう一度お試しください。';
        return res.status(status).json({ error: message });
    }
}

function allowClosetRequest(req, res) {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    let bucket = closetRequestBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + 60_000 };
        closetRequestBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (closetRequestBuckets.size > 1000) {
        for (const [ip, entry] of closetRequestBuckets) {
            if (entry.resetAt <= now) closetRequestBuckets.delete(ip);
        }
    }
    if (bucket.count > 12) {
        res.set('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
        res.status(429).json({ error: 'AIへのリクエストが続いています。少し待ってからお試しください。' });
        return false;
    }
    return true;
}

function isAllowedImageDataUrl(value) {
    if (typeof value !== 'string' || value.length > 4_500_000) return false;
    return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}

function extractClosetPrompt(name) {
    const marker = `## ${name}`;
    const start = promptTemplate.indexOf(marker);
    if (start < 0) throw new Error(`Missing prompt section: ${name}`);
    const contentStart = start + marker.length;
    const nextSection = promptTemplate.indexOf('\n## ', contentStart);
    return promptTemplate.slice(contentStart, nextSection < 0 ? undefined : nextSection).trim();
}

// prompt.md 内の ${key} を variables の値で安全に置換する
function fillTemplate(template, variables) {
    return template.replace(/\$\{(\w+)\}/g, (match, key) => {
        return Object.prototype.hasOwnProperty.call(variables, key)
            ? String(variables[key])
            : match; // 対応する値がなければそのまま残す
    });
}

async function callOpenAI(prompt, preserveObject = false, requestedTargetPrice = null) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
        throw new Error('OPENAI_API_KEY environment variable is not set');
    }

    const response = await fetch(OPENAI_API_ENDPOINT, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model: MODEL,
            messages: [
                { role: 'system', content: prompt }
            ],
            max_completion_tokens: 2000,
            response_format: { type: "json_object" }
        })
    });

    if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error?.message || 'OpenAI API error');
    }

    const data = await response.json();
    const responseText = data.choices[0].message.content;
    return preserveObject ? parseGeneratedObject(responseText, requestedTargetPrice) : extractArray(responseText);
}

// Re:Closet still uses the class's POST /api/ route and OpenAI Chat Completions,
// with image_url input and a task-specific JSON schema.
async function callOpenAIJson(prompt, userText, imageDataUrl, schemaName, schema) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
        const error = new Error('OPENAI_API_KEY is not configured.');
        error.statusCode = 503;
        error.publicMessage = 'AI機能は未設定です。服の情報を手入力して続けられます。';
        throw error;
    }

    const content = [{ type: 'text', text: userText }];
    if (imageDataUrl) {
        content.push({
            type: 'image_url',
            image_url: { url: imageDataUrl, detail: 'high' }
        });
    }

    const response = await fetch(OPENAI_API_ENDPOINT, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model: MODEL,
            messages: [
                { role: 'system', content: prompt },
                { role: 'user', content }
            ],
            max_completion_tokens: 4500,
            response_format: {
                type: 'json_schema',
                json_schema: { name: schemaName, strict: true, schema }
            }
        })
    });

    if (!response.ok) {
        const error = new Error('OpenAI API request failed.');
        error.statusCode = response.status === 429 ? 429 : 502;
        error.publicMessage = response.status === 429
            ? 'AIへのアクセスが集中しています。少し待ってからお試しください。'
            : 'AIの処理に失敗しました。もう一度お試しください。';
        throw error;
    }

    const data = await response.json();
    const responseText = data.choices?.[0]?.message?.content;
    if (typeof responseText !== 'string') throw new Error('OpenAI returned no JSON content.');
    const result = JSON.parse(responseText);
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
        throw new Error('OpenAI returned an invalid JSON object.');
    }
    return result;
}

async function callGemini(prompt, preserveObject = false, requestedTargetPrice = null) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY environment variable is not set');
    }

    const response = await fetch(`${GEMINI_API_BASE_URL}${MODEL}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            contents: [{
                parts: [{ text: prompt }]
            }],
            generationConfig: {
                // 思考型モデルでは思考トークンもこの上限に含まれるため、余裕を持たせる
                maxOutputTokens: 8192,
                response_mime_type: "application/json",
                // クイズ生成に深い思考は不要。HIGH（既定）だと思考で上限に達し JSON が途中で切れることがある
                thinkingConfig: { thinkingLevel: "LOW" }
            }
        })
    });

    if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error?.message || 'Gemini API error');
    }

    const data = await response.json();
    const responseText = data.candidates[0].content.parts[0].text;
    return preserveObject ? parseGeneratedObject(responseText, requestedTargetPrice) : extractArray(responseText);
}

// 麻辣湯では目標金額などを含むオブジェクト全体をクライアントへ渡す。
function parseGeneratedObject(responseText, requestedTargetPrice = null) {
    let parsedData;
    try {
        parsedData = JSON.parse(responseText);
    } catch (parseError) {
        throw new Error('Failed to parse LLM response: ' + parseError.message);
    }

    if (!parsedData || typeof parsedData !== 'object' || Array.isArray(parsedData) || !Array.isArray(parsedData.ingredients)) {
        throw new Error('The LLM response must be an object with an ingredients array.');
    }

    return ensureReachableTarget(parsedData, requestedTargetPrice);
}

// 指定金額は必ず維持し、未指定時は到達可能な目標額に補正する。
function ensureReachableTarget(data, requestedTargetPrice = null) {
    const prices = data.ingredients
        .map((item) => Number(item.price))
        .filter((price) => Number.isInteger(price) && price > 0);
    if (prices.length === 0) {
        throw new Error('The LLM response does not contain valid ingredient prices.');
    }

    const originalTarget = Number(data.targetPrice);
    const target = requestedTargetPrice ?? (
        Number.isInteger(originalTarget) && originalTarget >= 800 && originalTarget <= 2000
            ? originalTarget
            : 1400
    );
    const reachable = new Set([0]);

    // 同じ具材を複数回追加できるため、無制限ナップサックで到達額を調べる。
    for (let amount = 1; amount <= 2000; amount += 1) {
        if (prices.some((price) => amount >= price && reachable.has(amount - price))) {
            reachable.add(amount);
        }
    }

    if (reachable.has(target)) {
        data.targetPrice = target;
        return data;
    }

    if (requestedTargetPrice !== null) {
        // 指定金額が作れない場合は具材価格を調整し、指定額を必ず作れるようにする。
        const itemCount = Math.ceil(target / 300);
        const basePrice = Math.floor(target / itemCount);
        const remainder = target % itemCount;
        data.ingredients.slice(0, itemCount).forEach((item, index) => {
            item.price = basePrice + (index < remainder ? 1 : 0);
        });
        data.targetPrice = target;
        return data;
    }

    let nearestTarget = null;
    for (let amount = 800; amount <= 2000; amount += 1) {
        if (!reachable.has(amount)) continue;
        if (nearestTarget === null || Math.abs(amount - target) < Math.abs(nearestTarget - target)) {
            nearestTarget = amount;
        }
    }

    if (nearestTarget === null) {
        throw new Error('Could not create a reachable target price.');
    }

    data.targetPrice = nearestTarget;
    return data;
}

// LLM が返した JSON 文字列をパースし、最初に見つかった配列を取り出す
function extractArray(responseText) {
    let parsedData;
    try {
        parsedData = JSON.parse(responseText);
    } catch (parseError) {
        throw new Error('Failed to parse LLM response: ' + parseError.message);
    }

    const arrayData = Object.values(parsedData).find(Array.isArray);
    if (!arrayData) {
        throw new Error('No array found in the LLM response object.');
    }
    return arrayData;
}

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`Config: ${PROVIDER} - ${MODEL}`);
});
