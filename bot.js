require('dotenv').config();
const { Client, GatewayIntentBits } = require('discord.js');
const { createClient } = require('@supabase/supabase-js');

// Supabase 연결
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_KEY
);

// 연동할 디스코드 채널 ID 설정 (.env에서 불러옴)
const CHANNELS = {
  DRIP: process.env.CHANNEL_DRIP_ID,     // 코디자랑-drip
  DROPS: process.env.CHANNEL_DROPS_ID,   // 드랍자랑-drops
  GUIDES: process.env.CHANNEL_GUIDES_ID, // 팁-공략-guides
  MARKET: process.env.CHANNEL_MARKET_ID, // 당근마켓-market
};

// 현재 KST 주차 키 계산 (웹사이트와 동일한 기준)
function getCurrentKSTWeekKey() {
  const now = new Date();
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  const kstShifted = new Date(utcMs);
  const d = new Date(Date.UTC(kstShifted.getUTCFullYear(), kstShifted.getUTCMonth(), kstShifted.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

// 공략 카테고리 자동 추정
function detectGuideCategory(text) {
  const lower = text.toLowerCase();
  if (lower.includes('스킬') || lower.includes('트리') || lower.includes('skill')) return 'skill';
  if (lower.includes('퀘스트') || lower.includes('quest') || lower.includes('파퀘')) return 'quest';
  if (lower.includes('메소') || lower.includes('돈') || lower.includes('meso') || lower.includes('시세')) return 'meso';
  return 'training';
}

// 장터 거래 유형 자동 추정 (판매/구매/무료나눔)
function detectMarketType(title, content) {
  const combined = `${title} ${content}`.toLowerCase();
  if (combined.includes('나눔') || combined.includes('무료') || combined.includes('share') || combined.includes('free')) {
    return 'share';
  }
  if (combined.includes('구매') || combined.includes('구합') || combined.includes('삽니') || combined.includes('buy') || combined.includes('b>')) {
    return 'buy';
  }
  return 'sell';
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

client.once('ready', () => {
  console.log(`✅ 호그와트 올인원 동기화 봇 로그인 완료: ${client.user.tag}`);
});

// 포럼 채널(#코디, #드랍, #공략, #장터)에 새 포스트(스레드)가 올라올 때 자동 저장
client.on('threadCreate', async (thread) => {
  try {
    const parentId = thread.parentId;
    if (!Object.values(CHANNELS).includes(parentId)) return;

    const starterMsg = await thread.fetchStarterMessage().catch(() => null);
    if (!starterMsg || starterMsg.author.bot) return;

    const author = starterMsg.member?.displayName || starterMsg.author.username;
    const title = thread.name || '제목 없음';
    const text = starterMsg.content || title;
    const imageUrl = starterMsg.attachments.first()?.url || '';
    const today = new Date().toISOString().slice(0, 10);

    // 1. 코디자랑 (#코디자랑-drip)
    if (parentId === CHANNELS.DRIP) {
      const { data: st } = await supabase.from('settings').select('drip_reset_epoch').eq('id', 'main').single();
      const weekKey = `${getCurrentKSTWeekKey()}-e${st?.drip_reset_epoch || 1}`;

      const { error } = await supabase.from('drips').insert({
        author,
        caption: text,
        image: imageUrl,
        weekly_votes: { [weekKey]: [] },
        all_time_votes: 0,
        date: today,
      });
      if (!error) console.log(`🧥 [DRIP 저장 완료] ${author}: ${text}`);
      else console.error('DRIP 저장 에러:', error.message);
    }

    // 2. 드랍자랑 (#드랍자랑-drops)
    if (parentId === CHANNELS.DROPS) {
      const { error } = await supabase.from('drops').insert({
        author,
        location: title,
        comment: text,
        image: imageUrl,
        date: today,
      });
      if (!error) console.log(`💎 [DROPS 저장 완료] ${author}: ${title}`);
      else console.error('DROPS 저장 에러:', error.message);
    }

    // 3. 팁 & 공략 (#팁-공략-guides)
    if (parentId === CHANNELS.GUIDES) {
      const category = detectGuideCategory(`${title} ${text}`);
      const { error } = await supabase.from('guides').insert({
        author,
        category,
        title,
        content: text,
        date: today,
      });
      if (!error) console.log(`📝 [GUIDE 저장 완료] ${author}: ${title} (${category})`);
      else console.error('GUIDE 저장 에러:', error.message);
    }

    // 4. 당근마켓 (#당근마켓-market)
    if (parentId === CHANNELS.MARKET) {
      const type = detectMarketType(title, text);
      const { error } = await supabase.from('market').insert({
        type,
        item: title,
        price: type === 'share' ? '0' : '협의',
        desc_text: text,
        seller: author,
        status: 'available',
        date: today,
      });
      if (!error) console.log(`🪙 [MARKET 저장 완료] ${author}: ${title} (${type})`);
      else console.error('MARKET 저장 에러:', error.message);
    }
  } catch (err) {
    console.error('threadCreate 처리 에러:', err);
  }
});

client.login(process.env.DISCORD_BOT_TOKEN);
// Render 무료 서버 24시간 유지를 위한 초미니 웹 서버 (Health Check)
const http = require('http');
const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Hogwarts Discord Bot is running 24/7!');
}).listen(PORT, () => {
  console.log(`🌐 Keep-alive 서버 실행 중 (Port: ${PORT})`);
});